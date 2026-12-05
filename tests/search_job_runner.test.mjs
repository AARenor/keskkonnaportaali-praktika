import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { corpusListingWindows, invalidateAfterHydrationAttempt } from "../server/corpus_listing_state.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import {
  composeCurrentWeatherObservationResponse,
  composeNationalWeatherForecastResponse,
  currentWeatherObservationFromXml,
  nationalWeatherForecastFromXml,
} from "../server/indicators.mjs";
import { answerDeadline, progressiveListingBudgetMs, searchDeadline } from "../server/request-budget.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { createSearchJobStore } from "../server/search_jobs.mjs";
import { withUnprovenCorpusProvenance } from "../server/retrieval_deduplication.mjs";
import { evidenceDocumentsFromListing, projectSearchListingCopy, publicSearchListing } from "../server/retrieval_listing.mjs";
import { publicResponse } from "../server/search_public_response.mjs";
import { minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { reviewedNavigationCitationSource } from "../server/search_catalogue.mjs";
import { sourceCanSupportPublicCitation } from "../server/source-registry.mjs";
import { answerHeading } from "../src/answer_title.js";
import { SOURCE_POLICY_PRODUCT, observeSourcePolicy } from "../server/source_policy.mjs";
import { NO_ANSWER_INTRO } from "../server/no_answer_message.mjs";

// Behaviour of the detached job run with every collaborator injected: no
// database, no model, no socket and no clock dependency beyond the real budget
// helpers. These tests exist because the job runner is where the reader-visible
// ordering is decided, and a helper call that is missing there cannot be caught
// by the registry's own tests.

const FILTERS = Object.freeze({
  source: "all",
  category: "",
  year: null,
  sort: "relevance",
});

const SCOPE = Object.freeze({
  question: "metsateatis",
  retrievalQuery: "metsateatis",
  page: 1,
  pageSize: 12,
  filters: FILTERS,
  blockedAssessment: null,
});

const LISTING = Object.freeze({
  total: 1,
  page: 1,
  pageSize: 12,
  pageCount: 1,
  hasMore: false,
  items: [{ id: "source-1", title: "Metsateatis" }],
});

const FINAL_ANSWER = Object.freeze({ answer: "lõplik vastus", sources: ["source-1"] });
const DRAFT_ANSWER = Object.freeze({ answer: "mustand vastus", sources: ["source-1"] });

function harness({ kind = "search", answerSearch, answerFollowUp, listing, publishListing } = {}) {
  const emitted = [];
  const releases = [];
  const calls = { listing: 0, search: 0, followUp: 0 };
  const run = createSearchJobRun({
    kind,
    scope: { ...SCOPE },
    clientKey: "client-1",
    acquireSlot: async () => {
      let released = false;
      return () => {
        if (released) return;
        released = true;
        releases.push(emitted.map((entry) => entry.type));
      };
    },
    listing: async (options) => {
      calls.listing += 1;
      return listing ? listing(options) : { ...LISTING };
    },
    answerSearch: async (options) => {
      calls.search += 1;
      calls.searchOptions = options;
      return answerSearch ? answerSearch(options) : { ...FINAL_ANSWER };
    },
    answerFollowUp: async (options) => {
      calls.followUp += 1;
      calls.followUpOptions = options;
      return answerFollowUp ? answerFollowUp(options) : { ...FINAL_ANSWER };
    },
    fallbackAnswer: ({ reason }) => ({ answer: `varuvastus:${reason}`, sources: [] }),
    blockedPayload: () => ({ searchResults: { total: 0, items: [] }, answer: "ulatus" }),
    publishListing: publishListing ?? ((value) => ({ ...value, published: true })),
    emptyListing: () => ({ total: 0, page: 1, pageSize: 12, pageCount: 0, hasMore: false, items: [] }),
    flow: streamListingThenAnswer,
    listingDeadline: (startedAt) => searchDeadline(startedAt),
    listingWindow: ({ remainingMs }) => progressiveListingBudgetMs({ remainingMs }),
    answerDeadline: (nowMs) => answerDeadline(nowMs),
    transportReserveMs: 250,
  });
  const emit = (type, payload) => {
    emitted.push({ type, payload });
  };
  return { run, emit, emitted, releases, calls };
}

function types(emitted) {
  return emitted.map((entry) => entry.type);
}

function signalOf() {
  return new AbortController().signal;
}

test("a search job publishes a grounded draft after the listing and before the final answer", async () => {
  let draftHook = null;
  let clientKeySeen = null;
  const { run, emit, emitted, calls } = harness({
    answerSearch: async ({ onDraft, llmClientKey }) => {
      clientKeySeen = llmClientKey;
      draftHook = typeof onDraft === "function" ? onDraft : null;
      if (draftHook) draftHook({ ...DRAFT_ANSWER });
      // A slow model must not delay the draft it already grounded.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { ...FINAL_ANSWER };
    },
  });

  await run({ signal: signalOf(), emit });

  assert.equal(calls.listing, 1, "the listing must be retrieved exactly once");
  assert.equal(clientKeySeen, "client-1", "the answer must receive the client key the registry never returns");
  assert.equal(
    typeof draftHook,
    "function",
    "a search job must hand the grounded draft to the reader instead of dropping it",
  );
  assert.deepEqual(
    types(emitted),
    ["results", "draft", "answer"],
    `a job must emit the listing, then the draft, then the answer, got ${JSON.stringify(types(emitted))}`,
  );

  const results = emitted[0].payload.searchResults;
  assert.equal(results.published, true, "the listing event must carry the published listing");
  const draft = emitted[1].payload.result;
  assert.equal(draft.answer, DRAFT_ANSWER.answer, "the draft event must carry the grounded draft");
  assert.deepEqual(draft.searchResults, results, "the draft must reference the same published source set as the listing");
  const answer = emitted[2].payload.result;
  assert.equal(answer.answer, FINAL_ANSWER.answer, "the answer event must carry the final answer");
  assert.deepEqual(answer.searchResults, results, "the answer must reference the same published source set as the listing");
});

test("a search job keeps its runner slot until a detached cleanup settles", async () => {
  let cleanupHook = null;
  let resolveCleanup = null;
  let cleanupSettled = false;
  const { run, emit, emitted, releases } = harness({
    answerSearch: async ({ onBackgroundCleanup }) => {
      cleanupHook = typeof onBackgroundCleanup === "function" ? onBackgroundCleanup : null;
      if (cleanupHook) {
        cleanupHook(new Promise((resolve) => {
          resolveCleanup = () => {
            cleanupSettled = true;
            resolve();
          };
        }));
      }
      return { ...FINAL_ANSWER };
    },
  });

  let runSettled = false;
  const running = run({ signal: signalOf(), emit }).then(() => {
    runSettled = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.ok(
    types(emitted).includes("answer"),
    `the reader must get the answer without waiting for the cleanup, got ${JSON.stringify(types(emitted))}`,
  );
  assert.equal(
    typeof cleanupHook,
    "function",
    "the job runner must collect background cleanup through onBackgroundCleanup",
  );
  assert.equal(
    runSettled,
    false,
    "the runner must not settle while the cleanup it detached is still pending",
  );
  assert.equal(cleanupSettled, false, "the test has not released the cleanup yet");
  // Retrieval capacity is released exactly when retrieval settles, which the
  // shared flow reports before it publishes anything, exactly like the
  // streaming route. What a stalled cleanup keeps is the job slot, which is the
  // run's own settlement asserted above, not this admission.
  assert.equal(releases.length, 1, `admission must be released exactly once, got ${JSON.stringify(releases)}`);
  assert.equal(releases[0].length, 0, `admission is released with retrieval, before publication, got ${JSON.stringify(releases[0])}`);

  resolveCleanup();
  await running;

  assert.equal(runSettled, true, "the runner must settle once the cleanup settled");
  assert.equal(releases.length, 1, "a late cleanup must not release admission a second time");
});

test("a follow-up job also collects and waits for its detached cleanup", async () => {
  let cleanupHook = null;
  let resolveCleanup = null;
  let clientKeySeen = null;
  const { run, emit, emitted } = harness({
    kind: "follow-up",
    answerFollowUp: async (options) => {
      clientKeySeen = options.llmClientKey;
      cleanupHook = typeof options.onBackgroundCleanup === "function" ? options.onBackgroundCleanup : null;
      if (cleanupHook) cleanupHook(new Promise((resolve) => { resolveCleanup = resolve; }));
      return { ...FINAL_ANSWER };
    },
  });

  let runSettled = false;
  const running = run({ signal: signalOf(), emit }).then(() => {
    runSettled = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.deepEqual(
    types(emitted),
    ["results", "answer"],
    `a follow-up job must not invent a draft, got ${JSON.stringify(types(emitted))}`,
  );
  assert.equal(clientKeySeen, "client-1", "the follow-up answer must receive the client key");
  assert.equal(
    typeof cleanupHook,
    "function",
    "a follow-up job runner must collect background cleanup through onBackgroundCleanup",
  );
  assert.equal(runSettled, false, "the follow-up runner must not settle while its cleanup is pending");

  resolveCleanup();
  await running;
  assert.equal(runSettled, true, "the follow-up runner must settle once the cleanup settled");
});

test("a cancelled search job still holds its slot until the detached cleanup settles", async () => {
  const controller = new AbortController();
  let cleanupHook = null;
  let resolveCleanup = null;
  const { run, emit, emitted } = harness({
    answerSearch: async ({ onBackgroundCleanup }) => {
      cleanupHook = typeof onBackgroundCleanup === "function" ? onBackgroundCleanup : null;
      if (cleanupHook) {
        cleanupHook(new Promise((resolve) => {
          resolveCleanup = resolve;
        }));
      }
      // The reader navigated away while the answer was still being generated.
      controller.abort();
      throw new DOMException("Search cancelled", "AbortError");
    },
  });

  let runSettled = false;
  const running = run({ signal: controller.signal, emit }).then(() => {
    runSettled = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.ok(types(emitted).includes("results"), "the listing must survive a cancelled answer");
  assert.equal(types(emitted).includes("answer"), false, "an aborted answer must not publish a final answer");
  assert.equal(
    typeof cleanupHook,
    "function",
    "a cancelled job must still collect the cleanup it detaches",
  );
  assert.equal(
    runSettled,
    false,
    "cancellation must not free the job slot while the aborted work is still draining",
  );

  resolveCleanup();
  await running;
  assert.equal(runSettled, true, "the cancelled job must settle once its cleanup settled");
});

// The job store replays retained public events, so a listing projection made at
// creation time can be served again after a permitted source closed its copied
// text window. Every event that carries a listing must therefore be projected
// against the clock at the moment it is emitted, not reused from an earlier one.
const EXPIRY_PAGE_URL = "https://www.keskkonnaportaal.ee/et/teemad/mets/metsastatistika";
const EXPIRY_TEXT = "Metsamaa pindala oli 2,3 miljonit hektarit.";
const EXPIRY_OBSERVED_AT = "2026-11-11T06:00:00.000Z";

// A publisher decision is bound to the URL it was observed on, so a fixture that
// reuses one policy for several URLs silently withholds their excerpts.
function expiringPolicyFor(url, unavailableAfter) {
  return observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    product: SOURCE_POLICY_PRODUCT,
    observedAt: EXPIRY_OBSERVED_AT,
    contentKind: "fetched-html",
    bodyHash: "a".repeat(64),
    artifactHash: "b".repeat(64),
    robotsObservation: { status: "allowed", origin: "https://www.keskkonnaportaal.ee", checkedAt: EXPIRY_OBSERVED_AT },
    html: `<!doctype html><html lang="et"><head><title>Mets</title>`
      + `<meta name="robots" content="unavailable_after: ${unavailableAfter}">`
      + `</head><body><main><h1>Mets</h1><p>${EXPIRY_TEXT}</p></main></body></html>`,
    headerInstances: [],
  });
}

function expiringListing(unavailableAfter) {
  const policy = expiringPolicyFor(EXPIRY_PAGE_URL, unavailableAfter);
  return {
    total: 1,
    page: 1,
    pageSize: 12,
    pageCount: 1,
    hasMore: false,
    items: [{
      id: "corpus-metsastatistika-1",
      url: EXPIRY_PAGE_URL,
      title: "Metsastatistika",
      organization: "Keskkonnaagentuur",
      type: "statistics",
      sourceTier: "official",
      published: "2026-10-01",
      summary: EXPIRY_TEXT,
      metadata: { source_policy: policy },
      _contentHash: "b".repeat(64),
    }],
    appliedFilters: { source: "all", category: "", year: null, sort: "relevance" },
    facets: { sources: [], categories: [], years: [] },
  };
}

test("a job re-projects every event so an expired excerpt never reaches a replay", async () => {
  const clock = { now: Date.parse("2026-11-11T12:00:00.000Z") };
  const listing = expiringListing("2026-11-11T12:30:00Z");
  const { run, emit, emitted } = harness({
    listing: async () => listing,
    publishListing: (value) => publicSearchListing(value, { now: clock.now }),
    answerSearch: async ({ onDraft }) => {
      // The model takes its time and the copy window closes meanwhile.
      clock.now = Date.parse("2026-11-11T13:00:00.000Z");
      if (typeof onDraft === "function") onDraft({ answer: "mustand", sources: [] });
      return { ...FINAL_ANSWER };
    },
  });

  await run({ signal: signalOf(), emit });

  assert.deepEqual(types(emitted), ["results", "draft", "answer"]);
  const results = emitted[0].payload.searchResults.items[0];
  assert.equal(results.summary, EXPIRY_TEXT, "the excerpt was permitted when the listing was published");
  assert.equal(results.url, EXPIRY_PAGE_URL);

  const draft = emitted[1].payload.result.searchResults.items[0];
  assert.equal(draft.summary, "", "a draft emitted after the window closed must not carry the excerpt");
  assert.equal(draft.url, EXPIRY_PAGE_URL, "the draft keeps the normal source link");

  const answer = emitted[2].payload.result.searchResults.items[0];
  assert.equal(answer.summary, "", "an answer emitted after the window closed must not carry the excerpt");
  assert.equal(answer.url, EXPIRY_PAGE_URL, "the answer keeps the normal source link");
  assert.equal(answer.title, "Metsastatistika");

  const publicJson = JSON.stringify(emitted.map((entry) => entry.payload));
  assert.doesNotMatch(publicJson, /unavailable|_sourcePolicy|source_policy|_contentHash/u, "no policy witness may reach the reader");
  assert.doesNotMatch(publicJson, /metsateadis/u, "the reader's query text must not travel in the published listing");
});

// --- event expiry, end to end through the real store -------------------------
//
// A public event that carried a permitted excerpt can be served again later, at
// which point the publisher's copy window may have closed. The public item has
// no policy field, so the event itself must carry one internal minimum bound and
// one safe replacement; the store substitutes by its own clock and never exposes
// either. These tests use the real store, the real runner and the real
// projection, with an injected store clock, so the substitution is deterministic
// and nothing is fetched.

const EXPIRY_T0 = Date.parse("2026-11-11T12:00:00.000Z");

// The answer stage reports the earliest copied-text window it committed to as an
// enumerable symbol, so the flow's `{...result}` spread carries it while JSON
// serialization cannot. Registered, so producer and consumer agree without an
// import cycle; EvidenceBinding exports the same registry symbol.
const ANSWER_SOURCE_EXPIRY = Symbol.for("keskkonnaportaal.answer-source-expiry");

function storeHarness({
  now,
  answerSearch,
  answerFollowUp,
  listing,
  listingRetentionProbe = (value) => value.windowId ? () => true : null,
  kind = "search",
  listingWindow,
  fallbackAnswer,
  scope,
  blockedPayload,
  publishListing,
  jobBytes,
}) {
  const store = createSearchJobStore({ now, ...(jobBytes ? { jobBytes } : {}) });
  const emitted = [];
  const run = createSearchJobRun({
    kind,
    scope: scope ? { ...SCOPE, ...scope } : { ...SCOPE },
    now,
    clientKey: "client-1",
    acquireSlot: async () => () => undefined,
    listing: listing ?? (async () => ({ ...LISTING })),
    listingRetentionProbe,
    answerSearch: async (options) => {
      emitted.push(options);
      return answerSearch ? answerSearch(options) : { ...FINAL_ANSWER };
    },
    answerFollowUp: async (options) => answerFollowUp ? answerFollowUp(options) : { ...FINAL_ANSWER },
    fallbackAnswer: fallbackAnswer
      ?? (({ reason }) => ({ answer: `varuvastus:${reason}`, sources: [] })),
    blockedPayload: blockedPayload
      ?? (() => ({ searchResults: { total: 0, items: [] }, answer: "ulatus" })),
    publishListing: publishListing ?? ((value) => publicSearchListing(value, { now: now() })),
    emptyListing: () => ({ total: 0, page: 1, pageSize: 12, pageCount: 0, hasMore: false, items: [] }),
    flow: streamListingThenAnswer,
    listingDeadline: (startedAt) => searchDeadline(startedAt),
    listingWindow: listingWindow ?? (({ remainingMs }) => progressiveListingBudgetMs({ remainingMs })),
    answerDeadline: (nowMs) => answerDeadline(nowMs),
    transportReserveMs: 250,
  });
  return { store, run, emitted };
}

async function settleJob(store, id, key) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const outcome = store.poll({ id, key, after: 0 });
    assert.equal(outcome.status, 200, `poll failed with ${outcome.status}`);
    if (outcome.body.state !== "running") return outcome.body;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("the job did not settle");
}

function jobId(value) {
  return { id: value, key: `${value}-key-0000000001` };
}

function currentJobSource() {
  const url = "https://www.keskkonnaportaal.ee/et/teemad/mets/uuenemine";
  const text = "Metsa uuendamist kirjeldab praegune ametlik allikas.";
  return {
    id: "official-current-forest",
    citation: 1,
    title: "Metsa uuendamine",
    organization: "Keskkonnaagentuur",
    sourceTier: "official",
    url,
    summary: text,
    content: text,
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: "current-forest-v1",
    _evidenceStatusAt: EXPIRY_OBSERVED_AT,
    freshness: { basis: "reviewed-at", maxAgeMs: 24 * 60 * 60 * 1_000, requiresSourceTimestamp: true },
    _contentHash: "b".repeat(64),
    _sourcePolicy: expiringPolicyFor(url, "2026-11-11T13:00:00Z"),
  };
}

function currentJobAnswer(source, now) {
  return publicResponse({
    query: "mets",
    total: 2,
    answer: {
      eyebrow: "Kontrollitud vastus",
      title: "Metsa uuendamine",
      intro: "Metsa uuendamist kirjeldab praegune ametlik allikas.",
      introCitations: [1],
      parts: [],
      note: "",
    },
    sources: [source],
  }, { now, copyNow: now });
}

function listingWithCurrentSource(unavailableAfter, source) {
  const listing = expiringListing(unavailableAfter);
  listing.items.push(source);
  listing.total = 2;
  return listing;
}

const MATURITY_QUERY = "Selgita lihtsate sõnadega, mida tähendab raieküps mets.";
const MATURITY_URL = "https://www.riigiteataja.ee/aktilisa/1310/5202/4011/KKM_16012009_m2_Lisa3.pdf";
const MATURITY_TEXT = "Raieküps mets on puistu, mille keskmine vanus on jõudnud puistu küpsusvanuseni.";

function storedJobSource({
  now,
  id = "18467",
  url = MATURITY_URL,
  title = "Metsa korraldamise juhend, lisa 3: Arenguklassid",
  summary = MATURITY_TEXT,
  headerInstances = [],
} = {}) {
  const fetchedAt = new Date(now - 60_000);
  const content = `${summary} Metsa arenguklassi järgi saab kirjeldada puistu seisundit.`;
  const contentHash = createHash("sha256").update(content).digest("hex");
  const pdf = url.endsWith(".pdf");
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt: fetchedAt.toISOString(),
    contentKind: pdf ? "fetched-pdf" : "fetched-html",
    bodyHash: "d".repeat(64),
    artifactHash: contentHash,
    robotsObservation: {
      status: "allowed",
      origin: new URL(url).origin,
      checkedAt: fetchedAt.toISOString(),
    },
    html: pdf ? "" : "<html><head><title>Mets</title></head><body>Mets</body></html>",
    headerInstances,
  });
  return publicSearchItem({
    id,
    source_key: "official-page-hydration",
    canonical_url: url,
    title,
    summary,
    content,
    organization: pdf ? "Riigi Teataja" : "Keskkonnainvesteeringute Keskus",
    category: pdf ? "Õigusakti lisa" : "Veebileht",
    published_at: new Date("2024-05-31T00:00:00Z"),
    published_label: "",
    topics: ["mets"],
    source_tier: "official",
    content_hash: contentHash,
    fetched_at: fetchedAt,
    metadata: {
      hydrated: true,
      source_kind: pdf ? "official-pdf-hydration" : "official-page-hydration",
      source_policy: policy,
      ...(pdf ? {
        pdf: { pageCount: 1, indexedPages: 1, complete: true },
        page_locators: [{ pageNumber: 1, start: 0, end: content.length }],
      } : {}),
    },
    index_allowed: true,
  }, true);
}

function maturityAnswer(source, now) {
  return publicResponse({
    query: MATURITY_QUERY,
    answer: {
      eyebrow: "Allikapõhine kokkuvõte",
      title: "Raieküps mets",
      intro: MATURITY_TEXT,
      introCitations: [1],
      parts: [],
      note: "",
    },
    sources: [{ ...source, citation: 1, evidenceExcerpt: source.summary }],
  }, { now, copyNow: now });
}

test("database-shaped duplicate witnesses preserve job answers until the actual copy expiry", async () => {
  const clock = { now: Date.now() };
  const expiresAt = Math.ceil(clock.now / 1_000) * 1_000 + 30_000;
  const fixture = {
    now: clock.now,
    headerInstances: [`unavailable_after: ${new Date(expiresAt).toISOString()}`],
  };
  const first = storedJobSource(fixture);
  const repeated = storedJobSource(fixture);
  assert.equal(first.id, "corpus-18467");
  assert.equal(first._answerEvidenceEligible, true, "the admitted fixture must survive the real database row projection");
  assert.equal(first.summary, MATURITY_TEXT);
  const listing = { total: 3, items: [first, currentJobSource(), repeated] };
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: MATURITY_QUERY, retrievalQuery: MATURITY_QUERY },
    listing: async () => listing,
    answerSearch: async ({ onDraft }) => {
      const answer = maturityAnswer(first, clock.now);
      onDraft(answer);
      return answer;
    },
  });
  const { id, key } = jobId("job-db-duplicate-witness");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.deepEqual(fresh.events.map(({ event }) => event.type), ["results", "draft", "answer"]);
    for (const { event } of fresh.events) {
      const items = (event.searchResults ?? event.result.searchResults).items;
      assert.equal(items[0].summary, MATURITY_TEXT);
      assert.equal(items[0].publicationYear, 2024);
      assert.equal(items[2].summary, MATURITY_TEXT);
      assert.match(items[0].id, /^official-[a-f0-9]{16}$/u);
      assert.equal(items[2].id, items[0].id, "both visible rows refer to the same stable witness");
      if (event.result) {
        assert.equal(event.result.answer.intro, MATURITY_TEXT);
        assert.deepEqual(event.result.answer.introCitations, [1]);
        assert.deepEqual(event.result.sources.map(({ id, citation, url }) => ({ id, citation, url })), [
          { id: items[0].id, citation: 1, url: MATURITY_URL },
        ]);
      }
    }

    clock.now = expiresAt;
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.deepEqual(replay.events.map(({ seq }) => seq), fresh.events.map(({ seq }) => seq));
    for (const { event } of replay.events) {
      const items = (event.searchResults ?? event.result.searchResults).items;
      assert.equal(items[0].url, MATURITY_URL);
      assert.equal(items[0].publicationYear, 2024);
      assert.equal(items[2].url, MATURITY_URL);
      assert.ok(!items[0].summary && !items[2].summary);
      if (event.result) {
        assert.equal(event.result.answer.eyebrow, "Allikas ei ole enam avaldatav");
        assert.deepEqual(event.result.answer.introCitations, []);
      }
    }
    assert.doesNotMatch(JSON.stringify(replay), /küpsusvanuseni|_sourcePolicy|_contentHash|expiresAt|fallback/u);
  } finally {
    await store.close();
  }
});

