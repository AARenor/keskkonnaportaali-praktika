// The transport-free half of an asynchronous search job.
//
// A job outlives the HTTP exchange that created it, so this module owns only
// the order of a detached run: take one admission slot, publish the ordinary
// listing, run the answer on its own clock, and keep the run open until every
// detached background cleanup has actually settled. Retrieval, synthesis,
// publication and the shared stream flow are injected by the caller, so the
// contract can be exercised without a database, a model or a socket.
//
// This module never reaches the network and never touches an Express request.

import { officialCitationUrlEligibility } from "./citation-policy.mjs";
import { projectSearchListingCopy, stablePublicResultId } from "./retrieval_listing.mjs";
import { sourceComparisonWitnessKey, sourceEvidenceBinding } from "./source-identity.mjs";
import { canonicalizePublicSearchQuery } from "./search_query_canonicalization.mjs";
import { minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import {
  ANSWER_SOURCE_EXPIRY,
  publicationCopyExpiry,
  withholdPublicationCopy,
} from "./search_public_response.mjs";

// Detached events are shared replay data, not the requesting browser's own
// display state. A privacy rewrite must not be undone by the display echo.
function privateReplayPayload(payload, { blocked, rewritten }) {
  if ((!blocked && !rewritten) || !payload?.result) return payload;
  const result = { ...payload.result };
  delete result.query;
  if (rewritten && result.answer && typeof result.answer === "object") {
    result.answer = { ...result.answer };
    delete result.answer.title;
  }
  return { ...payload, result };
}

// A public event that carried permitted copied text can be replayed after the
// publisher's copy window closed. The one bound per event is the earliest
// window among the sources that event shows; the replacement is links only, so
// nothing derived from an expiring source can be served again. Both travel to
// the store as its own arguments, never inside the payload, and the internal
// symbol that carries the bound is stripped before emit.

function withoutExpirySymbol(value) {
  if (!value || typeof value !== "object") return value;
  const { [ANSWER_SOURCE_EXPIRY]: _bound, ...rest } = value;
  return rest;
}

function earliestBound(...candidates) {
  let earliest = null;
  for (const candidate of candidates) {
    // `Number(null)` is 0, so a missing bound would otherwise become epoch zero
    // and replace every event with its fallback on the first read.
    if (candidate === null || candidate === undefined) continue;
    const parsed = Number(candidate);
    if (!Number.isFinite(parsed)) continue;
    earliest = earliest === null ? parsed : Math.min(earliest, parsed);
  }
  return earliest;
}

function linksOnlyListing(listing) {
  if (!listing || typeof listing !== "object") return listing;
  const items = Array.isArray(listing.items) ? listing.items : [];
  const links = withholdPublicationCopy({ searchResults: listing }).searchResults.items;
  return {
    ...listing,
    items: links.map((item, index) => ({
      ...item,
      ...(items[index]?.summary !== undefined ? { summary: "" } : {}),
    })),
  };
}

function sameEvidenceSnapshot(left, right) {
  if (left === right) return true;
  const first = sourceEvidenceBinding(left);
  const second = sourceEvidenceBinding(right);
  return first.version === second.version && first.snapshotHash === second.snapshotHash;
}

// Prove each copied excerpt against its own raw row, not another occurrence of
// the same URL or public ID. Compare duplicates by canonical passage witness so
// display IDs and URL aliases cannot hide conflicting copies of that passage.
function listingCopyExpiry(listing, rawItems, now) {
  if (!listing) return null;
  if (!Array.isArray(listing.items) || listing.items.length !== rawItems.length) return 0;
  const links = withholdPublicationCopy({ searchResults: listing }).searchResults.items;
  if (links.length !== rawItems.length) return 0;
  let expiresAt = null;
  const seen = new Map();
  for (let index = 0; index < rawItems.length; index += 1) {
    const source = rawItems[index];
    const item = listing.items[index];
    if (!source || typeof source !== "object" || !item || typeof item !== "object") return 0;
    if (Object.keys(item).some((key) => key !== "summary" && key !== "topics"
      && !Object.hasOwn(links[index], key))) return 0;
    const summary = item.summary ?? "";
    if (item.summary !== undefined && typeof item.summary !== "string") return 0;
    const witness = sourceComparisonWitnessKey(source);
    const id = stablePublicResultId(source);
    if (!witness || !id || item.id !== id || item.url !== source.url
      || item.locator !== source.locator || sourceComparisonWitnessKey(item) !== witness) {
      if (summary || source.summary) return 0;
      continue;
    }

    // The listing may show a navigation snippet from a site outside the
    // citation allowlist, but only with its own verified publisher policy.
    // Answer sources still cross the independent official citation gate.
    const copy = summary ? projectSearchListingCopy(source, now) : null;
    if (summary && (!copy.permitted || copy.fields.summary !== summary
      || (!copy.binding && !officialCitationUrlEligibility(source.url).eligible))) return 0;

    const previous = seen.get(witness);
    if (previous && (previous.summary || summary)
      && (previous.summary !== summary || previous.binding !== copy?.binding
        || !sameEvidenceSnapshot(previous.source, source))) return 0;
    if (!previous) seen.set(witness, { source, summary, binding: copy?.binding });
    if (summary) {
      // Only a verified, fetched explanatory page has an independent snippet
      // permission: its seven-day evidence age does not revoke the publisher's
      // allowed navigation text. Live observations and other typed or unknown
      // sources keep their own freshness deadline, including numeric snippets.
      const publisherPage = copy.scope === "policy"
        && (copy.policy?.contentKind === "fetched-html" || copy.policy?.contentKind === "fetched-pdf")
        && (source.retrieval === "approved-page-hydration" || source.retrieval === "official-federated-search")
        && source.evidencePolicy === "versioned"
        && source.freshness?.class === "cached-official-page"
        && source.freshness?.basis === "retrieved-at"
        && !source._evidenceObservedAt && !source._evidenceValidFrom && !source._evidenceValidUntil
        && !source.dataAsOf;
      const deadline = publisherPage
        ? Date.parse(String(copy.policy.directives.unavailableAfter || ""))
        : publicationCopyExpiry({ sources: [source] });
      expiresAt = earliestBound(expiresAt, deadline);
    }
  }
  return expiresAt;
}

// The answer carries its own expiry. A listing adds only the windows behind the
// snippets that this event actually publishes, not windows for already withheld
// text in the private listing.
function eventExpiryBound({ payload, rawListing, now }) {
  const card = payload?.result ?? null;
  const rawItems = Array.isArray(rawListing?.items) ? rawListing.items : [];
  return earliestBound(
    card ? publicationCopyExpiry(card) : null,
    listingCopyExpiry(payload?.searchResults, rawItems, now),
    listingCopyExpiry(card?.searchResults, rawItems, now),
  );
}

// The replacement keeps the original envelope: a key that was absent stays
// absent, and a listing nested inside the card is replaced in place. Adding a
// top-level listing where the payload never had one would change the wire shape,
// and leaving the nested copy alone would reopen the expired summary.
function eventFallback(payload) {
  const card = payload?.result ?? null;
  const topListing = payload?.searchResults ?? null;
  return {
    ...payload,
    // The card, including any listing it carries, is reprojected by the module
    // that owns the copy policy: it builds from an allowlist, so a body, a
    // witness or a digest cannot survive in it.
    ...(card ? { result: withholdPublicationCopy(card) } : {}),
    // The top level listing was already published through the public projection,
    // so it holds nothing a reader may not see; only its excerpts are withheld,
    // and its envelope stays so pagination keeps working.
    ...(topListing ? { searchResults: linksOnlyListing(topListing) } : {}),
  };
}

function expiryOptionsFor({ payload, rawListing, now }) {
  const bound = eventExpiryBound({ payload, rawListing, now });
  if (!Number.isFinite(bound)) return undefined;
  // Both or neither: a window the reader cannot be protected from is worse than
  // no window at all, so the replacement is built with the bound.
  return { expiresAt: bound, fallback: eventFallback(payload) };
}

/**
 * Build the `run({ signal, emit })` function a job store schedules once.
 *
 * Everything that can fail, block or cost money is a parameter. Budgets, the
 * publication shape and the fallback card all come from the caller.
 */
export function createSearchJobRun({
  kind,
  scope,
  clientKey,
  acquireSlot,
  listing,
  answerSearch,
  answerFollowUp,
  fallbackAnswer,
  blockedPayload,
  publishListing,
  emptyListing,
  flow,
  now = Date.now,
  listingDeadline,
  listingWindow,
  answerDeadline,
  transportReserveMs = 0,
} = {}) {
  const { filters } = scope;
  const original = canonicalizePublicSearchQuery(scope.question);
  const minimized = original.ok ? minimizePublicProviderQuery(scope.question) : "";
  const minimizedInput = canonicalizePublicSearchQuery(minimized);
  const replayPrivacy = {
    blocked: Boolean(scope.blockedAssessment),
    rewritten: Boolean(original.ok && minimizedInput.ok && original.query !== minimizedInput.query),
  };
  return async function run({ signal, emit }) {
    const startedAt = now();
    const deadlineAt = listingDeadline(startedAt);
    if (scope.blockedAssessment) {
      // The refusal is retained for replay, unlike the synchronous stream.
      const payload = blockedPayload(scope);
      emit("results", { searchResults: payload.searchResults });
      emit("answer", privateReplayPayload({ result: payload }, replayPrivacy));
      return;
    }

    let release = () => undefined;
    let admissionReleased = false;
    const releaseAdmission = () => {
      if (admissionReleased) return;
      admissionReleased = true;
      const current = release;
      release = () => undefined;
      current();
    };
    // A bounded answer may detach a database or provider call it can no longer
    // wait for. The reader gets the listing, the draft and the answer as soon as
    // each exists, but the job's own slot stays held until that detached work
    // has settled, so a burst of timed-out jobs cannot hide unbounded work
    // behind an already finished answer. A cancellation does not shortcut this
    // either: the slot is released only when the work it aborted has drained.
    // The job deadline is not a release path: it aborts the run and marks the
    // job terminal, while the registry accounting follows the runner promise,
    // which resolves only on real settlement or at process shutdown.
    let rawListing = null;
    const pendingCleanups = new Set();
    const trackCleanup = (operation) => {
      if (!operation) return Promise.resolve();
      const cleanup = Promise.resolve(operation).then(() => undefined, () => undefined);
      pendingCleanups.add(cleanup);
      cleanup.then(() => {
        pendingCleanups.delete(cleanup);
      });
      return cleanup;
    };
    try {
      release = await acquireSlot(clientKey, {
        signal,
        maximumWaitMs: Math.max(0, deadlineAt - now() - transportReserveMs),
      });
      // Every event the job publishes goes through one door, so a draft cannot
      // be the one event that reaches the reader without a bound and a
      // replacement. The bound is read before the symbol is stripped and then
      // travels only as the store's own argument.
      const emitEvent = (type, payload) => {
        const safePayload = privateReplayPayload(payload, replayPrivacy);
        const options = expiryOptionsFor({ payload: safePayload, rawListing, now: now() });
        const clean = safePayload?.result
          ? { ...safePayload, result: withoutExpirySymbol(safePayload.result) }
          : safePayload;
        emit(type, clean, options);
      };
      await flow({
        stream: {
          write: async (type, payload) => {
            emitEvent(type, payload);
          },
        },
        heartbeatMs: 0,
        now,
        answerStartBy: now() + listingWindow({ remainingMs: deadlineAt - now() }),
        isAborted: () => signal.aborted,
        onListingSettled: releaseAdmission,
        publicListing: publishListing,
        emptyListing: () => emptyListing(scope),
        listing: async () => {
          // Kept for the expiry bound: the published listing has no policy left,
          // and the raw items are the only place the windows still exist.
          rawListing = await listing({
            page: scope.page,
            pageSize: scope.pageSize,
            filters,
            deadlineAt,
            signal,
          });
          return rawListing;
        },
        answer: (searchResults) => {
          const shared = {
            signal,
            startedAt,
            deadlineAt: answerDeadline(now()),
            searchResults,
            llmClientKey: clientKey,
            onBackgroundCleanup: trackCleanup,
          };
          if (kind === "follow-up") return answerFollowUp(shared);
          // The grounded draft is published as its own event the moment it
          // exists, so a slow or failing model cannot withdraw what the reader
          // already has. It is never wrapped as a final answer, and its listing
          // is projected at that moment, not when the answer started: a
          // publisher's copied-text window can close in between.
          return answerSearch({
            ...shared,
            onDraft: (draft) => emitEvent("draft", {
              result: { ...draft, searchResults: publishListing(searchResults) },
            }),
          });
        },
        fallbackAnswer,
      });
    } finally {
      releaseAdmission();
      // The run must not settle, and the registry must not free the slot, before
      // every detached cleanup has settled. The loop, not a single snapshot,
      // because a cleanup may hand on further work.
      while (pendingCleanups.size) {
        await Promise.allSettled([...pendingCleanups]);
      }
    }
  };
}
