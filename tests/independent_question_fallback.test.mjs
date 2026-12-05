import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { splitTextPassages } from "../server/search_evidence.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { independentQuestionEvidence } from "../server/independent_question_evidence.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const catalogue = officialServiceCatalogueDocuments();
const growth = catalogue.find((source) => source.id === "forest-condition-review");
const renewal = reviewedEuForestGuideDocuments().find((source) => source.id === "eu-forest-guide-page-30");
const unrelated = catalogue.find((source) => source.id === "official-geoserver");
const renewalSentence = splitTextPassages(renewal.content).find((text) => /Paljudes Euroopa metsades on sõraliste/u.test(text));
const growthSentence = splitTextPassages(growth.content).find((text) => /^Metsa juurdekasv on viimastel/u.test(text));
const question = "Mis takistab metsauuendust ja miks on metsa juurdekasv vähenenud?";

async function run(query, sources, reason = "disabled") {
  let calls = 0;
  const listing = {
    total: sources.length,
    totalRelation: "eq",
    page: 1,
    pageSize: 12,
    items: sources,
    evidenceCandidates: sources,
    appliedFilters: { source: "all", category: "", year: null, sort: "relevance" },
  };
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing,
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => {
      calls += 1;
      return { answer: null, acceptedClaims: [], attempt: { status: "degraded", reason } };
    },
  });
  return { response, calls };
}

function claims(response) {
  return [
    { text: response.answer.intro, citations: response.answer.introCitations },
    ...response.answer.parts,
  ];
}

function assertClaim(response, text, source) {
  const claim = claims(response).find((part) => part.text === text);
  assert.ok(claim, "a requested clause must retain its exact source sentence");
  assert.equal(claim.citations.length, 1);
  const cited = response.sources.find((item) => item.citation === claim.citations[0]);
  assert.equal(cited?.id, source.id);
  assert.ok(cited.evidenceExcerpt.includes(text));
}

test("two independent questions keep two separately cited official sentences when the provider is unavailable", async () => {
  const { response, calls } = await run(question, [growth, renewal]);
  assert.equal(calls, 1);
  assert.equal(response.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(claims(response).length, 2);
  assertClaim(response, renewalSentence, renewal);
  assertClaim(response, growthSentence, growth);
  assert.ok(!response.clarification);
  assert.notEqual(response.answer.eyebrow, "AI koondvastus");
});

test("missing or unrelated evidence leaves the other independent question explicitly unanswered", async () => {
  for (const sources of [[growth], [growth, unrelated]]) {
    const { response } = await run(question, sources);
    assert.equal(response.answer.eyebrow, "Osaline vastus");
    assert.equal(claims(response).length, 1);
    assertClaim(response, growthSentence, growth);
    assert.match(response.clarification, /küsimuse osale nr 1/u);
    assert.doesNotMatch(JSON.stringify(response.answer), /sõraliste/iu);
  }
});

test("reversing independent questions preserves their order after a rejected model response", async () => {
  const query = "Miks on metsa juurdekasv vähenenud ja mis takistab metsauuendust?";
  const { response, calls } = await run(query, [growth, renewal], "local-rejected");
  assert.equal(calls, 1);
  assert.equal(response.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(response.answer.intro, growthSentence);
  assertClaim(response, growthSentence, growth);
  assertClaim(response, renewalSentence, renewal);
  assert.notEqual(response.answer.eyebrow, "AI koondvastus");
});

test("an affirmative source does not answer a negated clause or the opposite growth direction", async () => {
  for (const query of [
    "Mis ei takista metsauuendust ja miks on metsa juurdekasv vähenenud?",
    "Mis takistab metsauuendust ja miks on metsa juurdekasv kasvanud?",
  ]) {
    const { response } = await run(query, [growth, renewal]);
    assert.equal(response.answer.eyebrow, "Osaline vastus");
    assert.equal(claims(response).length, 1);
    if (query.startsWith("Mis ei")) {
      assertClaim(response, growthSentence, growth);
      assert.match(response.clarification, /küsimuse osale nr 1/u);
    } else {
      assertClaim(response, renewalSentence, renewal);
      assert.match(response.clarification, /küsimuse osale nr 2/u);
    }
  }
});

test("a passage that only describes the question is not an independent answer", () => {
  const url = "https://www.keskkonnaportaal.ee/et/teemad/mets/fixture";
  const content = "Juhendis selgitatakse, mis takistab metsauuendust, ning käsitletakse teemat laiemalt.";
  const now = new Date().toISOString();
  const hash = createHash("sha256").update(content).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt: now,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: now },
    html: `<main><p>${content}</p></main>`,
    headerInstances: [],
  });
  const source = {
    id: "synthetic_navigation",
    citation: 1,
    title: "Testallikas",
    url,
    organization: "Keskkonnaagentuur",
    sourceTier: "official",
    retrieval: "approved-page-hydration",
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: hash,
    _evidenceStatusAt: now,
    freshness: { class: "cached-official-page", basis: "retrieved-at", maxAgeMs: 86400000, requiresSourceTimestamp: true },
    content,
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
  const draft = { query: question, sources: [source], answer: { title: question, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources: draft.sources, query: question });
  assert.equal(pack.complete, true);
  assert.deepEqual(independentQuestionEvidence(question, draft, pack)?.claims, []);
});