test("a conflicting duplicate database witness cannot borrow a permissive copy policy", async () => {
  const clock = { now: Date.now() };
  const current = storedJobSource({ now: clock.now });
  const blocked = storedJobSource({ now: clock.now, headerInstances: ["nosnippet"] });
  assert.equal(blocked.summary, "", "the stored robots policy must remove the blocked row's excerpt");
  assert.equal(blocked._answerEvidenceEligible, false);
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 2, items: [blocked, current] }),
    answerSearch: async () => maturityAnswer(current, clock.now),
  });
  const { id, key } = jobId("job-db-conflicting-witness");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const final = response.events.find(({ event }) => event.type === "answer").event.result;
    assert.deepEqual(final.answer.introCitations, []);
    assert.deepEqual(final.searchResults.items.map(({ url }) => url), [MATURITY_URL, MATURITY_URL]);
    assert.doesNotMatch(JSON.stringify(response), /küpsusvanuseni|_sourcePolicy|_contentHash/u);
  } finally {
    await store.close();
  }
});

test("conflicting policies for one canonical passage cannot hide behind an ID or URL alias", async () => {
  const clock = { now: EXPIRY_T0 };
  const allowed = expiringListing("2026-11-11T12:30:00Z").items[0];
  const canonicalAlias = "https://keskkonnaportaal.ee/teemad/mets/metsastatistika";
  for (const url of [EXPIRY_PAGE_URL, canonicalAlias]) {
    const restrictedPolicy = observeSourcePolicy({
      requestedUrl: url,
      finalUrl: url,
      product: SOURCE_POLICY_PRODUCT,
      observedAt: EXPIRY_OBSERVED_AT,
      contentKind: "fetched-html",
      bodyHash: "a".repeat(64),
      artifactHash: "b".repeat(64),
      robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: EXPIRY_OBSERVED_AT },
      html: '<meta name="robots" content="nosnippet"><main><p>Piiratud sisu.</p></main>',
      headerInstances: [],
    });
    const restricted = {
      ...allowed,
      id: "another-public-id",
      url,
      metadata: { source_policy: restrictedPolicy },
    };
    for (const items of [[allowed, restricted], [restricted, allowed]]) {
      const { store, run } = storeHarness({
        now: () => clock.now,
        listing: async () => ({ total: 2, items }),
        answerSearch: async () => ({ ...FINAL_ANSWER }),
      });
      const { id, key } = jobId(`job-conflict-${url === canonicalAlias ? "alias" : "id"}-${items[0] === allowed ? "a" : "b"}`);
      try {
        store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
        const response = await settleJob(store, id, key);
        const results = response.events.find(({ event }) => event.type === "results").event.searchResults;
        assert.deepEqual(results.items.map((item) => item.url), items.map((item) => item.url),
          "both original navigation URLs must remain");
        assert.equal(results.items.every((item) => !item.summary), true);
        assert.doesNotMatch(JSON.stringify(response), /2,3 miljonit|Piiratud sisu|source_policy/u);
      } finally {
        await store.close();
      }
    }
  }
});

