import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { exactSourceDurationFallback } from "../server/exact_source_duration_fallback.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const QUERY = "Millal aeguvad metsainventeerimisandmed?";
const SOURCE_SENTENCE = "Inventeerimisandmed kehtivad kümme aastat alates nende kandmisest metsaregistrisse.";

function source(citation, content, url = `https://keskkonnaamet.ee/fixture_${citation}`) {
  return {
    id: `fixture_${citation}`,
    citation,
    url,
    title: "Metsainfo",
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

test("a unique admitted exact duration and starting event become a cited source extract", () => {
  const { draft, pack } = fixture(QUERY, [source(1, SOURCE_SENTENCE)]);
  const result = exactSourceDurationFallback(QUERY, draft, pack);
  assert.equal(result?.answer.eyebrow, "Allika viidatud väljavõte");
  assert.equal(result?.answer.intro, SOURCE_SENTENCE);
  assert.deepEqual(result?.answer.introCitations, [1]);
  assert.deepEqual(result?.answer.parts, []);
  assert.equal(result?.answer.aiUnavailableExtract, true);
  assert.notEqual(result?.answer.eyebrow, "AI koondvastus");
});

test("the same rule covers another duration and a counted quantity with a condition", () => {
  const cases = [
    ["Kui kaua metsateatis kehtib?", "Metsateatis kehtib kaks aastat alates registreerimisest."],
    ["Kui pikalt metsateatis kehtib?", "Metsateatis kehtib kaks aastat alates registreerimisest."],
    ["Mitu metsataime jääb pärast istutamist kasvama?", "Pärast istutamist jääb kasvama 20 metsataime."],
  ];
  for (const [query, sentence] of cases) {
    const { draft, pack } = fixture(query, [source(1, sentence)]);
    const result = exactSourceDurationFallback(query, draft, pack);
    assert.equal(result?.answer.intro, sentence);
    assert.deepEqual(result?.answer.introCitations, [1]);
  }
});

test("a missing start, different object, extra year or unrelated number cannot become an answer", () => {
  for (const sentence of [
    "Inventeerimisandmed kehtivad kümme aastat.",
    "Metsaregistri inventeerimisandmed kehtivad kümme aastat alates tänasest.",
    "Metsaregistri inventeerimisandmed kehtivad kümme aastat alates tänasest registreerimisest.",
    "Metsateatised kehtivad kümme aastat alates nende kandmisest metsaregistrisse.",
    "Inventeerimisandmed kehtivad kümme aastat alates nende kandmisest metsaregistrisse 2024. aastal.",
    "Inventeerimisandmete registris on kümme kannet alates 2023. aastast.",
  ]) {
    const { draft, pack } = fixture(QUERY, [source(1, sentence)]);
    assert.equal(exactSourceDurationFallback(QUERY, draft, pack), null);
  }
});

test("a count question cannot be answered with an unrelated area", () => {
  const query = "Mitu metsataime jääb pärast istutamist kasvama?";
  const sentence = "Pärast istutamist jääb kasvama metsataimi 20 hektaril.";
  const { draft, pack } = fixture(query, [source(1, sentence)]);
  assert.equal(exactSourceDurationFallback(query, draft, pack), null);
});

test("a source with a different starting event cannot answer a specified condition", () => {
  const query = "Millal aeguvad metsainventeerimisandmed pärast kinnitamist?";
  const { draft, pack } = fixture(query, [source(1, SOURCE_SENTENCE)]);
  assert.equal(exactSourceDurationFallback(query, draft, pack), null);
});

test("conflicting durations in one or several visible sources do not yield a selected answer", () => {
  const conflict = "Inventeerimisandmed kehtivad viis aastat alates nende kinnitamisest metsaregistris.";
  for (const sources of [
    [source(1, `${SOURCE_SENTENCE} ${conflict}`)],
    [source(1, SOURCE_SENTENCE), source(2, conflict)],
  ]) {
    const { draft, pack } = fixture(QUERY, sources);
    assert.equal(exactSourceDurationFallback(QUERY, draft, pack), null);
  }
});

test("detached evidence, changed sources, laws and permission questions fail closed", () => {
  const { draft, pack } = fixture(QUERY, [source(1, SOURCE_SENTENCE)]);
  assert.equal(exactSourceDurationFallback(QUERY, draft, { ...pack }), null);
  const altered = { ...draft, sources: [{ ...draft.sources[0], content: "Muutunud allikatekst." }] };
  assert.equal(exactSourceDurationFallback(QUERY, altered, pack), null);
  const law = fixture(QUERY, [source(1, SOURCE_SENTENCE, "https://www.riigiteataja.ee/akt/1")]);
  assert.equal(exactSourceDurationFallback(QUERY, law.draft, law.pack), null);
  assert.equal(exactSourceDurationFallback("Kas tohib raiuda, kui metsainventeerimisandmed kehtivad?", draft, pack), null);
});

test("the visible official duration survives finalization when a generated rewrite is rejected", async () => {
  const official = officialServiceCatalogueDocuments().find((item) => item.id === "metsainfo-hetkeseis");
  assert.ok(official);
  let calls = 0;
  const result = await searchEnvironmentLive(QUERY, {
    searchResults: { items: [official], total: 1 },
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (query, draft, options) => {
      calls += 1;
      const validation = validateGroundedAnswer({
        intro: "Metsainventeerimisandmed aeguvad kümme aastat pärast nende kandmist metsaregistrisse.",
        intro_citations: [1],
        parts: [],
      }, draft, query, options.evidencePack);
      assert.equal(validation.answer, null);
      assert.equal(validation.rejectionReason, "local-rejected");
      return { ...validation, attempt: { provider: "fixture", status: "degraded", reason: validation.rejectionReason } };
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.answer.eyebrow, "Allika viidatud väljavõte");
  assert.equal(result.answer.intro, SOURCE_SENTENCE);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.ok(result.sources.some((item) => item.citation === 1 && item.url === official.url));
  assert.notEqual(result.answer.eyebrow, "AI koondvastus");
});
