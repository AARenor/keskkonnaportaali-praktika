import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { rankPublicSearchCandidates, rankSearchCandidates, scoreSearchCandidate } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { sourceCanSupportPublicCitation } from "../server/source-registry.mjs";
import { measurementPeriodMatches } from "../server/measurement_period.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";

const query = "Kui palju oli 2022. aastal lageraiet ja kas arvu sees olid ka sanitaarsetel põhjustel tehtud lageraied?";
const catalogue = officialServiceCatalogueDocuments();
const clearcut = catalogue.find((source) => source.id === "forest-smi-2024-summary");
assert.ok(clearcut);

// Synthetic high-scoring navigation cards reconstruct the public failure's
// irrelevant year matches without pretending to have fetched their bodies.
function yearCards(topic) {
  return Array.from({ length: 14 }, (_, index) => ({
    id: `test-year-card-${index}`,
    title: `${topic}: aasta 2022 tegus ja tulemuslik ${index}`,
    url: `https://keskkonnaagentuur.ee/uudised/test-year-card-${index}`,
    topics: [topic], sourceTier: "official", evidencePolicy: "route-only",
    _answerEvidenceEligible: false, _relevance: 8,
  }));
}

function datedExample({ id, title, content, topic, url = `https://keskkonnaagentuur.ee/uudised/${id}` }) {
  return {
    id, title, url, content, summary: "", topics: [topic], sourceTier: "official",
    retrieval: "official-service-directory", evidencePolicy: "versioned", _answerEvidenceEligible: true,
    _evidenceVersion: `fixture-${id}`, _evidenceStatusAt: new Date().toISOString(),
  };
}

function scored(queryText, source, options = {}) {
  return scoreSearchCandidate(queryText, source, 0, Date.now(), undefined, options);
}

test("dated subject and measurement survive same-source dedup and reach the normal answer", async () => {
  const duplicate = { ...clearcut, id: "test-corpus-smi", retrieval: "reviewed-catalogue-source", _relevance: 8 };
  const routeAlias = {
    id: "test-route-smi", url: clearcut.url, title: clearcut.title, topics: ["raie"], sourceTier: "official",
    retrieval: "approved-page-hydration", evidencePolicy: "route-only", _answerEvidenceEligible: false, _relevance: 8,
  };
  const candidates = [...yearCards("raie"), routeAlias, duplicate, clearcut];
  const ranked = rankPublicSearchCandidates(query, candidates, { intentDocuments: [clearcut] });
  for (const result of [ranked, rankPublicSearchCandidates(query, candidates.toReversed(), { intentDocuments: [clearcut] })]) {
    assert.equal(result[0].url, clearcut.url);
    assert.equal(result.filter((source) => source.url === clearcut.url).length, 1);
    assert.equal(scored(query, result[0]).datedMeasurement, true);
    assert.equal(sourceCanSupportPublicCitation(result[0]).eligible, true);
  }

  const listing = { items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36), pageSize: 12, total: ranked.length };
  const draft = await createPortalDraft(query, { searchResults: listing });
  const evidence = draft.evidence.sourceEvidencePack.entries.find((entry) => entry.url === clearcut.url);
  assert.ok(evidence, "the admitted source reaches the normal evidence pack");
  assert.match(evidence.content, /32[,.]6\s+tuhat\s+hektarit/iu);
  assert.match(evidence.content, /sanitaar/iu);
  const result = await searchEnvironmentLive(query, {
    useCache: false, searchResults: listing,
    generateAnswer: async () => { throw new Error("external model disabled in fixture"); },
  });
  assert.match(result.answer.intro, /32[,.]6\s+tuhat\s+hektarit/iu);
  assert.match(result.answer.intro, /sanitaar/iu);
  assert.ok(result.sources.some((source) => source.url === clearcut.url));
});

test("a second topic requires the subject, year and amount together", () => {
  const q = "Kui palju oli 2022. aastal kasvuhoonegaaside heitkogus?";
  const actual = datedExample({ id: "test-measured-emissions", title: "Heitkoguste ülevaade",
    content: "2022. aastal oli kasvuhoonegaaside heitkogus 12,4 miljonit tonni.", topic: "kasvuhoonegaas" });
  const wrongSubject = datedExample({ id: "test-wrong-subject", title: "Teine ülevaade",
    content: "2022. aastal oli metsa pindala 12,4 miljonit hektarit.", topic: "kasvuhoonegaas" });
  const wrongYear = datedExample({ id: "test-wrong-year", title: "Teine ülevaade",
    content: "2022. aastal avaldati ülevaade. 2021. aastal oli kasvuhoonegaaside heitkogus 12,4 miljonit tonni.", topic: "kasvuhoonegaas" });
  const ranked = rankPublicSearchCandidates(q, [...yearCards("kasvuhoonegaas"), actual]);
  assert.equal(scored(q, actual).datedMeasurement, true);
  assert.equal(ranked[0].id, actual.id);
  assert.equal(scored(q, wrongSubject).datedMeasurement, false);
  assert.equal(scored(q, wrongYear).datedMeasurement, false);
});