test("compatible alias snapshots keep both links and their copies until expiry", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = expiringListing("2026-11-11T12:30:00Z").items[0];
  const alias = {
    ...source,
    id: "another-public-id",
    url: "https://keskkonnaportaal.ee/teemad/mets/metsastatistika",
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 2, items: [source, alias] }),
  });
  const { id, key } = jobId("job-compatible-passage-aliases");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const first = fresh.events.find(({ event }) => event.type === "results").event.searchResults.items;
    assert.deepEqual(first.map((item) => item.url), [source.url, alias.url]);
    assert.deepEqual(first.map((item) => item.summary), [EXPIRY_TEXT, EXPIRY_TEXT]);
    assert.notEqual(first[0].id, first[1].id, "different display IDs must not change passage identity");

    clock.now = Date.parse("2026-11-11T12:30:00Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const items = replay.events.find(({ event }) => event.type === "results").event.searchResults.items;
    assert.deepEqual(items.map((item) => item.url), [source.url, alias.url]);
    assert.equal(items.every((item) => !item.summary), true);
  } finally {
    await store.close();
  }
});

test("different locators within one resource keep their independently permitted passages", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = { ...expiringListing("2026-11-11T12:30:00Z").items[0], locator: "Esimene osa" };
  const second = {
    ...source,
    id: "another-public-id",
    locator: "Teine osa",
    summary: "Teine osa kirjeldab metsa kasvu.",
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 2, items: [source, second] }),
  });
  const { id, key } = jobId("job-distinct-passage-locators");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const items = fresh.events.find(({ event }) => event.type === "results").event.searchResults.items;
    assert.deepEqual(items.map((item) => item.locator), ["Esimene osa", "Teine osa"]);
    assert.deepEqual(items.map((item) => item.summary), [EXPIRY_TEXT, "Teine osa kirjeldab metsa kasvu."]);
  } finally {
    await store.close();
  }
});

test("a replayed weather answer expires with the observation rather than its later fetch", async () => {
  const observedAt = Date.parse("2026-11-11T12:00:00Z");
  const clock = { now: observedAt + 14 * 60_000 + 59_000 };
  const query = "Mis on praegune temperatuur Tallinnas?";
  const xml = `<observations timestamp="${observedAt / 1_000}"><station>`
    + "<name>Tallinn-Harku</name><longitude>24.6029</longitude><latitude>59.3981</latitude>"
    + "<airtemperature>14.2</airtemperature><relativehumidity>85</relativehumidity>"
    + "<airpressure>1008.4</airpressure><windspeed>2.5</windspeed>"
    + "<windspeedmax>4.1</windspeedmax><precipitations>0</precipitations>"
    + "</station></observations>";
  const [weather] = currentWeatherObservationFromXml(query, xml, { now: clock.now });
  assert.ok(weather);
  const source = {
    ...weather,
    _evidenceStatusAt: new Date(clock.now).toISOString(),
    fetched_at: new Date(clock.now).toISOString(),
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: query, retrievalQuery: query },
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => publicResponse(
      composeCurrentWeatherObservationResponse(query, [source], { now: clock.now }),
      { now: clock.now, copyNow: clock.now },
    ),
  });
  const { id, key } = jobId("job-weather-observation-expiry");
  try {
    store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const answer = fresh.events.find(({ event }) => event.type === "answer").event.result;
    assert.match(answer.answer.intro, /14,2 °C/u);
    assert.equal(answer.sources[0].url, source.url);

    clock.now = observedAt + 15 * 60_000;
    const replay = store.poll({ id, key, after: 0 }).body;
    const expiredAnswer = replay.events.find(({ event }) => event.type === "answer").event.result;
    assert.equal(expiredAnswer.answer.eyebrow, "Allikas ei ole enam avaldatav");
    assert.doesNotMatch(JSON.stringify(replay), /14,2 °C/u);
    assert.equal(expiredAnswer.sources[0].url, source.url);
  } finally {
    await store.close();
  }
});

test("an explicit observation validity end also closes replay before its freshness limit", async () => {
  const observedAt = Date.parse("2026-11-11T12:00:00Z");
  const clock = { now: observedAt };
  const query = "Mis on praegune temperatuur Tallinnas?";
  const xml = `<observations timestamp="${observedAt / 1_000}"><station>`
    + "<name>Tallinn-Harku</name><longitude>24.6029</longitude><latitude>59.3981</latitude>"
    + "<airtemperature>14.2</airtemperature><relativehumidity>85</relativehumidity>"
    + "<airpressure>1008.4</airpressure><windspeed>2.5</windspeed>"
    + "<windspeedmax>4.1</windspeedmax><precipitations>0</precipitations>"
    + "</station></observations>";
  const [weather] = currentWeatherObservationFromXml(query, xml, { now: clock.now });
  assert.ok(weather);
  const source = { ...weather, _evidenceValidUntil: new Date(observedAt + 2_000).toISOString() };
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: query, retrievalQuery: query },
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => publicResponse(
      composeCurrentWeatherObservationResponse(query, [source], { now: clock.now }),
      { now: clock.now, copyNow: clock.now },
    ),
  });
  const { id, key } = jobId("job-observation-validity-end");
  try {
    store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.match(JSON.stringify(fresh), /14,2 °C/u);
    clock.now += 2_000;
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.equal(replay.events.find(({ event }) => event.type === "answer").event.result.answer.eyebrow,
      "Allikas ei ole enam avaldatav");
    assert.doesNotMatch(JSON.stringify(replay), /14,2 °C/u);
  } finally {
    await store.close();
  }
});

test("a replayed forecast expires with its version even without a publisher deadline", async () => {
  const clock = { now: Date.parse("2026-08-21T10:00:00Z") };
  const query = "Milline on ilm Eestis homme?";
  const blocks = Array.from({ length: 4 }, (_value, index) => {
    const date = new Date(Date.parse("2026-08-21T00:00:00Z") + index * 24 * 60 * 60_000)
      .toISOString().slice(0, 10);
    return `<forecast date="${date}">`
      + `<night><phenomenon>Moderate rain</phenomenon><tempmin>${5 + index}</tempmin><tempmax>${10 + index}</tempmax>`
      + "<text>Öösel sajab mitmel pool vihma ja puhub mõõdukas tuul.</text></night>"
      + `<day><phenomenon>Variable clouds</phenomenon><tempmin>${12 + index}</tempmin><tempmax>${18 + index}</tempmax>`
      + "<text>Päeval on vahelduva pilvisusega ilm ja kohati sajab hoovihma.</text></day></forecast>";
  }).join("");
  const [source] = nationalWeatherForecastFromXml(query, `<forecasts>${blocks}</forecasts>`, {
    now: clock.now,
    fetchedAt: clock.now - 14 * 60_000 - 59_000,
  });
  assert.ok(source);
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: query, retrievalQuery: query },
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => publicResponse(
      composeNationalWeatherForecastResponse(query, [source], { now: clock.now }),
      { now: clock.now, copyNow: clock.now },
    ),
  });
  const { id, key } = jobId("job-forecast-version-expiry");
  try {
    store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.match(JSON.stringify(fresh), /13…19 °C/u);

    clock.now += 1_000;
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.equal(replay.events.find(({ event }) => event.type === "answer").event.result.answer.eyebrow,
      "Allikas ei ole enam avaldatav");
    assert.doesNotMatch(JSON.stringify(replay), /13…19 °C/u);
  } finally {
    await store.close();
  }
});

test("permitted navigation-only corpus snippets cannot revoke a valid official citation", async () => {
  const clock = { now: Date.now() };
  const current = storedJobSource({ now: clock.now });
  const navigation = storedJobSource({
    now: clock.now,
    id: "18468",
    url: "https://kik.ee/et/uudised/metsatoetused",
    title: "Metsatoetused",
    summary: "Metsaomanike toetuste kohta saab lugeda avalikust uudisest.",
  });
  assert.equal(navigation.summary, "Metsaomanike toetuste kohta saab lugeda avalikust uudisest.");
  assert.deepEqual(maturityAnswer(navigation, clock.now).sources, [],
    "a source allowed in the listing is still outside the answer citation allowlist");
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 2, items: [current, navigation] }),
    answerSearch: async () => maturityAnswer(current, clock.now),
  });
  const { id, key } = jobId("job-db-noncitation-navigation");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const final = response.events.find(({ event }) => event.type === "answer").event.result;
    assert.equal(final.searchResults.items[1].summary, "Metsaomanike toetuste kohta saab lugeda avalikust uudisest.");
    assert.equal(final.answer.intro, MATURITY_TEXT);
    assert.deepEqual(final.answer.introCitations, [1]);
    assert.deepEqual(final.sources.map(({ url }) => url), [MATURITY_URL]);
  } finally {
    await store.close();
  }
});

