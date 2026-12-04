import assert from "node:assert/strict";
import test from "node:test";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { evidenceDocumentsFromListing } from "../server/retrieval_listing.mjs";
import { composeSearchResponse } from "../server/search_response.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { assertAnswerAddressesQuery, validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { comparisonAnswersQuery } from "../server/search_answer_evidence.mjs";

const positive = "Kui varem Metsaportaalis nähtud metsa inventeerimisandmed ei ole enam nähtavad, mida teha?";
const negative = "Kui Metsaportaalis pole metsa inventeerimisandmeid kunagi varem olnud, mida teha?";
const faqId = "forest-inventory-previously-visible-data";
const faqUrl = "https://www.keskkonnaamet.ee/elusloodus-looduskaitse/metsandus/metsateatis-ja-metsaregister#accordion--12-miks-on-metsapor";

function selectedEvidence(query) {
  const now = Date.now();
  const documents = officialServiceCatalogueDocuments();
  const ranked = rankPublicSearchCandidates(query, documents, { now, intentDocuments: documents });
  const match = ranked.slice(0, 36).find((item) => item.id === faqId);
  assert.ok(match, "the independently written FAQ source must be in the actual visible ranking");
  const eligible = evidenceDocumentsFromListing({ items: [match] }, { query, now });
  assert.equal(eligible.length, 1);
  const draft = composeSearchResponse(query, eligible, { answerable: false });
  const pack = buildEvidencePack({ sources: draft.sources, query, now });
  assert.equal(pack.complete, true);
  assert.ok(pack.entries.some((entry) => entry.content.includes("klienditugi@envir.ee")));
  return { draft, pack, match };
}

test("previously visible missing inventory data can surface the scoped agency FAQ", async () => {
  const { draft, pack, match } = selectedEvidence(positive);
  assert.equal(draft.sources[0].url, faqUrl);
  const intro = "Kui varem Metsaportaalis nähtud metsa inventeerimisandmed ei ole enam nähtavad, saab nende kohta küsida Keskkonnaagentuuri klienditoelt aadressil klienditugi@envir.ee.";
  assert.doesNotThrow(() => assertAnswerAddressesQuery(intro, positive));
  const verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, positive, pack);
  assert.ok(verdict.answer, verdict.rejectionDetail || verdict.rejectionReason);
  assert.match(verdict.answer.intro, /varem[\s\S]*nähtud/iu);
  assert.match(verdict.answer.intro, /Keskkonnaagentuur/iu);
  let called = false;
  let actualVerdict;
  let candidateIds;
  const result = await searchEnvironmentLive(positive, {
    deadlineAt: Date.now() + 6_500,
    searchResults: { total: 1, items: [match], evidenceCandidates: [match] },
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (query, candidate, { evidencePack }) => {
      called = true;
      candidateIds = candidate.sources.map((source) => source.id);
      const citation = candidate.sources.find((source) => source.id === faqId)?.citation;
      const checked = validateGroundedAnswer({ intro, intro_citations: [citation], parts: [] }, candidate, query, evidencePack);
      actualVerdict = checked;
      return { ...checked, attempt: { status: checked.answer ? "ready" : "degraded", reason: checked.rejectionReason || "none" } };
    },
  });
  assert.equal(called, true);
  assert.ok(actualVerdict?.answer, `${actualVerdict?.rejectionDetail || actualVerdict?.rejectionReason}; candidates: ${candidateIds}`);
  assert.match(result.answer.intro, /varem[\s\S]*nähtud/iu, JSON.stringify(result.answerAttempt));
  const citedSource = result.sources.find((source) => source.id === faqId && source.url === faqUrl);
  assert.ok(citedSource);
  assert.ok(result.answer.introCitations.includes(citedSource.citation));
});

test("a source about previously visible data cannot prove what to do when data never existed", () => {
  const { draft, pack } = selectedEvidence(negative);
  const intro = "Kui Metsaportaalis pole metsa inventeerimisandmeid kunagi varem olnud, tuleb küsida Keskkonnaagentuuri klienditoelt aadressil klienditugi@envir.ee.";
  assert.doesNotThrow(() => assertAnswerAddressesQuery(intro, negative));
  const verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, negative, pack);
  assert.equal(verdict.answer, null);
  const genericQuery = "Kui Metsaportaalis metsa inventeerimisandmed puuduvad, mida teha?";
  const genericIntro = "Kui Metsaportaalis metsa inventeerimisandmed puuduvad, saab küsida Keskkonnaagentuuri klienditoelt aadressil klienditugi@envir.ee.";
  assert.doesNotThrow(() => assertAnswerAddressesQuery(genericIntro, genericQuery));
  const genericPack = buildEvidencePack({ sources: draft.sources, query: genericQuery });
  assert.equal(genericPack.complete, true);
  assert.ok(genericPack.entries.some((entry) => entry.content.includes("varem")));
  const generic = validateGroundedAnswer({ intro: genericIntro, intro_citations: [1], parts: [] }, draft, genericQuery, genericPack);
  assert.equal(generic.answer, null, "a missing antecedent must not become an unconditional recommendation");
});

test("no longer is not a comparison but more than remains one", () => {
  const noncomparisons = [
    ["Miks kuusk ei kasva enam soo ääres?", "Kuuse kasv soo ääres on peatunud."],
    ["Miks enam ei ole rabas loomi?", "Loomi pole rabas näha."],
  ];
  for (const [query, answer] of noncomparisons) {
    assert.equal(comparisonAnswersQuery(query, answer), true, query);
  }
  const comparisons = [
    ["Kas metsas on enam kuuske kui mändi?", "Metsas on enam kuuske kui mändi.", "Metsas kasvab kuusk ja mänd."],
    ["Kas metsas ei ole enam kui 20 kuuske?", "Metsas ei ole enam kui 20 kuuske.", "Metsas kasvab kuusk."],
    ["Kas metsas on enam kuuske?", "Metsas on enam kuuske.", "Metsas kasvab kuusk."],
  ];
  for (const [query, answer, nonanswer] of comparisons) {
    assert.equal(comparisonAnswersQuery(query, answer), true, query);
    assert.equal(comparisonAnswersQuery(query, nonanswer), false, query);
  }
});