test("date-only, navigation, newest sorting and unpermitted copies get no measurement priority", () => {
  assert.equal(scored("2022 metsaraie", clearcut).datedMeasurement, false);
  assert.equal(scored("Kust leian 2022. aasta lageraie pindala kaardi?", clearcut).datedMeasurement, false);
  const newest = rankSearchCandidates(query, [clearcut], { sort: "newest" });
  assert.ok(newest.some((item) => item.url === clearcut.url));
  assert.ok(newest.every((item) => item._ranking.datedMeasurement === false));
  const unpermitted = { ...clearcut, retrieval: "approved-page-hydration", _sourcePolicy: undefined };
  assert.equal(scored(query, unpermitted).datedMeasurement, false);
});

test("report dates and relative years are not observation periods", () => {
  const cases = [
    ["2022. aastal oli kasvuhoonegaaside heitkogus 12,4 miljonit tonni.", "2022", true],
    ["2022. aasta aruandes märgiti, et 2021. aastal oli heitkogus 12,4 miljonit tonni.", "2022", false],
    ["2022. aasta aruandes märgiti, et 2021. aastal oli heitkogus 12,4 miljonit tonni.", "2021", true],
    ["2023. aasta aruandes märgiti, et 2022. aastal oli heitkogus 12,4 miljonit tonni.", "2022", true],
    ["2024. aasta aruandes korrati eelmise aasta arve: 120 metsakahjustust.", "2024", false],
    ["2024. aasta aruandes avaldati 120 metsakahjustust.", "2024", false],
    ["2022. aastal oli heitkogus 12,4 tonni ja 2021. aastal 15,0 tonni.", "2022", false],
  ];
  for (const [sentence, year, expected] of cases) assert.equal(measurementPeriodMatches(sentence, year), expected, sentence);
});

function approvedExample(content) {
  const url = "https://keskkonnaamet.ee/metsandus/valimi-kokkuvote";
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url, finalUrl: url, observedAt, contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "test fixture permission" },
    html: `<main><p>${content}</p></main>`,
  });
  return {
    id: "approved-emissions", url, title: "Kasvuhoonegaaside heitkoguste ülevaade", content, summary: "",
    topics: ["kasvuhoonegaas"], organization: "Keskkonnaamet", sourceTier: "official",
    retrieval: "official-service-directory", evidencePolicy: "versioned", _answerEvidenceEligible: true,
    _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function terminalJob(question, document) {
  const alias = {
    id: "unapproved-alias", url: document.url, title: "Kasvuhoonegaaside ülevaade 2022",
    content: "2022. aastal oli kasvuhoonegaaside heitkogus 99,9 miljonit tonni.",
    topics: ["kasvuhoonegaas"], sourceTier: "official", retrieval: "official-federated-search",
    evidencePolicy: "route-only", _answerEvidenceEligible: false, _relevance: 8, _forestryIntentKinds: ["unrelated-kind"],
  };
  const filters = { source: "all", category: "", year: null, sort: "relevance" };
  const ranked = rankPublicSearchCandidates(question, [alias, document], { filters });
  assert.equal(ranked.length, 1, "same URL remains one result");
  const listing = { total: ranked.length, page: 1, pageSize: 12, pageCount: 1, hasMore: false,
    items: ranked, evidenceCandidates: ranked, appliedFilters: filters };
  const emitted = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "dated-fixture", acquireSlot: async () => () => undefined,
    listing: async () => listing, publishListing: publicSearchListing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options, useCache: false, recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
    }),
    fallbackAnswer: () => { throw new Error("unexpected job fallback"); },
    emptyListing: () => ({ total: 0, items: [] }), flow: streamListingThenAnswer,
    listingDeadline: (start) => start + 5_000, listingWindow: () => 5_000,
    answerDeadline: (now) => now + 8_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => emitted.push({ type, payload }) });
  return emitted.find((event) => event.type === "answer")?.payload.result;
}

test("reader does not publish an older observation as the report year", async () => {
  const previous = process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
  const originalFetch = globalThis.fetch;
  process.env.ALL_ENVIRONMENT_SEARCH_ENABLED = "true";
  globalThis.fetch = async () => { throw new Error("network disabled"); };
  try {
    const question = "Kui palju oli 2022. aastal kasvuhoonegaaside heitkogus?";
    const wrong = approvedExample("2022. aasta aruandes märgiti, et 2021. aastal oli kasvuhoonegaaside heitkogus 12,4 miljonit tonni.");
    const wrongResult = await terminalJob(question, wrong);
    assert.ok(wrongResult?.answer);
    assert.doesNotMatch([wrongResult.answer.intro, ...(wrongResult.answer.parts || []).map((part) => part.text)].join(" "), /12[,.]4|99[,.]9/u);
    assert.equal(scored(question, wrong).datedMeasurement, false);

    const right = approvedExample("2023. aasta aruandes märgiti, et 2022. aastal oli kasvuhoonegaaside heitkogus 12,4 miljonit tonni.");
    assert.equal(scored(question, right).datedMeasurement, true);
    const rightResult = await terminalJob(question, right);
    assert.match([rightResult.answer.intro, ...(rightResult.answer.parts || []).map((part) => part.text)].join(" "), /12[,.]4/u);
    assert.doesNotMatch(rightResult.answer.intro, /99[,.]9/u);
    assert.ok(rightResult.sources.some((source) => source.url === right.url));
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
    else process.env.ALL_ENVIRONMENT_SEARCH_ENABLED = previous;
  }
});