test("a withdrawn listing excerpt does not discard an independently current cited answer", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listingWithCurrentSource("2026-11-11T11:59:00Z", source),
    answerSearch: async () => currentJobAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-withdrawn-listing");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const results = fresh.events.find((entry) => entry.event.type === "results").event.searchResults;
    const answer = fresh.events.find((entry) => entry.event.type === "answer").event.result;

    assert.equal(results.items[0].summary, "", "the withdrawn listing excerpt must never be shown");
    assert.equal(results.items[0].url, EXPIRY_PAGE_URL, "its link remains available");
    assert.equal(results.items[1].summary, source.summary, "the current source is visible in the listing");
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.deepEqual(answer.answer.introCitations, [1]);
    assert.equal(answer.sources[0].url, source.url, "the answer cites the visible current source");
    assert.equal(answer.searchResults.items[0].summary, "");
    assert.doesNotMatch(JSON.stringify(fresh), /2,3 miljonit|_sourcePolicy|source_policy|_contentHash/u);

    clock.now = Date.parse("2026-11-11T13:01:00Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const expiredAnswer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(expiredAnswer.answer.eyebrow, "Allikas ei ole enam avaldatav",
      "the answer's own source window must still be enforced");
    assert.doesNotMatch(JSON.stringify(replay), /Metsa uuendamist kirjeldab|2,3 miljonit/u);
  } finally {
    await store.close();
  }
});

test("a nosnippet source keeps its link without expiring another source's current answer", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const listing = listingWithCurrentSource("2026-11-11T13:00:00Z", source);
  const restrictedPolicy = observeSourcePolicy({
    requestedUrl: EXPIRY_PAGE_URL,
    finalUrl: EXPIRY_PAGE_URL,
    observedAt: EXPIRY_OBSERVED_AT,
    contentKind: "fetched-html",
    bodyHash: "a".repeat(64),
    artifactHash: "b".repeat(64),
    robotsObservation: {
      status: "allowed",
      origin: "https://www.keskkonnaportaal.ee",
      checkedAt: EXPIRY_OBSERVED_AT,
    },
    html: '<meta name="robots" content="nosnippet"><main><p>Piiratud sisu.</p></main>',
    headerInstances: [],
  });
  Object.assign(listing.items[0], {
    metadata: { source_policy: restrictedPolicy },
    _evidenceStatusAt: EXPIRY_OBSERVED_AT,
    freshness: { basis: "reviewed-at", maxAgeMs: 60 * 60 * 1_000, requiresSourceTimestamp: true },
  });
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listing,
    answerSearch: async () => currentJobAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-restricted-listing");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const results = response.events.find((entry) => entry.event.type === "results").event.searchResults;
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(results.items[0].url, EXPIRY_PAGE_URL);
    assert.equal(results.items[0].summary, "", "nosnippet must remain effective");
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.doesNotMatch(JSON.stringify(response), /2,3 miljonit|Piiratud sisu|source_policy/u);
  } finally {
    await store.close();
  }
});

test("a full listing of stale route-only pages cannot withdraw a separately current cited answer", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const makePage = (index, ageMs) => storedJobSource({
    now: clock.now - ageMs,
    id: String(20000 + index),
    url: `https://www.keskkonnaportaal.ee/et/teemad/mets/leht_${index}`,
    summary: "Ametlik allikas kirjeldab metsa teemat ja selle tausta.",
  });
  const stale = Array.from({ length: 6 }, (_value, index) => ({
    ...makePage(index, 8 * 24 * 60 * 60 * 1_000),
    evidencePolicy: "route-only",
    _answerEvidenceEligible: false,
  }));
  const current = Array.from({ length: 5 }, (_value, index) => makePage(index + 6, 0));
  for (const source of stale) {
    assert.equal(projectSearchListingCopy(source, clock.now).permitted, true);
    assert.equal(sourceCanSupportPublicCitation(source, { now: clock.now }).eligible, false);
  }
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 12, items: [cited, ...stale, ...current] }),
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-full-stale-navigation");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const results = response.events.find((entry) => entry.event.type === "results").event.searchResults;
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(results.items.length, 12);
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.deepEqual(answer.answer.introCitations, [1]);
    assert.equal(answer.sources[0].url, cited.url);
    assert.equal(answer.searchResults.items.length, 12);
    assert.ok(answer.searchResults.items.slice(1, 7).every((item) => item.summary),
      "publisher-permitted route-only page summaries remain visible");
    assert.ok(results.items[1].summary, "the initial results retain the permitted publisher snippet");
    assert.equal(answer.searchResults.items[0].summary, cited.summary);
    assert.ok(answer.searchResults.items[7].summary, "an independently current listing summary remains visible");
    assert.doesNotMatch(JSON.stringify(response), /_sourcePolicy|source_policy|_contentHash/u);
  } finally {
    await store.close();
  }
});

test("a hidden cited source cannot be rescued by an unrelated stale listing", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const stale = {
    ...storedJobSource({ now: clock.now - 8 * 24 * 60 * 60 * 1_000 }),
    evidencePolicy: "route-only",
    _answerEvidenceEligible: false,
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 1, items: [stale] }),
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-hidden-cited-source");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
    assert.deepEqual(answer.answer.introCitations, []);
  } finally {
    await store.close();
  }
});

test("a mismatched cited snapshot is withdrawn even without a listing copy or expired deadline", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const changed = { ...cited, summary: "", content: "Sama allika teine sisu." };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 1, items: [changed] }),
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-mismatched-cited-snapshot");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
    assert.deepEqual(answer.answer.introCitations, []);
    assert.doesNotMatch(JSON.stringify(answer.answer), /Metsa uuendamist kirjeldab/u);
  } finally {
    await store.close();
  }
});

test("the job rechecks a query-selected citation against the same source and context", async () => {
  const clock = { now: EXPIRY_T0 };
  const query = "Kuidas aru saada, kas see loeb metsa uuenemiseks?";
  const statement = "Mets loetakse uuenenuks, kui alal kasvab ühtlaselt piisavalt sobivaid puid.";
  const source = storedJobSource({
    now: clock.now,
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/uuenemise-tingimused",
    summary: statement,
  });
  const [projected] = evidenceDocumentsFromListing({ items: [source] }, { query, now: clock.now });
  assert.ok(projected, "the current source must admit the query-selected passage");
  assert.equal(projected.summary ?? "", "", "the evidence projection spends its budget on the body");
  assert.notEqual(source.summary, projected.summary, "the raw listing keeps its independent summary");
  const card = publicResponse({
    query,
    answer: { eyebrow: "Kontrollitud vastus", title: "Metsa uuenemine", intro: statement, introCitations: [1], parts: [], note: "" },
    sources: [{ ...projected, citation: 1, evidenceExcerpt: projected.content }],
  }, { now: clock.now, copyNow: clock.now });
  const altered = { ...source, content: "Mets loetakse uuenenuks, kui alal kasvab hoopis teine taimestik." };
  for (const [label, ranked, request, context, kind, expected] of [
    ["matching", source, query, query, "search", true],
    ["follow-up", source, "Kas see loeb?", query, "follow-up", true],
    ["changed", altered, query, query, "search", false],
    ["other-context", source, "Kuidas hooldada noort metsa?", "Kuidas hooldada noort metsa?", "search", false],
  ]) {
    const listing = {
      total: 1, page: 1, pageSize: 12, pageCount: 1, windowId: "query-projection-window",
      items: [ranked], evidenceCandidates: [ranked],
    };
    const { store, run } = storeHarness({
      now: () => clock.now,
      kind,
      scope: { question: request, retrievalQuery: context },
      listing: async () => listing,
      answerSearch: async () => card,
      answerFollowUp: async () => card,
    });
    const { id, key } = jobId(`job-query-projection-${label}`);
    try {
      store.start({ id, key, kind, payload: { q: request }, clientKey: "client-1", run });
      const response = await settleJob(store, id, key);
      const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
      if (expected) {
        assert.equal(answer.answer.intro, statement);
        assert.deepEqual(answer.answer.introCitations, [1]);
        assert.equal(answer.sources[0].listingRank, 1, "the same proof also locates the visible source");
      } else {
        assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
        assert.deepEqual(answer.answer.introCitations, []);
      }
      assert.doesNotMatch(JSON.stringify(response), /_sourcePolicy|source_policy|_contentHash|snapshotHash/u);
    } finally {
      await store.close();
    }
  }
});

test("the job rechecks a query-selected citation using the minimized owner context", async () => {
  const clock = { now: EXPIRY_T0 };
  const question = "Sain metsatüki päranduseks. Kuidas aru saada, kas mets loetakse uuenenuks?";
  const safeQuery = minimizePublicProviderQuery(question);
  assert.ok(safeQuery && safeQuery !== question);
  const statement = "Mets loetakse uuenenuks, kui alal kasvab ühtlaselt piisavalt sobivaid puid.";
  const source = storedJobSource({
    now: clock.now,
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/uuenemise-tingimused",
    summary: statement,
  });
  const [projected] = evidenceDocumentsFromListing({ items: [source] }, { query: safeQuery, now: clock.now });
  assert.ok(projected);
  assert.equal(projected.summary ?? "", "");
  const card = publicResponse({
    query: safeQuery,
    answer: { eyebrow: "Kontrollitud vastus", title: "Metsa uuenemine", intro: statement, introCitations: [1], parts: [], note: "" },
    sources: [{ ...projected, citation: 1, evidenceExcerpt: projected.content }],
  }, { now: clock.now, copyNow: clock.now });
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question, retrievalQuery: question },
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => card,
  });
  const { id, key } = jobId("job-query-projection-minimized");
  try {
    store.start({ id, key, kind: "search", payload: { q: question }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.intro, statement);
    assert.deepEqual(answer.answer.introCitations, [1]);
    assert.doesNotMatch(JSON.stringify(response), /päranduseks|Sain metsatüki/u);
  } finally {
    await store.close();
  }
});

test("a ranked candidate without a retained window cannot support a public answer", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const visible = {
    ...storedJobSource({ now: clock.now - 8 * 24 * 60 * 60 * 1_000 }),
    evidencePolicy: "route-only",
    _answerEvidenceEligible: false,
  };
  const { store, run, emitted } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 1, items: [visible], evidenceCandidates: [visible, cited] }),
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-ranked-candidate-evidence");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    assert.equal(response.state, "complete");
    assert.deepEqual(emitted[0].searchResults.evidenceCandidates, [visible]);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(answer.answer.introCitations, []);
    assert.deepEqual(answer.sources, []);
  } finally {
    await store.close();
  }
});

test("a cited retained second page source carries its true frozen listing location", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const first = storedJobSource({ now: clock.now });
  const listing = {
    total: 2, page: 1, pageSize: 1, pageCount: 2, windowId: "synthetic-window",
    items: [first], evidenceCandidates: [first, cited],
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listing,
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-ranked-location");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const source = response.events.find((entry) => entry.event.type === "answer").event.result.sources[0];
    assert.equal(source.listingRank, 2);
    assert.equal(source.listingPage, 2);
    assert.equal(source.listingWindowId, "synthetic-window");
  } finally {
    await store.close();
  }
});

function twoPageAnswer(first, second, now) {
  return publicResponse({
    query: "mets",
    answer: {
      eyebrow: "Allikapõhine kokkuvõte",
      title: "Mets",
      intro: MATURITY_TEXT,
      introCitations: [1],
      parts: [{ title: "Metsa uuendamine", text: second.summary, citations: [2] }],
      note: "Üksikasjad pärinevad mõlemast allikast.",
    },
    sources: [
      { ...first, citation: 1, evidenceExcerpt: first.summary },
      { ...second, citation: 2, evidenceExcerpt: second.summary },
    ],
  }, { now, copyNow: now });
}

