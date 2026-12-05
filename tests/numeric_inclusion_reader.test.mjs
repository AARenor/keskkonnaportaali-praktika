import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const query = "Kui palju oli 2022. aastal lageraiet ja kas arvu sees olid ka sanitaarsetel põhjustel tehtud lageraied?";
const original = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-smi-2024-summary");
const expected = "2022. aasta lageraie pindala oli 32,6 tuhat hektarit; see sisaldas ka sanitaarsetel põhjustel, näiteks kuuse-kooreüraski tõrjeks tehtud lageraieid.";

function observedArticle(content, directive = "max-snippet:700", name = "first") {
  const url = `https://keskkonnaportaal.ee/et/kontrollitud-arv/${name}`;
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const hash = createHash("sha256").update(content).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: url, finalUrl: url, observedAt, contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="${directive}">`, headerInstances: [],
  });
  return {
    ...original, id: `numeric-inclusion-${name}`, url, content, summary: "", answer: "", evidenceExcerpt: "",
    sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    _forestryIntentKinds: undefined, freshness: { maxAgeMs: 86_400_000 },
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function run(sources) {
  const listing = {
    total: sources.length, totalRelation: "eq", page: 1, pageSize: 12,
    items: sources.slice(0, 12), evidenceCandidates: sources.slice(0, 36), appliedFilters: filters,
  };
  let calls = 0;
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 10_000, searchResults: listing, useCache: false, retainRequest: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => {
      calls += 1;
      return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
    },
  });
  return { response, calls };
}

test("a complete current numeric sentence keeps its connected class and exact citation", async () => {
  const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments(), { filters });
  assert.equal(ranked[0].id, original.id);
  const { response, calls } = await run(ranked);
  assert.equal(calls, 0);
  assert.equal(response.answer.intro, expected);
  assert.ok(response.answer.introCitations.length);
  assert.equal(response.sources.find(({ citation }) => response.answer.introCitations.includes(citation))?.url, original.url);
});

test("the public search job retains the exact figure and source citation", async () => {
  const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments(), { filters });
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 3, hasMore: true, appliedFilters: filters,
    items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36),
  };
  const events = [];
  const job = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "numeric-offline", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => assert.fail("a checked exact figure does not need a model"),
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 8_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  const answer = events.at(-1)?.result;
  assert.equal(events.at(-1)?.type, "answer");
  assert.equal(answer.answer.intro, expected);
  assert.equal(answer.sources.find(({ citation }) => answer.answer.introCitations.includes(citation))?.url, original.url);
});

test("an unrelated second clause leaves only the requested figure as a labelled partial answer", async () => {
  const source = observedArticle("2022. aasta lageraie pindala oli 32,6 tuhat hektarit; varasem uuring käsitles sanitaarsetel põhjustel tehtud lageraieid.");
  const { response } = await run([source]);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.answer.intro, /2022\. aasta lageraie pindala oli 32,6 tuhat hektarit/u);
  assert.doesNotMatch(response.answer.intro, /sanitaarsetel/u);
  assert.match(`${response.answer.note} ${response.clarification || ""}`, /arvu|kuulumist|osa/iu);
  assert.equal(response.sources.find(({ citation }) => response.answer.introCitations.includes(citation))?.url, source.url);
});

test("a class qualified by a different year or number is not attached to the figure", async () => {
  for (const suffix of [
    "see sisaldas 2021. aasta sanitaarsetel põhjustel tehtud lageraieid.",
    "see sisaldas 12 sanitaarsetel põhjustel tehtud lageraieid.",
  ]) {
    const source = observedArticle(`2022. aasta lageraie pindala oli 32,6 tuhat hektarit; ${suffix}`);
    const { response } = await run([source]);
    assert.equal(response.answer.eyebrow, "Osaline vastus");
    assert.doesNotMatch(response.answer.intro, /sanitaarsetel/u);
  }
});

test("a class from a second source cannot be attached to a different source's figure", async () => {
  const figure = observedArticle("2022. aasta lageraie pindala oli 32,6 tuhat hektarit; varasem uuring käsitles sanitaarsetel põhjustel tehtud lageraieid.");
  const other = observedArticle("2021. aasta lageraie pindala oli 30,1 tuhat hektarit; see sisaldas sanitaarsetel põhjustel tehtud lageraieid.", "max-snippet:700", "other");
  const { response } = await run([figure, other]);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.doesNotMatch(response.answer.intro, /sanitaarsetel/u);
  assert.equal(response.sources.find(({ citation }) => response.answer.introCitations.includes(citation))?.url, figure.url);
});

test("contrast inside the classification cannot be turned into inclusion", async () => {
  const source = observedArticle("2022. aasta lageraie pindala oli 32,6 tuhat hektarit; see sisaldas lageraieid, kuid sanitaarsetel põhjustel tehtud lageraied puudusid.");
  const { response } = await run([source]);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.doesNotMatch(response.answer.intro, /sanitaarsetel/u);
});

test("another subject or another number in the figure clause does not establish the requested measure", async () => {
  for (const text of [
    "2022. aastal lageraie vähenes ja metsa pindala oli 32,6 tuhat hektarit; see sisaldas sanitaarsetel põhjustel tehtud lageraieid.",
    "2022. aasta lageraie pindala oli 32,6 tuhat hektarit ja raiemaht 12,1 miljonit tihumeetrit; see sisaldas sanitaarsetel põhjustel tehtud lageraieid.",
  ]) {
    const { response } = await run([observedArticle(text)]);
    assert.equal(response.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(response.answer.introCitations, []);
  }
});

test("a negative source inclusion remains a negative answer", async () => {
  const text = "2022. aasta lageraie pindala oli 32,6 tuhat hektarit; see ei sisaldanud sanitaarsetel põhjustel tehtud lageraieid.";
  const { response } = await run([observedArticle(text)]);
  assert.equal(response.answer.intro, text);
  assert.notEqual(response.answer.eyebrow, "Osaline vastus");
});

test("a figure for another year or subject and denied copies never become answers", async () => {
  for (const source of [
    observedArticle("2021. aasta lageraie pindala oli 32,6 tuhat hektarit; see sisaldas ka sanitaarsetel põhjustel tehtud lageraieid."),
    observedArticle("2022. aasta raie maht oli 32,6 tuhat hektarit; see sisaldas ka sanitaarsetel põhjustel tehtud lageraieid."),
    observedArticle(expected, "nosnippet"),
    observedArticle(expected, "max-snippet:30"),
  ]) {
    const { response } = await run([source]);
    assert.equal(response.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(response.answer.introCitations, []);
  }
});
