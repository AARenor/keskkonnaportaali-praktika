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

function visibleInventoryResults(query) {
  const documents = officialServiceCatalogueDocuments();
  const ranked = rankPublicSearchCandidates(query, documents, { intentDocuments: documents });
  const items = ranked.slice(0, 12);
  return { total: ranked.length, items, evidenceCandidates: items };
}

async function readInventoryAnswer(query, listing) {
  return searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 10_000,
    searchResults: listing,
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({
      answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" },
    }),
  });
}

function renderedText(result) {
  return [result.answer.intro, ...(result.answer.parts || []).map((part) => part.text), result.answer.note, result.clarification]
    .filter(Boolean).join(" ");
}

function citedFaq(result) {
  const cited = new Set([...(result.answer.introCitations || []), ...(result.answer.parts || []).flatMap((part) => part.citations)]);
  return result.sources.find((source) => source.id === faqId && source.url === faqUrl && cited.has(source.citation));
}

test("an unspecified missing inventory shows the conditional support route and asks about prior visibility", async () => {
  const query = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
  const listing = visibleInventoryResults(query);
  assert.ok(listing.items.some((item) => item.id === faqId), "the cited FAQ must actually be on the visible page");
  const result = await readInventoryAnswer(query, listing);
  const text = renderedText(result);
  assert.match(text, /Metsaregistri avalikus vaates[\s\S]*otsida maaüksust/iu);
  assert.match(text, /varem[\s\S]*nähtud[\s\S]*klienditugi@envir\.ee/iu);
  assert.match(result.clarification || "", /varem[\s\S]*nähtav/iu);
  assert.ok(citedFaq(result));
  assert.doesNotMatch(text, /(?:peab|tuleb)\s+(?:uue?\s+)?inventuur\w*\s+tell/iu);
});

test("an alternate question about records that disappeared gets the scoped support route", async () => {
  const query = "Kust leian metsatüki inventeerimisandmed ja kuidas toimida, kui varem nähtud andmed on kadunud?";
  const listing = visibleInventoryResults(query);
  assert.ok(listing.items.some((item) => item.id === faqId));
  const result = await readInventoryAnswer(query, listing);
  const text = renderedText(result);
  assert.match(text, /Metsaregistri avalikus vaates[\s\S]*otsida maaüksust/iu);
  assert.match(text, /varem[\s\S]*nähtud[\s\S]*klienditugi@envir\.ee/iu);
  assert.ok(citedFaq(result));
  assert.doesNotMatch(text, /(?:peab|tuleb)\s+(?:uue?\s+)?inventuur\w*\s+tell/iu);
  assert.doesNotMatch(result.clarification || "", /kas[\s\S]*varem[\s\S]*nähtav/iu);
});

test("a never-seen record does not inherit advice limited to formerly visible data", async () => {
  const query = "Kust vaatan oma metsa inventeerimisandmeid ja mida teha, kui neid pole kunagi varem olnud?";
  const listing = visibleInventoryResults(query);
  const result = await readInventoryAnswer(query, listing);
  const text = renderedText(result);
  assert.match(text, /Metsaregistri avalikus vaates[\s\S]*otsida maaüksust/iu);
  assert.doesNotMatch(text, /klienditugi@envir\.ee/iu);
  assert.equal(citedFaq(result), undefined);
  assert.match(result.clarification || "", /andmeid[\s\S]*varem[\s\S]*olnud/iu);
  assert.doesNotMatch(text, /(?:peab|tuleb)\s+(?:uue?\s+)?inventuur\w*\s+tell/iu);
});

test("a nonvisible or withheld FAQ is not used as evidence for the next step", async () => {
  const query = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
  const listing = visibleInventoryResults(query);
  const items = listing.items.filter((item) => item.id !== faqId);
  const result = await readInventoryAnswer(query, { ...listing, items, evidenceCandidates: items });
  assert.equal(citedFaq(result), undefined);
  assert.doesNotMatch(renderedText(result), /klienditugi@envir\.ee/iu);
  assert.ok(result.clarification);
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