for (const loseWindowDuringAnswer of [false, true]) {
  test(`a retained citation is scoped to its exact window ${loseWindowDuringAnswer ? "at final emission" : "at late poll"}`, async () => {
    const clock = { now: EXPIRY_T0 };
    const first = storedJobSource({ now: clock.now });
    const second = currentJobSource();
    const listing = {
      total: 2, page: 1, pageSize: 1, pageCount: 2, windowId: "synthetic-window",
      queryRevision: "same-revision", items: [first], evidenceCandidates: [first, second],
    };
    let retained = true;
    let projections = 0;
    const { store, run } = storeHarness({
      now: () => clock.now,
      listing: async () => listing,
      listingRetentionProbe: (value) => value === listing ? () => retained : null,
      answerSearch: async ({ searchResults, onDraft }) => {
        assert.equal(searchResults, listing, "the usable window must keep its exact source order");
        const answer = twoPageAnswer(first, second, clock.now);
        onDraft(answer);
        if (loseWindowDuringAnswer) retained = false;
        return answer;
      },
      publishListing: (value) => {
        const published = publicSearchListing(value, { now: clock.now });
        // A final event can present safe link metadata differently from the
        // draft. That cannot erase an independent citation position.
        if (++projections === 3) published.items[0].title = "Metsa korraldamise juhend";
        return published;
      },
    });
    const { id, key } = jobId(`job-window-${loseWindowDuringAnswer}`);
    const assertVisibleOnly = ({ result }) => {
      assert.equal(result.answer.intro, MATURITY_TEXT);
      assert.deepEqual(result.answer.introCitations, [1]);
      assert.deepEqual(result.answer.parts, []);
      assert.equal(result.answer.note, "");
      assert.deepEqual(result.sources.map(({ url, listingPage }) => [url, listingPage]), [[first.url, undefined]]);
      assert.doesNotMatch(JSON.stringify(result), /_sourcePolicy|snapshotHash/u);
    };
    try {
      store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
      const response = await settleJob(store, id, key);
      assert.equal(response.state, "complete");
      const [ordinary, draft, final] = response.events;
      assert.equal(ordinary.event.searchResults.items[0].url, first.url);
      if (loseWindowDuringAnswer) {
        assertVisibleOnly(final.event);
      } else {
        for (const { event } of [draft, final]) {
          assert.deepEqual(event.result.sources.map(({ listingRank, listingPage }) => [listingRank, listingPage]), [[1, 1], [2, 2]]);
          assert.equal(event.result.sources[1].listingWindowId, ordinary.event.searchResults.windowId);
          assert.deepEqual(event.result.answer.parts[0].citations, [2]);
        }
      }

      retained = false;
      const replay = store.poll({ id, key, after: ordinary.seq }).body;
      assert.deepEqual(replay.events.map(({ seq }) => seq), [draft.seq, final.seq]);
      for (const { event } of replay.events) assertVisibleOnly(event);
    } finally {
      await store.close();
    }
  });
}

test("unproven off-page corpus provenance cannot remove independent citations", async () => {
  const clock = { now: EXPIRY_T0 };
  const first = storedJobSource({ now: clock.now });
  const uncertain = withUnprovenCorpusProvenance(storedJobSource({
    now: clock.now, id: "18468",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/kasvukoht",
    title: "Metsakasvukoht",
    summary: "Kasvukohatüüp kirjeldab seda, millistes tingimustes mets kasvab.",
  }));
  const third = currentJobSource();
  const ranked = [first, uncertain, third];
  const card = publicResponse({
    query: "mets",
    answer: {
      eyebrow: "Allikapõhine kokkuvõte",
      title: "Mets",
      intro: first.summary,
      introCitations: [1],
      parts: [
        { title: "Kasvukoht", text: uncertain.summary, citations: [2] },
        { title: "Uuendamine", text: third.summary, citations: [3] },
      ],
      note: "",
    },
    sources: ranked.map((source, index) => ({ ...source, citation: index + 1, evidenceExcerpt: source.summary })),
  }, { now: clock.now, copyNow: clock.now });

  for (const [page, expected] of [[1, [1, 3]], [2, [1, 2, 3]]]) {
    let retained = true;
    const listing = {
      total: 3, page, pageSize: 1, pageCount: 3, windowId: "mixed-provenance",
      queryRevision: "same-revision", items: [ranked[page - 1]], evidenceCandidates: ranked,
    };
    const { store, run } = storeHarness({
      now: () => clock.now,
      scope: { page, pageSize: 1 },
      listing: async () => listing,
      listingRetentionProbe: (value) => value === listing ? () => retained : null,
      answerSearch: async () => card,
    });
    const { id, key } = jobId(`job-mixed-provenance-page-${page}`);
    try {
      store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
      const { events: [ordinary, final] } = await settleJob(store, id, key);
      assert.deepEqual(final.event.result.sources.map((source) => source.citation), expected);
      assert.deepEqual(final.event.result.sources.map((source) => source.listingRank), expected);
      assert.deepEqual(final.event.result.answer.parts.flatMap((part) => part.citations), expected.slice(1));

      retained = false;
      const { result } = store.poll({ id, key, after: ordinary.seq }).body.events[0].event;
      assert.deepEqual(result.sources.map((source) => source.citation), [page]);
      assert.equal(result.sources[0].listingRank, undefined);
      assert.deepEqual(result.answer.introCitations, page === 1 ? [1] : []);
      assert.deepEqual(result.answer.parts.flatMap((part) => part.citations), page === 1 ? [] : [2]);
    } finally {
      await store.close();
    }
  }
});

test("a finished job replays its derived-page citation without the derived view", async () => {
  const clock = { now: EXPIRY_T0 };
  const first = storedJobSource({ now: clock.now });
  const second = currentJobSource();
  let derived = {
    total: 2, page: 2, pageSize: 1, pageCount: 2, windowId: "derived-window",
    queryRevision: "safe-revision", items: [first], evidenceCandidates: [second, first],
  };
  const marker = Object.freeze({});
  let retainedMarker = marker;
  const isMarkerRetained = (candidate) => retainedMarker === candidate;
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { page: 2, pageSize: 1 },
    listing: async () => derived,
    listingRetentionProbe: (value) => value === derived ? isMarkerRetained.bind(null, marker) : null,
    answerSearch: async () => twoPageAnswer(first, second, clock.now),
  });
  const { id, key } = jobId("job-derived-page-marker");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const [ordinary, final] = response.events;
    assert.deepEqual(final.event.result.sources.map((source) => source.listingRank), [2, 1]);

    derived = null;
    const pollAnswer = () => store.poll({ id, key, after: ordinary.seq }).body.events[0].event.result;
    assert.deepEqual(pollAnswer().answer.parts[0]?.citations, [2]);

    retainedMarker = Object.freeze({});
    const afterEviction = pollAnswer();
    assert.equal(afterEviction.answer.intro, MATURITY_TEXT);
    assert.deepEqual(afterEviction.answer.introCitations, [1]);
    assert.deepEqual(afterEviction.answer.parts, []);
    assert.deepEqual(afterEviction.sources.map((source) => source.url), [first.url]);
  } finally {
    await store.close();
  }
});

for (const [label, invalidation] of [
  ["confirmed", { rowCount: 1, possiblyRevoked: true }],
  ["ambiguous", { rowCount: 1 }],
]) {
  test(`a ${label} policy epoch change withdraws already stored first-page text`, async () => {
    const clock = { now: EXPIRY_T0 };
    const source = storedJobSource({ now: clock.now });
    const { store, run } = storeHarness({
      now: () => clock.now,
      listing: async () => ({ total: 1, items: [source] }),
      answerSearch: async ({ onDraft }) => {
        const answer = maturityAnswer(source, clock.now);
        onDraft(answer);
        return answer;
      },
    });
    const { id, key } = jobId(`job-first-page-policy-${label}`);
    try {
      store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
      const before = await settleJob(store, id, key);
      assert.deepEqual(before.events.map(({ event }) => event.type), ["results", "draft", "answer"]);
      assert.equal(before.events[0].event.searchResults.items[0].summary, MATURITY_TEXT);
      for (const { event } of before.events.slice(1)) assert.deepEqual(event.result.answer.introCitations, [1]);

      invalidateAfterHydrationAttempt({ rowCount: 1, possiblyRevoked: false });
      assert.deepEqual(store.poll({ id, key, after: 0 }).body.events, before.events);
      corpusListingWindows.clear();
      assert.deepEqual(store.poll({ id, key, after: 0 }).body.events, before.events);

      invalidateAfterHydrationAttempt(invalidation);
      const after = store.poll({ id, key, after: 0 }).body;
      assert.deepEqual(after.events.map(({ seq }) => seq), before.events.map(({ seq }) => seq));
      assert.equal(after.events[0].event.searchResults.items[0].url, MATURITY_URL);
      assert.equal(after.events[0].event.searchResults.items[0].summary, "");
      for (const { event } of after.events.slice(1)) {
        assert.equal(event.result.answer.eyebrow, "Allikas ei ole enam avaldatav");
        assert.deepEqual(event.result.answer.introCitations, []);
        assert.equal(event.result.sources[0].url, MATURITY_URL);
      }
      assert.doesNotMatch(JSON.stringify(after), /Raieküps mets on puistu/u);
    } finally {
      await store.close();
    }
  });
}

test("a policy epoch change during retrieval cannot supply answer evidence", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = storedJobSource({ now: clock.now });
  const { store, run, emitted } = storeHarness({
    now: () => clock.now,
    listing: async () => {
      invalidateAfterHydrationAttempt({ rowCount: 1, possiblyRevoked: true });
      return { total: 1, items: [source], evidenceCandidates: [source] };
    },
    answerSearch: async () => maturityAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-policy-during-retrieval");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    assert.deepEqual(emitted[0].searchResults.items, []);
    assert.deepEqual(emitted[0].searchResults.evidenceCandidates, []);
    const [ordinary, final] = response.events.map(({ event }) => event);
    assert.equal(ordinary.searchResults.items[0].url, MATURITY_URL);
    assert.equal(ordinary.searchResults.items[0].summary, "");
    assert.deepEqual(final.result.answer.introCitations, []);
    assert.doesNotMatch(JSON.stringify(response), /Raieküps mets on puistu/u);
  } finally {
    await store.close();
  }
});

test("a supplementary first page does not hide a proven official second page location", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const first = {
    id: "supplementary", title: "Täiendav allikas", url: "https://example.com/forest",
    sourceTier: "supplementary", summary: "",
  };
  const listing = {
    total: 2, page: 1, pageSize: 1, pageCount: 2, windowId: "synthetic-window",
    items: [first], evidenceCandidates: [first, cited],
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listing,
    answerSearch: async () => currentJobAnswer(cited, clock.now),
  });
  const { id, key } = jobId("job-ranked-location-supplementary");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const source = response.events.find((entry) => entry.event.type === "answer").event.result.sources[0];
    assert.equal(source.listingRank, 2);
    assert.equal(source.listingPage, 2);
    assert.equal(source.listingWindowId, "synthetic-window");
  } finally {
    await store.close();
  }
});

test("a mismatched prefix or a fourth page cannot support a public citation", async () => {
  const clock = { now: EXPIRY_T0 };
  const cited = currentJobSource();
  const first = storedJobSource({ now: clock.now });
  for (const [label, candidates, pageCount] of [
    ["reordered", [cited, first], 2],
    ["fourth", [first, first, first, cited], 4],
  ]) {
    const listing = {
      total: candidates.length, page: 1, pageSize: 1, pageCount,
      windowId: "synthetic-window", items: [first], evidenceCandidates: candidates,
    };
    const { store, run } = storeHarness({
      now: () => clock.now,
      listing: async () => listing,
      answerSearch: async () => currentJobAnswer(cited, clock.now),
    });
    const { id, key } = jobId(`job-ranked-location-${label}`);
    try {
      store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
      const response = await settleJob(store, id, key);
      const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
      assert.deepEqual(answer.answer.introCitations, []);
      assert.deepEqual(answer.sources, []);
    } finally {
      await store.close();
    }
  }
});

