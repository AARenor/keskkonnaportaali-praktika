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
import { LISTING_WINDOW_CANDIDATE_LIMIT, LISTING_WINDOW_MAX_PAGES, searchSourcePolicyEpoch } from "./listing_window.mjs";
import { evidenceDocumentsFromListing, projectSearchListingCopy, stablePublicResultId } from "./retrieval_listing.mjs";
import { hasUnprovenCorpusProvenance, resultPublishedAt } from "./retrieval_deduplication.mjs";
import { publicSourceWitnessKey, sourceComparisonWitnessKey, sourceEvidenceBinding, sourceIsLinkedToVisibleService } from "./source-identity.mjs";
import { sourceCanSupportPublicCitation, sourceCopyPermission } from "./source-registry.mjs";
import { normalizeSearchFilters } from "./corpus_query.mjs";
import { canonicalizePublicSearchQuery } from "./search_query_canonicalization.mjs";
import { hasVolunteeredOwnerAdvicePreamble, minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import { noticeFilingCandidate } from "./notice_query.mjs";
import { NO_ANSWER_EYEBROW, NO_ANSWER_INTRO } from "./search_response.mjs";
import {
  ANSWER_SOURCE_EXPIRY,
  ANSWER_SOURCE_PROOF,
  admittedAnswerSourceProof,
  publicationCopyExpiry,
  publicationSnippetExpiry,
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
  const { [ANSWER_SOURCE_EXPIRY]: _bound, [ANSWER_SOURCE_PROOF]: _proof, ...rest } = value;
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
  const safe = withholdPublicationCopy({ searchResults: listing }).searchResults;
  const facets = listing.facets && typeof listing.facets === "object" && !Array.isArray(listing.facets)
    ? Object.fromEntries([["sources", 6], ["categories", 18], ["years", 12]].map(([key, limit]) => [
      key,
      (Array.isArray(listing.facets[key]) ? listing.facets[key] : []).slice(0, limit)
        .filter((entry) => entry && typeof entry === "object"
          && (typeof entry.value === "string" && entry.value.length <= 120
            || typeof entry.value === "number" && Number.isFinite(entry.value))
          && typeof entry.count === "number" && Number.isFinite(entry.count) && entry.count >= 0)
        .map(({ value, count }) => ({ value, count })),
    ]))
    : undefined;
  return {
    ...safe,
    ...(listing.appliedFilters && typeof listing.appliedFilters === "object" && !Array.isArray(listing.appliedFilters)
      ? { appliedFilters: normalizeSearchFilters(listing.appliedFilters) } : {}),
    ...(facets ? { facets } : {}),
    items: safe.items.map((item, index) => ({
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
  if (!listingEnvelopeIsSafe(listing) || !Array.isArray(listing.items)
    || listing.items.length !== rawItems.length) return 0;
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
    if (summary) expiresAt = earliestBound(expiresAt, publicationSnippetExpiry(source, copy));
  }
  return expiresAt;
}

const LISTING_KEYS = new Set([
  "total", "totalRelation", "truncated", "queryRevision", "windowId", "page", "pageSize",
  "pageCount", "hasMore", "windowExpired", "appliedFilters", "facets", "items",
]);
const FILTER_KEYS = new Set(["source", "category", "year", "sort"]);
const FACET_KEYS = new Set(["sources", "categories", "years"]);
const LISTING_ITEM_KEYS = new Set([
  "id", "title", "url", "summary", "locator", "organization", "type", "published",
  "updated", "dataYear", "dataAsOf", "topics", "sourceTier", "publicationYear",
]);

function listingEnvelopeIsSafe(listing) {
  if (!listing || typeof listing !== "object" || Array.isArray(listing)
    || Object.keys(listing).some((key) => !LISTING_KEYS.has(key))) return false;
  if (listing.appliedFilters !== undefined) {
    const filters = listing.appliedFilters;
    if (!filters || typeof filters !== "object" || Array.isArray(filters)
      || Object.keys(filters).some((key) => !FILTER_KEYS.has(key))) return false;
  }
  if (listing.facets !== undefined) {
    const facets = listing.facets;
    if (!facets || typeof facets !== "object" || Array.isArray(facets)
      || Object.keys(facets).some((key) => !FACET_KEYS.has(key))) return false;
    for (const entries of Object.values(facets)) {
      if (!Array.isArray(entries) || entries.some((entry) => !entry || typeof entry !== "object"
        || Array.isArray(entry) || Object.keys(entry).some((key) => key !== "value" && key !== "count")
        || !(typeof entry.value === "string" && entry.value.length <= 120
          || typeof entry.value === "number" && Number.isFinite(entry.value))
        || typeof entry.count !== "number" || !Number.isFinite(entry.count) || entry.count < 0)) return false;
    }
  }
  return true;
}

function listingShapeIsIsolatable(listing, rawItems) {
  if (!listingEnvelopeIsSafe(listing) || !Array.isArray(listing.items)
    || listing.items.length !== rawItems.length) return false;
  const links = withholdPublicationCopy({ searchResults: listing }).searchResults.items;
  if (links.length !== rawItems.length) return false;
  return rawItems.every((source, index) => {
    const item = listing.items[index];
    if (!source || typeof source !== "object" || !item || typeof item !== "object" || Array.isArray(item)
      || Object.keys(item).some((key) => !LISTING_ITEM_KEYS.has(key)
        || (key !== "summary" && key !== "topics" && !Object.hasOwn(links[index], key)))
      || (item.summary !== undefined && typeof item.summary !== "string")) return false;
    for (const key of Object.keys(item)) {
      if (key === "publicationYear") {
        const publishedAt = resultPublishedAt(source);
        if (publishedAt === null || item.publicationYear !== new Date(publishedAt).getUTCFullYear()) return false;
        continue;
      }
      if (key === "id" || key === "summary" || key === "topics") continue;
      if (item[key] !== source[key]) return false;
    }
    if (item.topics !== undefined && (!Array.isArray(item.topics) || !Array.isArray(source.topics)
      || item.topics.length !== source.topics.length
      || item.topics.some((topic, position) => typeof topic !== "string" || topic !== source.topics[position]))) return false;
    const witness = sourceComparisonWitnessKey(source);
    return Boolean(witness && stablePublicResultId(source) && item.id === stablePublicResultId(source)
      && item.url === source.url && item.locator === source.locator
      && sourceComparisonWitnessKey(item) === witness);
  });
}

function responseCitationSet(card) {
  const answer = card?.answer;
  if (!answer || typeof answer !== "object" || Array.isArray(answer)
    || !Array.isArray(answer.parts)) return null;
  const values = [];
  const add = (citations) => {
    if (citations === undefined) return true;
    if (!Array.isArray(citations) || citations.some((value) => !Number.isInteger(value) || value <= 0)) return false;
    values.push(...citations);
    return true;
  };
  if (!add(answer.introCitations)) return null;
  for (const part of answer.parts) if (!part || !add(part.citations)) return null;
  if (card.chart !== undefined && card.chart !== null) {
    if (!Number.isInteger(card.chart.citation) || card.chart.citation <= 0) return null;
    values.push(card.chart.citation);
  }
  return new Set(values);
}

function sourceMatchesAnswerProof(source, proof, now, queries) {
  if (!sourceCanSupportPublicCitation(source, { now }).eligible) return false;
  const permission = sourceCopyPermission(source, { purpose: "evidence", now });
  if (!permission.permitted || (permission.binding ?? null) !== proof.policyBinding) return false;
  const matches = (candidate) => {
    const actual = sourceEvidenceBinding(candidate);
    return actual.witnessKey === proof.witnessKey && actual.version === proof.version
      && actual.snapshotHash === proof.snapshotHash;
  };
  if (matches(source)) return true;
  const [projected] = evidenceDocumentsFromListing({ items: [source] }, { now });
  if (projected && matches(projected)) return true;
  // Open-question evidence spends the copy budget on a query-selected body,
  // rather than the listing summary. Reconstruct only the same safe contexts
  // used by the answer producer, then require the complete admitted snapshot.
  for (const query of queries) {
    const [selected] = evidenceDocumentsFromListing({ items: [source] }, { now, query });
    if (selected && matches(selected)) return true;
  }
  return false;
}

function matchesPublicSource(source, published) {
  return source.url === published.url && source.locator === published.locator
    && stablePublicResultId(source) === published.id;
}

// Only the ordered prefix that the public pager still holds can supply a
// citation outside the results already shown to the reader.
function retainedRankedPrefix(listing, retainedWindow) {
  const { page, pageSize, pageCount, windowId, items, evidenceCandidates } = listing || {};
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50
    || !Number.isInteger(pageCount) || page > pageCount || pageCount > LISTING_WINDOW_MAX_PAGES
    || typeof windowId !== "string" || !windowId || listing.windowExpired === true
    || !Array.isArray(items) || !Array.isArray(evidenceCandidates)
    || Math.ceil(evidenceCandidates.length / pageSize) !== pageCount
    || retainedWindow?.() !== true) return null;
  const offset = (page - 1) * pageSize;
  if (items.length !== Math.min(pageSize, evidenceCandidates.length - offset)) return null;
  return items.every((item, index) => {
    const candidate = evidenceCandidates[offset + index];
    const witness = item && sourceComparisonWitnessKey(item);
    return witness && candidate && sourceComparisonWitnessKey(candidate) === witness
      && item.url === candidate.url && item.locator === candidate.locator
      && stablePublicResultId(item) === stablePublicResultId(candidate);
  }) ? evidenceCandidates : null;
}

function listingForSynthesis(listing, retainedWindow, isCopyPolicyCurrent) {
  if (!listing) return listing;
  if (isCopyPolicyCurrent?.() === false) {
    return { ...listing, windowId: null, items: [], evidenceCandidates: [] };
  }
  if (!Array.isArray(listing.evidenceCandidates) || retainedRankedPrefix(listing, retainedWindow)) return listing;
  return { ...listing, windowId: null, evidenceCandidates: listing.items || [] };
}

function sourcePolicyProbe() {
  const generation = searchSourcePolicyEpoch();
  return () => searchSourcePolicyEpoch() === generation;
}

// A public source link is only a membership hint. Match the private admission
// proof against the exact passage and publisher decision, including any
// conflicting occurrence of that passage. A legacy card without a proof can
// never rely on a later page.
function answerWitnesses(card, listing, ranked, now, queries, cited) {
  if (!Array.isArray(card.sources)) return null;
  const proof = admittedAnswerSourceProof(card);
  if (proof && (!Object.hasOwn(card, ANSWER_SOURCE_EXPIRY) || proof.length !== cited.size)) return null;
  const visible = Array.isArray(listing?.items) ? listing.items : [];
  const candidates = new Set(visible);
  for (const source of (listing?.evidenceCandidates || []).slice(0, LISTING_WINDOW_CANDIDATE_LIMIT)) candidates.add(source);
  const onPage = new Set();
  const ranks = new Map();
  for (const citation of cited) {
    const published = card.sources.filter((source) => source?.citation === citation);
    if (published.length !== 1) return null;
    const item = published[0];
    const key = publicSourceWitnessKey(item);
    if (!key) return null;
    const entry = proof?.find((value) => value.citation === citation);
    if (proof && (!entry || item.id !== entry.id || item.url !== entry.url
      || item.locator !== entry.locator || key !== entry.witnessKey)) return null;

    if (!entry) {
      const current = visible.find((source) => publicSourceWitnessKey(source) === key && matchesPublicSource(source, item));
      if (!current) continue;
      const permission = sourceCopyPermission(current, { purpose: "evidence", now });
      if (!permission.permitted || !sourceCanSupportPublicCitation(current, { now }).eligible) return null;
      for (const source of candidates) {
        if (source !== current && sourceComparisonWitnessKey(source) === key
          && (!sourceCanSupportPublicCitation(source, { now }).eligible || !sameEvidenceSnapshot(current, source)
            || sourceCopyPermission(source, { purpose: "evidence", now }).binding !== permission.binding)) return null;
      }
      onPage.add(citation);
      continue;
    }

    const linked = entry.serviceSource && sourceMatchesAnswerProof(entry.serviceSource, entry, now, queries)
      && sourceIsLinkedToVisibleService(entry.serviceSource, visible);
    const direct = new Set();
    for (const source of candidates) {
      if (sourceComparisonWitnessKey(source) !== key) continue;
      const boundRoute = linked && source.evidencePolicy === "route-only"
        && source._answerEvidenceEligible === false
        && sourceIsLinkedToVisibleService(entry.serviceSource, [source]);
      if (boundRoute) continue;
      if (!sourceMatchesAnswerProof(source, entry, now, queries)) return null;
      if (matchesPublicSource(source, item)) direct.add(source);
    }
    if (!direct.size && !linked) return null;
    if (linked || visible.some((source) => direct.has(source))) onPage.add(citation);
    // Prefer the visible occurrence. A source from another page also needs a
    // proven corpus origin so the pager can revalidate that exact position.
    const offset = ranked ? (listing.page - 1) * listing.pageSize : 0;
    const visibleIndex = visible.findIndex((source) => direct.has(source));
    const index = visibleIndex >= 0 ? offset + visibleIndex : ranked?.findIndex((source) => (
      direct.has(source) && !hasUnprovenCorpusProvenance(source)
    ));
    if (ranked && index >= 0) ranks.set(citation, index + 1);
  }
  return { onPage, ranks };
}

function annotateAnswerLocations(card, listing, ranks) {
  if (!ranks.size) return card;
  const sources = card.sources.map((source) => {
    const listingRank = ranks.get(source.citation);
    if (!listingRank) return source;
    return {
      ...source, listingRank, listingPage: Math.ceil(listingRank / listing.pageSize), listingWindowId: listing.windowId,
    };
  });
  return { ...card, sources };
}

// Remove only listing copies that cannot safely live for the answer's full
// replay window. Other independently verified snippets and filter metadata stay.
function listingForIndependentAnswer(listing, rawItems, answerBound, now) {
  if (!listingShapeIsIsolatable(listing, rawItems)) return null;
  const groups = new Map();
  const remove = new Set();
  for (let index = 0; index < rawItems.length; index += 1) {
    const source = rawItems[index];
    const item = listing.items[index];
    const witness = sourceComparisonWitnessKey(source);
    const copy = projectSearchListingCopy(source, now);
    const summary = item.summary || "";
    const previous = groups.get(witness);
    if (previous && (previous.summary || summary)
      && (previous.summary !== summary || previous.binding !== copy.binding
        || !sameEvidenceSnapshot(previous.source, source))) {
      remove.add(previous.index);
      remove.add(index);
      previous.conflicted = true;
    }
    if (previous?.conflicted) remove.add(index);
    if (!previous) groups.set(witness, { index, source, summary, binding: copy.binding, conflicted: false });
    if (!summary) continue;
    if (!copy.permitted || copy.fields.summary !== summary
      || (!copy.binding && !officialCitationUrlEligibility(source.url).eligible)) {
      remove.add(index);
      continue;
    }
    const bound = publicationSnippetExpiry(source, copy);
    if (Number.isFinite(bound) && (bound <= now || answerBound === null || bound < answerBound)) remove.add(index);
  }
  if (!remove.size) return listing;
  return {
    ...listing,
    items: listing.items.map((item, index) => remove.has(index) ? { ...item, summary: "" } : item),
  };
}

function scopeAnswerCitations(payload, allows, keepLocations = false) {
  const card = payload.result;
  const answer = card.answer;
  const stillSupported = (citations) => citations?.length && citations.every(allows);
  const keepsIntro = stillSupported(answer.introCitations);
  const introCitations = keepsIntro ? answer.introCitations : [];
  const parts = answer.parts.filter((part) => stillSupported(part.citations));
  const chart = allows(card.chart?.citation) ? card.chart : undefined;
  const kept = new Set([...introCitations, ...parts.flatMap(({ citations }) => citations)]);
  if (chart) kept.add(chart.citation);
  const partial = kept.size > 0;
  const sources = card.sources.filter((source) => kept.has(source.citation));
  return {
    ...payload,
    result: {
      ...card,
      answer: {
        eyebrow: partial ? "Osaline vastus" : NO_ANSWER_EYEBROW,
        title: partial ? "Vastus küsimuse osale" : NO_ANSWER_EYEBROW,
        intro: keepsIntro ? answer.intro : partial
          ? "Otsingutulemustes saab praegu kontrollida ainult osa vastusest." : NO_ANSWER_INTRO,
        introCitations,
        parts,
        note: "",
        ...(partial && answer.format ? { format: answer.format } : {}),
      },
      chart,
      sources: keepLocations ? sources : sources.map(({
        listingRank: _rank, listingPage: _page, listingWindowId: _window, ...source
      }) => source),
      clarification: "Kõiki vastuse allikaid ei saa nendes otsingutulemustes kontrollida. Proovi otsingut uuesti.",
    },
  };
}

function independentlyProjectAnswerListing(payload, rawListing, now, queries, retainedWindow) {
  const card = payload?.result;
  const cited = responseCitationSet(card);
  if (!cited?.size) return { payload };
  const ranked = retainedRankedPrefix(rawListing, retainedWindow);
  const witnesses = answerWitnesses(card, rawListing, ranked, now, queries, cited);
  if (!witnesses) return { payload: eventFallback(payload) };

  const { onPage, ranks } = witnesses;
  const outsidePage = [...cited].filter((citation) => !onPage.has(citation));
  const locatedCard = annotateAnswerLocations(card, rawListing, ranks);
  const answerBound = publicationCopyExpiry(card);
  const rawItems = Array.isArray(rawListing?.items) ? rawListing.items : [];
  const nested = card.searchResults;
  const top = payload.searchResults;
  const projectedNested = nested ? listingForIndependentAnswer(nested, rawItems, answerBound, now) : null;
  const projectedTop = top ? listingForIndependentAnswer(top, rawItems, answerBound, now) : null;
  // Listing copy will still cross its own conservative replay check below.
  // Its ability to be shortened is independent of a proven citation location.
  const projected = {
    ...payload,
    result: { ...locatedCard, ...(projectedNested ? { searchResults: projectedNested } : {}) },
    ...(projectedTop ? { searchResults: projectedTop } : {}),
  };
  if (!outsidePage.length) return { payload: projected };
  const isOnPage = (citation) => onPage.has(citation);
  let scoped = projected;
  if (outsidePage.some((citation) => !ranks.has(citation))) {
    scoped = scopeAnswerCitations(projected, (citation) => isOnPage(citation) || ranks.has(citation), true);
    if (scoped.result.sources.every((source) => isOnPage(source.citation))) return { payload: scoped };
  }
  return {
    payload: scoped,
    witnessWindow: { available: retainedWindow, fallback: scopeAnswerCitations(scoped, isOnPage) },
  };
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
  const noAnswer = card?.answer?.eyebrow === NO_ANSWER_EYEBROW
    && card.answer.intro === NO_ANSWER_INTRO
    && Array.isArray(card.answer.introCitations) && card.answer.introCitations.length === 0
    && Array.isArray(card.answer.parts) && card.answer.parts.length === 0
    && !card.chart;
  const withheld = card ? withholdPublicationCopy(card) : null;
  if (noAnswer) {
    // A copy in the listing expired, not an answer that was ever released.
    // Retain only the fixed no-answer message and the links-only projection.
    withheld.answer = {
      eyebrow: NO_ANSWER_EYEBROW, title: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO,
      introCitations: [], parts: [], note: "",
    };
    withheld.clarification = null;
  }
  return {
    ...payload,
    // The card, including any listing it carries, is reprojected by the module
    // that owns the copy policy: it builds from an allowlist, so a body, a
    // witness or a digest cannot survive in it.
    ...(card ? { result: {
      ...withheld,
      ...(card.searchResults && typeof card.searchResults === "object"
        ? { searchResults: linksOnlyListing(card.searchResults) } : {}),
    } } : {}),
    // The top level listing was already published through the public projection,
    // so it holds nothing a reader may not see; only its excerpts are withheld,
    // and its envelope stays so pagination keeps working.
    ...(topListing ? { searchResults: linksOnlyListing(topListing) } : {}),
  };
}

function containsPublishedCopy(payload) {
  const card = payload?.result;
  const hasListingCopy = (listing) => Array.isArray(listing?.items) && listing.items.some((item) => item?.summary);
  return Boolean(card?.chart || card?.answer?.introCitations?.length
    || (Array.isArray(card?.answer?.parts) && card.answer.parts.some((part) => part?.citations?.length))
    || (Array.isArray(card?.sources) && card.sources.some((source) => source?.summary || source?.evidenceExcerpt))
    || hasListingCopy(card?.searchResults) || hasListingCopy(payload?.searchResults));
}

function expiryOptionsFor({ payload, rawListing, now, witnessWindow, isCopyPolicyCurrent }) {
  const bound = eventExpiryBound({ payload, rawListing, now });
  const timed = Number.isFinite(bound);
  const guarded = isCopyPolicyCurrent && containsPublishedCopy(payload);
  if (!timed && !guarded) return witnessWindow ? { witnessWindow } : undefined;
  return {
    ...(timed ? { expiresAt: bound } : {}),
    ...(guarded ? { isCopyPolicyCurrent } : {}),
    fallback: eventFallback(payload),
    ...(witnessWindow ? { witnessWindow } : {}),
  };
}

// Mirror the producer's assessment and retrieval contexts without carrying a
// private narrative into passage selection or into the replay payload.
function proofProjectionQueries(kind, scope) {
  const original = canonicalizePublicSearchQuery(scope.question);
  if (!original.ok) return [];
  const cleanQuery = hasVolunteeredOwnerAdvicePreamble(original.query)
    ? minimizePublicProviderQuery(original.query) : original.query;
  if (!cleanQuery) return [];
  const supplied = kind === "follow-up" ? (scope.retrievalQuery ?? cleanQuery) : cleanQuery;
  const safeSupplied = hasVolunteeredOwnerAdvicePreamble(supplied)
    ? minimizePublicProviderQuery(supplied) : supplied;
  const context = canonicalizePublicSearchQuery(safeSupplied);
  if (!context.ok) return [];
  const filing = noticeFilingCandidate(cleanQuery);
  const retrievalQuery = context.query === cleanQuery && filing ? filing : context.query;
  return [...new Set([context.query, retrievalQuery])]
    .filter((query) => minimizePublicProviderQuery(query) === query);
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
  listingRetentionProbe = () => null,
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

    const projectionQueries = proofProjectionQueries(kind, scope);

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
    let retainedWindow = null;
    let isCopyPolicyCurrent = null;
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
        const clock = now();
        const privatePayload = privateReplayPayload(payload, replayPrivacy);
        if (isCopyPolicyCurrent?.() === false && containsPublishedCopy(privatePayload)) {
          emit(type, eventFallback(privatePayload));
          return;
        }
        const { payload: safePayload, witnessWindow } = independentlyProjectAnswerListing(
          privatePayload, rawListing, clock, projectionQueries, retainedWindow,
        );
        const options = expiryOptionsFor({ payload: safePayload, rawListing, now: clock, witnessWindow, isCopyPolicyCurrent });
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
          // A rights change during the read cannot authorize bytes fetched
          // on either side of that race.
          isCopyPolicyCurrent = sourcePolicyProbe();
          rawListing = await listing({
            page: scope.page,
            pageSize: scope.pageSize,
            filters,
            deadlineAt,
            signal,
          });
          retainedWindow = listingRetentionProbe(rawListing);
          return rawListing;
        },
        answer: (searchResults) => {
          const shared = {
            signal,
            startedAt,
            deadlineAt: answerDeadline(now()),
            searchResults: listingForSynthesis(searchResults, retainedWindow, isCopyPolicyCurrent),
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
        fallbackAnswer: ({ reason, searchResults }) => fallbackAnswer({
          reason, searchResults: listingForSynthesis(searchResults, retainedWindow, isCopyPolicyCurrent),
        }),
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
