import assert from "node:assert/strict";
import test from "node:test";
import { conditionalDifferenceCoverage } from "../server/conditional_difference.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const question = "Mis juhtub kogujuurdekasvu ja netojuurdekasvu võrdlusega, kui osa metsa puid sureb?";
const supported = "Kui osa metsa puid aasta jooksul sureb, saadakse netojuurdekasv surnud puude mahu lahutamisega kogujuurdekasvust.";
const documents = officialServiceCatalogueDocuments();
const ranked = rankPublicSearchCandidates(question, documents, { intentDocuments: documents }).slice(0, 36);
const source = ranked.find((entry) => entry.id === "increment-method");
const listing = { total: ranked.length, items: ranked.slice(0, 12), evidenceCandidates: ranked };

async function runReader(intro) {
  let calls = 0;
  let verdict;
  let sourceCitation;
  const response = await searchEnvironmentLive(question, {
    searchResults: listing, useCache: false, recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (modelQuery, draft, { evidencePack }) => {
      calls += 1;
      sourceCitation = draft.sources.find((item) => item.url === source.url)?.citation;
      assert.ok(sourceCitation);
      assert.equal(evidencePack.complete, true);
      verdict = validateGroundedAnswer({ intro, intro_citations: [sourceCitation], parts: [] }, draft, modelQuery, evidencePack);
      return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
    },
  });
  return { calls, verdict, sourceCitation, response };
}

test("a conditional comparison publishes a grounded directed difference", async () => {
  assert.ok(source);
  assert.equal(ranked[0].url, source.url);
  const { calls, verdict, sourceCitation, response } = await runReader(supported);
  assert.equal(calls, 1);
  assert.equal(verdict?.answer?.intro, supported);
  assert.equal(verdict?.acceptedClaims.length, 1);
  assert.equal(response.answer.intro, supported);
  assert.equal(response.answer.eyebrow, "AI koondvastus");
  assert.deepEqual(response.answer.introCitations, [sourceCitation]);
  assert.ok(response.sources.some((item) => item.citation === sourceCitation && item.url === source.url));
});

test("a conditional difference cannot reverse operands or change the operation", async () => {
  for (const intro of [
    "Kui osa metsa puid aasta jooksul sureb, saadakse kogujuurdekasv surnud puude mahu lahutamisega netojuurdekasvust.",
    "Kui osa metsa puid aasta jooksul sureb, saadakse netojuurdekasv surnud puude mahu liitmisega kogujuurdekasvule.",
    "Kui osa metsa puid kuu jooksul sureb, saadakse netojuurdekasv surnud puude mahu lahutamisega kogujuurdekasvust.",
    "Kui osa metsa puid aasta jooksul ei sure, saadakse netojuurdekasv surnud puude mahu lahutamisega kogujuurdekasvust.",
  ]) {
    const { calls, verdict, response } = await runReader(intro);
    assert.equal(calls, 1);
    assert.equal(verdict?.answer, null);
    assert.deepEqual(verdict?.acceptedClaims, []);
    assert.notEqual(response.answer.intro, intro);
    assert.notEqual(response.answer.eyebrow, "AI koondvastus");
  }
});

test("the subtraction witness works for two independent quantities", () => {
  for (const [query, sentence, proposal] of [
    [
      "Mis juhtub koguarvu ja jääkarvu võrdlusega, kui osa seadmeid töötab?",
      "Jääkarv saadakse, kui koguarvust arvatakse maha töötavate seadmete maht.",
      "Kui osa seadmeid töötab, saadakse jääkarv töötavate seadmete mahu lahutamisega koguarvust.",
    ],
    [
      "Mis juhtub kogutagavara ja netotagavara võrdlusega, kui osa seemneid sureb?",
      "Netotagavara saadakse, kui kogutagavarast arvatakse maha surnud seemnete maht.",
      "Kui osa seemneid sureb, saadakse netotagavara surnud seemnete mahu lahutamisega kogutagavarast.",
    ],
  ]) {
    const pack = { entries: [{ citation: 1, content: sentence }] };
    assert.equal(conditionalDifferenceCoverage(query, [{ text: proposal, citations: [1] }], pack), true);
  }
});

test("a subtraction witness cannot borrow its subject, context, citation or a second claim", () => {
  const sentence = "Metsa kasv. Netojuurdekasv saadakse, kui kogujuurdekasvust arvatakse maha aasta jooksul surnud puude maht.";
  const pack = { entries: [{ citation: 1, content: sentence }] };
  const field = { text: supported, citations: [1] };
  assert.equal(conditionalDifferenceCoverage(question, [field], pack), true);
  const wrongSubject = question.replace("puid", "koeri");
  assert.equal(conditionalDifferenceCoverage(wrongSubject, [{ ...field, text: supported.replace("puid", "koeri") }], pack), false);
  const wrongContext = question.replace("metsa", "linna");
  assert.equal(conditionalDifferenceCoverage(wrongContext, [{ ...field, text: supported.replace("metsa", "linna") }], pack), false);
  assert.equal(conditionalDifferenceCoverage(question, [{ ...field, citations: [2] }], pack), false);
  assert.equal(conditionalDifferenceCoverage(question, [field, { text: "Puud surevad igal kuul.", citations: [1] }], pack), false);
});

test("only a bound stand definition supplies the ordinary forest scope", () => {
  const formula = "Netojuurdekasv saadakse, kui kogujuurdekasvust arvatakse maha aasta jooksul surnud puude maht.";
  const definition = "Kogujuurdekasv on puistu poolt aastas kasvatatav puidukogus.";
  const field = { text: supported, citations: [1] };
  const withContext = (context) => ({ entries: [{ citation: 1, content: `${context} ${formula}` }] });
  assert.equal(conditionalDifferenceCoverage(question, [field], withContext(definition)), true);
  for (const context of ["Hindamiseks kasutatakse juhumetsa meetodit.", "Puistu vanust hinnati eraldi."]) {
    assert.equal(conditionalDifferenceCoverage(question, [field], withContext(context)), false);
  }
  for (const qualifier of ["Harjumaa", "kuuse", "oma"]) {
    const scopedQuestion = question.replace("metsa", `${qualifier} metsa`);
    const scopedField = { ...field, text: supported.replace("metsa", `${qualifier} metsa`) };
    assert.equal(conditionalDifferenceCoverage(scopedQuestion, [scopedField], withContext(definition)), false);
  }
});