test("only the real reviewed navigation binding can promote a route at the same URL", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const route = { ...source, evidencePolicy: "route-only", _answerEvidenceEligible: false };
  const reviewed = reviewedNavigationCitationSource(source, 1, route);
  const forged = { ...reviewed, _visibleServiceWitness: { ...reviewed._visibleServiceWitness } };
  const conflict = { ...source, summary: "Sama allika teine sisu.", content: "Sama allika teine sisu." };
  for (const [label, candidate, extra, admitted] of [
    ["bound", reviewed, [], true],
    ["unbound", forged, [], false],
    ["conflicting", reviewed, [conflict], false],
  ]) {
    const { store, run } = storeHarness({
      now: () => clock.now,
      listing: async () => ({ total: 1 + extra.length, items: [route, ...extra] }),
      answerSearch: async () => currentJobAnswer(candidate, clock.now),
    });
    const { id, key } = jobId(`job-reviewed-navigation-${label}`);
    try {
      store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
      const response = await settleJob(store, id, key);
      const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
      if (admitted) {
        assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
        assert.deepEqual(answer.answer.introCitations, [1]);
      } else {
        assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
        assert.deepEqual(answer.answer.introCitations, []);
      }
    } finally {
      await store.close();
    }
  }
});

test("a legacy answer without the new in-process proof retains its existing delivery path", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const legacy = structuredClone(currentJobAnswer(source, clock.now));
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => legacy,
  });
  const { id, key } = jobId("job-legacy-answer-proof");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.deepEqual(answer.answer.introCitations, [1]);
  } finally {
    await store.close();
  }
});

test("stale unrelated evidence cannot expire a current answer or override snippet permission", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const stale = storedJobSource({ now: clock.now - 8 * 24 * 60 * 60 * 1_000 });
  const restricted = storedJobSource({
    now: clock.now - 8 * 24 * 60 * 60 * 1_000,
    id: "18468",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/piiratud",
    headerInstances: ["nosnippet"],
  });
  const missingPolicy = {
    ...stale,
    id: "corpus-18469",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/tundmatu",
  };
  delete missingPolicy._sourcePolicy;
  delete missingPolicy._sourcePolicyBinding;
  const wrongPolicy = {
    ...stale,
    id: "corpus-18470",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/muu",
  };
  assert.equal(sourceCanSupportPublicCitation(stale, { now: clock.now }).eligible, false,
    "the old row must not be usable as answer evidence");
  assert.equal(projectSearchListingCopy(stale, clock.now).permitted, true,
    "the publisher still permits this row's listing snippet");
  assert.equal(projectSearchListingCopy(restricted, clock.now).permitted, false,
    "a different source's nosnippet policy must still be enforced");
  assert.equal(projectSearchListingCopy(missingPolicy, clock.now).permitted, false,
    "a fetched row without a publisher witness cannot publish a snippet");
  assert.equal(projectSearchListingCopy(wrongPolicy, clock.now).permitted, false,
    "a witness for another resource cannot publish a snippet");
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 5, items: [stale, restricted, missingPolicy, wrongPolicy, source] }),
    answerSearch: async () => currentJobAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-stale-unrelated-snippet");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const results = response.events.find((entry) => entry.event.type === "results").event.searchResults;
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(results.items[0].summary, MATURITY_TEXT);
    assert.equal(results.items[1].summary, "");
    assert.equal(results.items[2].summary, "");
    assert.equal(results.items[3].summary, "");
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.deepEqual(answer.answer.introCitations, [1]);
    assert.equal(answer.sources[0].url, source.url);
    assert.equal(answer.searchResults.items[0].summary, MATURITY_TEXT);
    assert.equal(answer.searchResults.items[1].summary, "");
    assert.equal(answer.searchResults.items[2].summary, "");
    assert.equal(answer.searchResults.items[3].summary, "");
    assert.doesNotMatch(JSON.stringify(response), /_sourcePolicy|source_policy|_contentHash/u);

    clock.now = Date.parse("2026-11-11T13:00:00Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const expiredAnswer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(expiredAnswer.answer.eyebrow, "Allikas ei ole enam avaldatav",
      "the answer's own source window must still be enforced");
    assert.doesNotMatch(JSON.stringify(expiredAnswer), /Metsa uuendamist kirjeldab/u);
  } finally {
    await store.close();
  }
});

test("a real publisher deadline still removes an unrelated listing snippet on replay", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listingWithCurrentSource("2026-11-11T12:00:10Z", source),
    answerSearch: async () => currentJobAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-publisher-snippet-expiry");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const freshResults = fresh.events.find((entry) => entry.event.type === "results").event.searchResults;
    const answer = fresh.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(freshResults.items[0].summary, EXPIRY_TEXT);
    assert.equal(answer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.");
    assert.ok(!answer.searchResults.items[0].summary);

    clock.now += 10_000;
    const replay = store.poll({ id, key, after: 0 }).body;
    const results = replay.events.find((entry) => entry.event.type === "results").event.searchResults;
    const expiredAnswer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(results.items[0].summary, "");
    assert.equal(results.items[0].url, EXPIRY_PAGE_URL);
    assert.equal(expiredAnswer.answer.intro, "Metsa uuendamist kirjeldab praegune ametlik allikas.",
      "an independent current citation must not expire with an unrelated publisher's snippet");
    assert.deepEqual(expiredAnswer.answer.introCitations, [1]);
    assert.doesNotMatch(JSON.stringify(replay), /2,3 miljonit/u);
  } finally {
    await store.close();
  }
});

test("a cited source's evidence freshness expires the answer but not its permitted page snippet", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = storedJobSource({ now: clock.now - 7 * 24 * 60 * 60 * 1_000 + 80_000 });
  assert.equal(sourceCanSupportPublicCitation(source, { now: clock.now }).eligible, true);
  assert.equal(projectSearchListingCopy(source, clock.now).permitted, true);
  const filters = { source: "official", category: "Õigusakti lisa", year: 2024, sort: "newest" };
  const facets = {
    sources: [{ value: "official", count: 1 }],
    categories: [{ value: "Õigusakti lisa", count: 1 }],
    years: [{ value: 2024, count: 1 }],
  };
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: MATURITY_QUERY, retrievalQuery: MATURITY_QUERY },
    listing: async () => ({ total: 1, items: [source], appliedFilters: filters, facets,
      queryRevision: "revision:1", windowId: "window_1" }),
    answerSearch: async () => maturityAnswer(source, clock.now),
  });
  const { id, key } = jobId("job-cited-evidence-expiry");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const answer = fresh.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.intro, MATURITY_TEXT);
    assert.deepEqual(answer.answer.introCitations, [1]);

    clock.now += 20_001;
    assert.equal(sourceCanSupportPublicCitation(source, { now: clock.now }).eligible, false);
    const replay = store.poll({ id, key, after: 0 }).body;
    const results = replay.events.find((entry) => entry.event.type === "results").event.searchResults;
    const expiredAnswer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(results.items[0].summary, MATURITY_TEXT, "the publisher still permits the page snippet");
    assert.equal(expiredAnswer.answer.eyebrow, "Allikas ei ole enam avaldatav");
    assert.deepEqual(expiredAnswer.answer.introCitations, []);
    assert.deepEqual(expiredAnswer.searchResults.appliedFilters, filters);
    assert.deepEqual(expiredAnswer.searchResults.facets, facets);
    assert.equal(expiredAnswer.searchResults.queryRevision, "revision:1");
    assert.equal(expiredAnswer.searchResults.windowId, "window_1");
    assert.doesNotMatch(JSON.stringify(expiredAnswer), /küpsusvanuseni/u);
  } finally {
    await store.close();
  }
});

test("an unproven listing projection keeps the conservative raw-source expiry", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listingWithCurrentSource("2026-11-11T11:59:00Z", source),
    answerSearch: async () => currentJobAnswer(source, clock.now),
    publishListing: (value) => {
      const listing = publicSearchListing(value, { now: clock.now });
      listing.items[0] = { ...listing.items[0], url: source.url };
      return listing;
    },
  });
  const { id, key } = jobId("job-unproven-listing");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav",
      "a listing item with an unproven source identity must fail closed");
    assert.doesNotMatch(JSON.stringify(response), /2,3 miljonit/u);
  } finally {
    await store.close();
  }
});

test("unexpected copied fields in a projected listing are withheld on replay", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => listingWithCurrentSource("2026-11-11T11:59:00Z", source),
    answerSearch: async () => currentJobAnswer(source, clock.now),
    publishListing: (value) => {
      const listing = publicSearchListing(value, { now: clock.now });
      listing.items[0] = { ...listing.items[0], content: "PIIRATUD_SISU_MARKER" };
      return listing;
    },
  });
  const { id, key } = jobId("job-unexpected-listing-copy");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    assert.doesNotMatch(JSON.stringify(response), /PIIRATUD_SISU_MARKER/u,
      "unexpected copied fields cannot bypass the links-only replacement");
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
  } finally {
    await store.close();
  }
});

test("an unexpected copied listing envelope cannot escape a links-only fallback", async () => {
  const clock = { now: EXPIRY_T0 };
  const source = currentJobSource();
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => currentJobAnswer(source, clock.now),
    publishListing: (value) => ({
      ...publicSearchListing(value, { now: clock.now }),
      content: "PIIRATUD_LOENDI_MARKER",
    }),
  });
  const { id, key } = jobId("job-unexpected-listing-envelope");
  try {
    store.start({ id, key, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    assert.doesNotMatch(JSON.stringify(response), /PIIRATUD_LOENDI_MARKER/u);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
  } finally {
    await store.close();
  }
});

test("a stored results event is replaced by links only once its source window closes", async () => {
  const clock = { now: EXPIRY_T0 };
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => expiringListing("2026-11-11T12:30:00Z"),
  });
  const { id, key } = jobId("job-window-listing");
  try {
    const start = store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    assert.equal(start.status, 201, `creation failed with ${start.status}`);

    const fresh = await settleJob(store, id, key);
    const freshResults = fresh.events.find((entry) => entry.event.type === "results");
    assert.ok(freshResults, "the listing event must be stored");
    assert.equal(freshResults.event.searchResults.items[0].summary, EXPIRY_TEXT, "the excerpt was permitted at emit time");

    clock.now = Date.parse("2026-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const replayResults = replay.events.find((entry) => entry.event.type === "results");
    assert.equal(replayResults.seq, freshResults.seq, "the replacement must keep the stored sequence number");
    assert.equal(replay.state, fresh.state, "a substitution must not change the job state");

    assert.equal(
      JSON.stringify(replay).includes(EXPIRY_TEXT),
      false,
      "no copied text may survive anywhere in a replayed payload",
    );
    const item = replayResults.event.searchResults.items[0];
    assert.equal(item.summary, "", "an expired excerpt must not be served on a replay");
    assert.equal(item.url, EXPIRY_PAGE_URL, "the source link must survive the replacement");
    assert.equal(item.title, "Metsastatistika");

    const replayJson = JSON.stringify(replay);
    assert.doesNotMatch(replayJson, /expiresAt|fallback|unavailable|_sourcePolicy|source_policy|_contentHash/u,
      "neither the bound nor a policy witness may reach the reader");
    assert.doesNotMatch(replayJson, /metsateadis/u, "the query text must not travel in a replay");
  } finally {
    await store.close();
  }
});

