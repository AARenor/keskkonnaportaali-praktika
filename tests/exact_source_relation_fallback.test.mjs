import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { exactSourceRelationFallback } from "../server/exact_source_relation_fallback.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const FACTOR_QUERY = "Millised tegurid mõjutavad metsa majandamise majanduslikku elujõulisust?";
const EFFECT_QUERY = "Kuidas mõjutab sõraliste toitumisega seotud surve metsauuendust?";

function guide(page) {
  const source = reviewedEuForestGuideDocuments().find((item) => item.id === `eu-forest-guide-page-${page}`);
  assert.ok(source);
  return { ...source, citation: 1 };
}

function synthetic(content, citation = 1) {
  return {
    id: `relation_fixture_${citation}`,
    citation,
    url: `https://keskkonnaamet.ee/relation_fixture_${citation}`,
    title: "Keskkonnainfo",
    organization: "Keskkonnaamet",
    sourceTier: "official",
    content,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
  };
}

function fixture(query, sources) {
  const draft = {
    sources,
    answer: { eyebrow: "Vastust ei leitud", title: query, intro: "", introCitations: [], parts: [], note: "" },
    evidence: { kind: "ranked-search-results", answerable: true },
  };
  return { draft, pack: buildEvidencePack({ sources, query }) };
}

test("a source lists factors for the actual question subject, with its own wording and citation", () => {
  const source = guide(34);
  const { draft, pack } = fixture(FACTOR_QUERY, [source]);
  const result = exactSourceRelationFallback(FACTOR_QUERY, draft, pack);
  assert.ok(result);
  assert.ok(source.content.includes(result.answer.intro));
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.answer.eyebrow, "Allika viidatud väljavõte");
  assert.equal(result.answer.aiUnavailableExtract, true);
});

test("an explicitly stated effect keeps its direction and its source qualifier", () => {
  const source = guide(30);
  const { draft, pack } = fixture(EFFECT_QUERY, [source]);
  const result = exactSourceRelationFallback(EFFECT_QUERY, draft, pack);
  assert.ok(result);
  assert.ok(source.content.includes(result.answer.intro));
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("the factor relation applies to a different subject and a different natural question frame", () => {
  const sentence = "Veekvaliteeti mõjutavad erinevad tegurid, sealhulgas sademed ja maakasutus.";
  for (const query of ["Millised tegurid mõjutavad veekvaliteeti?", "Mis mõjutab veekvaliteeti?"]) {
    const { draft, pack } = fixture(query, [synthetic(sentence)]);
    assert.equal(exactSourceRelationFallback(query, draft, pack)?.answer.intro, sentence);
  }
});

test("a nearby unrelated factor clause does not answer the target question", () => {
  const query = "Millised tegurid mõjutavad veekvaliteeti?";
  const sentence = "Veekvaliteeti kirjeldatakse ja metsamajandamist mõjutavad erinevad tegurid, sealhulgas sademed ja maakasutus.";
  const { draft, pack } = fixture(query, [synthetic(sentence)]);
  assert.equal(exactSourceRelationFallback(query, draft, pack), null);
});

test("a reversed effect, missing object, extra site, negation, or wrong factor subject is not answered", () => {
  for (const query of [
    "Kuidas mõjutab metsauuendus sõraliste toitumisega seotud survet?",
    "Kuidas mõjutab sõraliste toitumisega seotud surve metsauuenduse maksumust?",
    "Kuidas mõjutab sõraliste toitumisega seotud surve metsauuendust Harjumaal?",
    "Kuidas ei mõjuta sõraliste toitumisega seotud surve metsauuendust?",
  ]) {
    const { draft, pack } = fixture(query, [guide(30)]);
    assert.equal(exactSourceRelationFallback(query, draft, pack), null);
  }
  const wrongSubject = "Millised tegurid mõjutavad metsa majandamise seaduslikkust?";
  const { draft, pack } = fixture(wrongSubject, [guide(34)]);
  assert.equal(exactSourceRelationFallback(wrongSubject, draft, pack), null);
});

test("a negative, ambiguous, or conflicting source relation is not turned into an answer", () => {
  const source = guide(30);
  const sentence = source.content.split(/(?<=[.!?])\s+/u).find((text) => /mis takistab/u.test(text));
  assert.ok(sentence);
  for (const content of [
    "Sõraliste toitumisega seotud surve ei ole suur, mis takistab metsauuendust.",
    "Sõraliste toitumisega seotud surve ja põud on suur, mis takistab metsauuendust.",
    "Sõraliste toitumisega seotud surve on suur, mis takistab puude kasvu ja põud soodustab metsauuendust.",
    "Sõraliste toitumisega seotud surve põua ajal, mis takistab metsauuendust.",
    `${sentence} Sõraliste toitumisega seotud surve ei takista metsauuendust.`,
  ]) {
    const { draft, pack } = fixture(EFFECT_QUERY, [synthetic(content)]);
    assert.equal(exactSourceRelationFallback(EFFECT_QUERY, draft, pack), null);
  }
});

test("detached evidence and source changes cannot authorize an extract", () => {
  const { draft, pack } = fixture(FACTOR_QUERY, [guide(34)]);
  assert.equal(exactSourceRelationFallback(FACTOR_QUERY, draft, { ...pack }), null);
  const changed = { ...draft, sources: [{ ...draft.sources[0], content: "Muutunud allikatekst." }] };
  assert.equal(exactSourceRelationFallback(FACTOR_QUERY, changed, pack), null);
});

test("two ranked official questions keep exact cited sentences after a disabled model", async () => {
  const seen = new Set();
  const documents = [...officialServiceCatalogueDocuments(), ...reviewedEuForestGuideDocuments()].filter((item) => {
    const key = `${item.id}\0${item.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const [query, page] of [[FACTOR_QUERY, 34], [EFFECT_QUERY, 30]]) {
    const ranked = rankPublicSearchCandidates(query, documents, { intentDocuments: documents }).slice(0, 3);
    const source = guide(page);
    assert.ok(ranked.some((item) => item.id === source.id));
    let calls = 0;
    const result = await searchEnvironmentLive(query, {
      searchResults: { items: ranked, total: ranked.length },
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => {
        calls += 1;
        return { answer: null, acceptedClaims: [], attempt: { provider: "fixture", status: "disabled", reason: "disabled" } };
      },
    });
    assert.equal(calls, 1);
    assert.equal(result.answer.eyebrow, "Allikapõhine kokkuvõte");
    assert.ok(source.content.includes(result.answer.intro));
    assert.equal(result.answer.introCitations.length, 1);
    assert.ok(result.sources.some((item) => item.citation === result.answer.introCitations[0] && item.url === source.url));
    assert.notEqual(result.answer.eyebrow, "AI koondvastus");
  }
});