test("an answer that cited a source first seen during synthesis is replaced by links only", async () => {
  const clock = { now: EXPIRY_T0 };
  const synthesisUrl = "https://www.keskkonnaportaal.ee/et/teemad/mets/raievolume";
  const synthesisBound = Date.parse("2026-11-11T12:30:00.000Z");
  const { store, run } = storeHarness({
    now: () => clock.now,
    // The listing itself carries no windowed source: the expiring source is
    // introduced by the answer stage, so the bound cannot come from the results.
    listing: async () => ({ ...LISTING }),
    answerSearch: async () => ({
      answer: "Raievolume oli 12 miljonit tihumeetrit.",
      chart: { series: [{ label: "2025", value: 12_000_000 }] },
      sources: [{
        id: "synthesis-source-1",
        url: synthesisUrl,
        title: "Raievolume",
        organization: "Keskkonnaagentuur",
        summary: "Raievolume oli 12 miljonit tihumeetrit.",
      }],
      [ANSWER_SOURCE_EXPIRY]: synthesisBound,
    }),
  });
  const { id, key } = jobId("job-window-answer");
  try {
    const start = store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    assert.equal(start.status, 201, `creation failed with ${start.status}`);

    // The private channel itself: an enumerable symbol survives the flow's
    // spread, and serialization cannot carry it.
    const spread = { ...{ answer: "x", [ANSWER_SOURCE_EXPIRY]: synthesisBound }, searchResults: { items: [] } };
    assert.equal(spread[ANSWER_SOURCE_EXPIRY], synthesisBound, "the internal bound must survive a spread");
    assert.equal(
      JSON.stringify(spread).includes(String(synthesisBound)),
      false,
      "the internal bound must never be serializable",
    );
    assert.equal(
      Object.keys(spread).sort().join(","),
      "answer,searchResults",
      "the internal bound must not become a public string key",
    );

    const fresh = await settleJob(store, id, key);
    const freshAnswer = fresh.events.find((entry) => entry.event.type === "answer");
    assert.ok(freshAnswer, "the answer event must be stored");
    assert.equal(freshAnswer.event.result.answer, "Raievolume oli 12 miljonit tihumeetrit.");
    assert.deepEqual(
      Object.keys(freshAnswer.event.result).sort(),
      ["answer", "chart", "searchResults", "sources"],
      "the stored answer must expose exactly its public keys, with no internal expiry field",
    );
    assert.equal(
      JSON.stringify(fresh).includes("expiry"),
      false,
      "no expiry field, symbol or string, may reach a public body",
    );

    clock.now = Date.parse("2026-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const replayAnswer = replay.events.find((entry) => entry.event.type === "answer");
    assert.equal(replayAnswer.seq, freshAnswer.seq, "the replacement must keep the stored sequence number");

    assert.equal(
      JSON.stringify(replay).includes("12 miljonit"),
      false,
      "no expired claim may survive anywhere in a replayed payload",
    );
    const replaced = replayAnswer.event.result;
    assert.equal(Boolean(replaced.chart), false, "a chart derived from an expired source must not be served");
    assert.deepEqual(replaced.answer?.parts ?? [], [], "the replacement shows no claim parts");
    const source = (replaced.sources ?? [])[0];
    assert.ok(source, "the source links must survive the replacement");
    assert.equal(source.url, synthesisUrl, "the cited source link must survive");
    assert.equal(source.summary ?? "", "", "no copied excerpt may survive the replacement");

    const results = replay.events.find((entry) => entry.event.type === "results");
    assert.deepEqual(
      results.event,
      fresh.events.find((entry) => entry.event.type === "results").event,
      "an event with no windowed source must be served unchanged",
    );
    assert.doesNotMatch(
      JSON.stringify(replay),
      /expiresAt|expiry|fallback|unavailable|_sourcePolicy|_contentHash/u,
      "neither the bound nor a witness may reach the reader",
    );
  } finally {
    await store.close();
  }
});

test("a draft whose supporting source window closes is replaced by links only", async () => {
  const clock = { now: EXPIRY_T0 };
  const draftUrl = "https://www.keskkonnaportaal.ee/et/teemad/mets/kasvamine";
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => expiringListing("2026-11-11T12:20:00Z"),
    answerSearch: async ({ onDraft }) => {
      // A draft is not a bare listing: it carries its own prose, a chart and a
      // cited source excerpt, all of which must go if a supporting window closes.
      if (typeof onDraft === "function") {
        onDraft({
          answer: "Juurdekasv oli 4,8 miljonit tihumeetrit.",
          chart: { series: [{ label: "2025", value: 4_800_000 }] },
          sources: [{
            id: "draft-source-1",
            url: draftUrl,
            title: "Juurdekasv",
            organization: "Keskkonnaagentuur",
            summary: "Juurdekasv oli 4,8 miljonit tihumeetrit.",
          }],
        });
      }
      return { ...FINAL_ANSWER };
    },
  });
  const { id, key } = jobId("job-window-draft");
  try {
    store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    const freshDraft = fresh.events.find((entry) => entry.event.type === "draft");
    assert.ok(freshDraft, "the draft event must be stored");
    assert.equal(freshDraft.event.result.answer, "Juurdekasv oli 4,8 miljonit tihumeetrit.");

    clock.now = Date.parse("2026-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const replacedDraft = replay.events.find((entry) => entry.event.type === "draft");
    assert.equal(replacedDraft.seq, freshDraft.seq, "the draft replacement must keep its sequence number");
    assert.equal(
      JSON.stringify(replay).includes("4,8 miljonit"),
      false,
      "a draft's own prose must not outlive its source window, anywhere in the payload",
    );
    const replaced = replacedDraft.event.result;
    assert.equal(Boolean(replaced.chart), false, "a draft chart derived from an expired source must not be served");
    assert.deepEqual(replaced.answer?.parts ?? [], [], "the replacement shows no draft claim parts");
    const source = (replaced.sources ?? [])[0];
    assert.ok(source, "the draft's source links must survive");
    assert.equal(source.url, draftUrl, "the draft source link must survive");
    assert.equal(source.summary ?? "", "", "no draft source excerpt may survive");
    const embedded = replaced.searchResults?.items?.[0];
    assert.ok(embedded, "the draft must keep its embedded listing links");
    assert.equal(!embedded.summary, true, "the embedded listing excerpt must be withheld too, in any spelling");
    assert.equal(embedded.url, EXPIRY_PAGE_URL);
    assert.doesNotMatch(
      JSON.stringify(replay),
      /expiresAt|expiry|fallback|unavailable|_sourcePolicy|_contentHash/u,
      "no expiry metadata or witness may reach the reader",
    );
  } finally {
    await store.close();
  }
});

test("a deadline-skipped answer carrying sourced copy is replaced by links only", async () => {
  const clock = { now: EXPIRY_T0 };
  const deadlineSourceUrl = "https://www.keskkonnaportaal.ee/et/teemad/mets/uuendatud";
  const { store, run } = storeHarness({
    now: () => clock.now,
    listing: async () => expiringListing("2026-11-11T12:10:00Z"),
    // The listing window is already spent, so the flow publishes the listing and
    // the deterministic card instead of starting an answer.
    listingWindow: () => 0,
    fallbackAnswer: () => ({
      answer: "Vastust ei jõutud koostada, allikad on loetletud.",
      sources: [{
        id: "deadline-source-1",
        url: deadlineSourceUrl,
        title: "Metsastatistika uuendus",
        organization: "Keskkonnaagentuur",
        summary: EXPIRY_TEXT,
      }],
    }),
  });
  const { id, key } = jobId("job-window-deadline");
  try {
    store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.deepEqual(
      fresh.events.map((entry) => entry.event.type),
      ["results", "answer"],
      "a spent listing window publishes the listing and the deterministic card",
    );

    clock.now = Date.parse("2026-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    const replacedAnswer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(
      JSON.stringify(replay).includes("Vastust ei jõutud"),
      false,
      "the deadline card's prose must not outlive the source window, anywhere in the payload",
    );
    const source = (replacedAnswer.sources ?? [])[0];
    assert.equal(source?.url, deadlineSourceUrl, "the deadline card's source link must survive");
    assert.equal(source?.summary ?? "", "", "the deadline card's excerpt must be withheld");
    assert.doesNotMatch(
      JSON.stringify(replay),
      /expiresAt|expiry|fallback|unavailable|_sourcePolicy|_contentHash/u,
      "no expiry metadata or witness may reach the reader",
    );
  } finally {
    await store.close();
  }
});

test("a blocked request stores no copied text and needs no expiry bound", async () => {
  const clock = { now: EXPIRY_T0 };
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { blockedAssessment: { kind: "out-of-scope", reason: "personal-data-lookup" } },
    blockedPayload: () => ({
      searchResults: { total: 0, page: 1, pageSize: 12, pageCount: 0, hasMore: false, items: [] },
      answer: "See küsimus on väljaspool portaali ulatust.",
    }),
  });
  const { id, key } = jobId("job-blocked-replay");
  try {
    store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.deepEqual(fresh.events.map((entry) => entry.event.type), ["results", "answer"]);
    assert.equal(
      JSON.stringify(fresh).includes("\"summary\""),
      false,
      "a blocked answer copies nothing, so no expiry can be needed",
    );

    clock.now = Date.parse("2027-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.deepEqual(replay.events, fresh.events, "an event with no copied text must never be substituted");
    assert.doesNotMatch(
      JSON.stringify(replay),
      /expiresAt|expiry|fallback|unavailable|_sourcePolicy|_contentHash/u,
      "no expiry metadata may reach the reader",
    );
  } finally {
    await store.close();
  }
});

test("blocked private questions are absent from stored and replayed events", async () => {
  const question = "Kes esitas Liira Tolveni metsateatise?";
  const clock = { now: EXPIRY_T0 };
  const { store, run, emitted } = storeHarness({
    now: () => clock.now,
    scope: { question, blockedAssessment: { kind: "out-of-scope", reason: "personal-data-lookup" } },
    blockedPayload: () => ({
      query: question,
      answer: { title: "Eraisiku andmeid otsing ei kuva", intro: "Päringut ei saa täita." },
      searchResults: { total: 0, items: [] },
    }),
  });
  const { id, key } = jobId("job-private-block");
  try {
    store.start({ id, key, kind: "search", payload: { q: question }, clientKey: "client-1", run });
    const body = await settleJob(store, id, key);
    assert.equal(emitted.length, 0);
    assert.doesNotMatch(JSON.stringify(body.events), /Liira|Tolveni/u);
    assert.equal(body.events.at(-1).event.result.answer.title, "Eraisiku andmeid otsing ei kuva");
  } finally {
    await store.close();
  }
});

test("rewritten first person filings do not retain the original in draft or final events", async () => {
  const question = "Ostsin äsja metsakinnistu ja tahan talvel osa metsast maha võtta. Kuhu ja kuidas ma sellest riigile teatan?";
  const clock = { now: EXPIRY_T0 };
  const answer = {
    query: question,
    answer: { title: question, intro: "Metsateatis esitatakse metsaregistris." },
    sources: [{ id: "official", title: "Metsaregister", url: "https://register.metsad.ee/" }],
  };
  answer[ANSWER_SOURCE_EXPIRY] = clock.now + 1_000;
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question },
    answerSearch: async ({ onDraft }) => {
      onDraft(answer);
      return answer;
    },
  });
  const { id, key } = jobId("job-private-filing");
  try {
    store.start({ id, key, kind: "search", payload: { q: question }, clientKey: "client-1", run });
    const body = await settleJob(store, id, key);
    const cards = body.events.filter(({ event }) => event.type === "draft" || event.type === "answer");
    assert.equal(cards.length, 2);
    for (const { event } of cards) {
      assert.doesNotMatch(JSON.stringify(event), /Ostsin|metsakinnistu/iu);
      assert.equal(event.result.answer.intro, "Metsateatis esitatakse metsaregistris.");
      assert.equal(event.result.sources[0].title, "Metsaregister");
      assert.equal(answerHeading(event.result, question), question);
    }
    clock.now += 1_001;
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.doesNotMatch(JSON.stringify(replay.events), /Ostsin|metsakinnistu/iu);
    assert.doesNotMatch(JSON.stringify(replay.events), /Metsateatis esitatakse metsaregistris/u);
  } finally {
    await store.close();
  }
});

test("ordinary public questions keep their query and answer title in replay", async () => {
  const question = "Kui palju on Eestis metsamaad?";
  const { store, run } = storeHarness({
    now: () => EXPIRY_T0,
    scope: { question },
    answerSearch: async () => ({
      query: question,
      answer: { title: "Eesti metsamaa", intro: "Avalik vastus." },
      sources: [],
    }),
  });
  const { id, key } = jobId("job-public-query");
  try {
    store.start({ id, key, kind: "search", payload: { q: question }, clientKey: "client-1", run });
    const body = await settleJob(store, id, key);
    const card = body.events.find(({ event }) => event.type === "answer").event.result;
    assert.equal(card.query, question);
    assert.equal(card.answer.title, "Eesti metsamaa");
  } finally {
    await store.close();
  }
});

test("a listing whose events cannot fit beside their replacement keeps every link", async () => {
  // The store charges an event and its replacement to the same per-job budget.
  // When the pair does not fit the remaining budget it stores the links-only
  // replacement, so an expired excerpt is never replayed and every link stays.
  // A lowered per-job budget makes the case reachable without megabyte fixtures.
  const clock = { now: EXPIRY_T0 };
  // 4012 B original, 2012 B replacement, so a 5200 B job budget leaves a wide
  // margin on both sides of the decision while the pair cannot fit.
  const budget = 5_200;
  const bulkyListing = () => {
    const base = expiringListing("2026-11-11T12:30:00Z");
    const items = Array.from({ length: 5 }, (_, index) => {
      const url = `https://www.keskkonnaportaal.ee/et/teemad/mets/${index}`;
      return {
        ...base.items[0],
        id: `corpus-bulk-${index}`,
        url,
        title: `Metsastatistika ${index} ${"t".repeat(120)}`,
        summary: "s".repeat(400),
        metadata: { source_policy: expiringPolicyFor(url, "2026-11-11T12:30:00Z") },
      };
    });
    return { ...base, total: items.length, items };
  };
  const publishedBulky = publicSearchListing(bulkyListing(), { now: clock.now });
  const originalBytes = Buffer.byteLength(JSON.stringify({ searchResults: publishedBulky }), "utf8");
  const linksOnlyBytes = Buffer.byteLength(JSON.stringify({
    searchResults: {
      ...publishedBulky,
      items: publishedBulky.items.map((item) => ({ ...item, summary: "" })),
    },
  }), "utf8");
  assert.ok(originalBytes < budget, `each payload alone must be accepted, the listing is ${originalBytes} bytes`);
  assert.ok(linksOnlyBytes < budget, `the replacement alone must be accepted, it is ${linksOnlyBytes} bytes`);
  assert.ok(
    originalBytes + linksOnlyBytes > budget,
    `the pair must really not fit, got ${originalBytes + linksOnlyBytes} bytes for a ${budget} byte budget`,
  );

  const { store, run } = storeHarness({ now: () => clock.now, listing: async () => bulkyListing(), jobBytes: budget });
  const { id, key } = jobId("job-budget-pair");
  try {
    store.start({ ...{ id, key }, kind: "search", payload: { q: "mets" }, clientKey: "client-1", run });
    const fresh = await settleJob(store, id, key);
    assert.equal(fresh.state, "complete", "a budget pair must not fail the job for the reader");

    const results = fresh.events.find((entry) => entry.event.type === "results");
    assert.ok(results, "the listing must always be stored");
    assert.equal(results.event.searchResults.items.length, 5, "every link must be published");
    assert.equal(
      results.event.searchResults.items.every((item) => !item.summary),
      true,
      "an unaffordable pair must publish no copied text at all",
    );
    assert.equal(
      results.event.searchResults.items.every((item) => item.url && item.title && item.organization),
      true,
      "link metadata must survive the substitution",
    );

    clock.now = Date.parse("2026-11-11T13:00:00.000Z");
    const replay = store.poll({ id, key, after: 0 }).body;
    assert.equal(replay.events.find((entry) => entry.event.type === "results").event.searchResults.items.length, 5);
    assert.deepEqual(replay.events, fresh.events, "a links-only event has nothing to expire, so a replay is byte-identical");
    assert.doesNotMatch(
      JSON.stringify(replay),
      /expiresAt|expiry|fallback|unavailable|_sourcePolicy|_contentHash/u,
      "no expiry metadata or witness may reach the reader",
    );
  } finally {
    await store.close();
  }
});

test("uncited no-answer sources use their own snippet permission, not expired citation freshness", async () => {
  const clock = { now: Date.now() };
  const stale = storedJobSource({
    now: clock.now - 8 * 24 * 60 * 60 * 1_000,
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/noorte-puude-hooldus",
    summary: "Metsa hoolduse kohta on avaldatud üldine ametlik selgitus.",
  });
  const current = storedJobSource({
    now: clock.now,
    id: "18468",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/uuenemise-tingimused",
    summary: "Metsa uuenemise kohta on avaldatud teine ametlik selgitus.",
  });
  const forbidden = storedJobSource({
    now: clock.now,
    id: "18469",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/piiratud-juhis",
    summary: "PIIRATUD_LOODUS_ALLIKAS",
    headerInstances: ["nosnippet"],
  });
  assert.equal(sourceCanSupportPublicCitation(stale, { now: clock.now }).eligible, false);
  assert.equal(projectSearchListingCopy(stale, clock.now).permitted, true);
  assert.equal(projectSearchListingCopy(forbidden, clock.now).permitted, false);
  const query = "Kelle poole pöörduda metsakasvatuse nõu küsimiseks?";
  const message = NO_ANSWER_INTRO;
  const card = publicResponse({
    query,
    answer: { eyebrow: "Vastust ei leitud", title: query, intro: message, introCitations: [], parts: [], note: "" },
    sources: [stale, current, forbidden].map((source, index) => ({ ...source, citation: index + 1 })),
  }, { now: clock.now, copyNow: clock.now });
  assert.equal(card.answer.eyebrow, "Vastust ei leitud");
  assert.equal(card.sources.filter((source) => source.summary).length, 2);
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: query, retrievalQuery: query },
    listing: async () => ({ total: 3, items: [stale, current, forbidden] }),
    answerSearch: async () => card,
  });
  const { id, key } = jobId("job-uncited-no-answer-pages");
  try {
    store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Vastust ei leitud");
    assert.equal(answer.answer.intro, message);
    assert.deepEqual(answer.answer.introCitations, []);
    assert.equal(answer.sources.filter((source) => source.summary).length, 2);
    assert.ok(answer.searchResults.items[0].summary, "the publisher still permits the old page snippet");
    assert.ok(answer.searchResults.items[1].summary, "a current independent snippet stays visible");
    assert.equal(answer.searchResults.items[2].summary, "", "a nosnippet source stays restricted");
    assert.doesNotMatch(JSON.stringify(response), /PIIRATUD_LOODUS_ALLIKAS/u);
  } finally {
    await store.close();
  }
});

test("uncited no-answer expiry stays truthful while an expired cited claim is withdrawn", async () => {
  for (const cited of [false, true]) {
    const clock = { now: Date.now() };
    const expiresAt = Math.ceil(clock.now / 1_000) * 1_000 + 10_000;
    const source = storedJobSource({ now: clock.now, headerInstances: [`unavailable_after: ${new Date(expiresAt).toISOString()}`] });
    const query = "Kust leian ametliku metsanduse juhise?";
    const message = NO_ANSWER_INTRO;
    const card = cited ? maturityAnswer(source, clock.now) : publicResponse({
      query,
      answer: { eyebrow: "Vastust ei leitud", title: query, intro: message, introCitations: [], parts: [], note: "" },
      sources: [{ ...source, citation: 1 }],
    }, { now: clock.now, copyNow: clock.now });
    const { store, run } = storeHarness({
      now: () => clock.now,
      scope: { question: query, retrievalQuery: query },
      listing: async () => ({ total: 1, items: [source] }),
      answerSearch: async () => card,
    });
    const { id, key } = jobId(`job-uncited-expiry-${cited ? "cited" : "no-answer"}`);
    try {
      store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
      const fresh = await settleJob(store, id, key);
      assert.equal(fresh.events.find((entry) => entry.event.type === "answer").event.result.answer.eyebrow,
        cited ? "Allikapõhine kokkuvõte" : "Vastust ei leitud");
      clock.now = expiresAt;
      const replay = store.poll({ id, key, after: 0 }).body;
      const answer = replay.events.find((entry) => entry.event.type === "answer").event.result;
      assert.equal(answer.answer.eyebrow, cited ? "Allikas ei ole enam avaldatav" : "Vastust ei leitud");
      assert.deepEqual(answer.answer.introCitations, []);
      assert.equal(answer.sources[0].summary, undefined);
      assert.equal(answer.searchResults.items[0].summary, "");
      assert.doesNotMatch(JSON.stringify(replay), /_sourcePolicy|source_policy|_contentHash/u);
    } finally {
      await store.close();
    }
  }
});

test("expired custom no answer does not retain its extra prose", async () => {
  const clock = { now: Date.now() };
  const expiresAt = Math.ceil(clock.now / 1_000) * 1_000 + 10_000;
  const source = storedJobSource({ now: clock.now, headerInstances: [`unavailable_after: ${new Date(expiresAt).toISOString()}`] });
  const query = "Kust leian ametliku metsanduse juhise?";
  const intro = `${NO_ANSWER_INTRO} Eraldi kinnitamata väide.`;
  const card = publicResponse({
    query,
    answer: { eyebrow: "Vastust ei leitud", title: query, intro, introCitations: [], parts: [], note: "" },
    sources: [{ ...source, citation: 1 }],
  }, { now: clock.now, copyNow: clock.now });
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: query, retrievalQuery: query },
    listing: async () => ({ total: 1, items: [source] }),
    answerSearch: async () => card,
  });
  const { id, key } = jobId("job-expired-custom-no-answer");
  try {
    store.start({ id, key, kind: "search", payload: { q: query }, clientKey: "client-1", run });
    await settleJob(store, id, key);
    clock.now = expiresAt;
    const replay = store.poll({ id, key, after: 0 }).body;
    const answer = replay.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.eyebrow, "Allikas ei ole enam avaldatav");
    assert.deepEqual(answer.answer.introCitations, []);
    assert.doesNotMatch(JSON.stringify(replay), /Eraldi kinnitamata väide|_sourcePolicy|_contentHash/u);
  } finally {
    await store.close();
  }
});

test("uncited no-answer fixes retain an independently cited answer and refuse missing rights", async () => {
  const clock = { now: Date.now() };
  const current = storedJobSource({ now: clock.now });
  const stale = storedJobSource({
    now: clock.now - 8 * 24 * 60 * 60 * 1_000,
    id: "18468",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/noorte-puude-hooldus",
    summary: "Metsa hoolduse kohta on avaldatud üldine ametlik selgitus.",
  });
  const forbidden = storedJobSource({
    now: clock.now,
    id: "18469",
    url: "https://www.keskkonnaportaal.ee/et/teemad/mets/piiratud-juhis",
    summary: "PIIRATUD_LOODUS_ALLIKAS",
    headerInstances: ["nosnippet"],
  });
  const denied = maturityAnswer(forbidden, clock.now);
  assert.deepEqual(denied.answer.introCitations, []);
  assert.doesNotMatch(JSON.stringify(denied), /PIIRATUD_LOODUS_ALLIKAS|küpsusvanuseni/u);
  const { store, run } = storeHarness({
    now: () => clock.now,
    scope: { question: MATURITY_QUERY, retrievalQuery: MATURITY_QUERY },
    listing: async () => ({ total: 3, items: [current, stale, forbidden] }),
    answerSearch: async () => maturityAnswer(current, clock.now),
  });
  const { id, key } = jobId("job-uncited-valid-alternative");
  try {
    store.start({ id, key, kind: "search", payload: { q: MATURITY_QUERY }, clientKey: "client-1", run });
    const response = await settleJob(store, id, key);
    const answer = response.events.find((entry) => entry.event.type === "answer").event.result;
    assert.equal(answer.answer.intro, MATURITY_TEXT);
    assert.deepEqual(answer.answer.introCitations, [1]);
    assert.equal(answer.sources[0].url, current.url);
    assert.ok(answer.searchResults.items[1].summary, "an independently permitted stale-page snippet remains visible");
    assert.equal(answer.searchResults.items[2].summary, "", "a source with no snippet rights remains links-only");
    assert.doesNotMatch(JSON.stringify(response), /PIIRATUD_LOODUS_ALLIKAS|_sourcePolicy|source_policy/u);
  } finally {
    await store.close();
  }
});
