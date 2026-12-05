import assert from "node:assert/strict";
import test from "node:test";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { allowsGeneralReading, prepareOrdinaryOpenEvidence } from "../server/open_question_alignment.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { relationshipClaimHasPassageWitness } from "../server/proposition-grounding.mjs";
import { analyzeQueryIntent } from "../server/query_intent.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-13");
const features = "Millised on looduslähedasema metsamajandamise tunnused?";
const principle = "Mis on looduslähedasema metsamajandamise põhimõte?";
const support = "Ökosüsteemi dünaamikal põhinev looduslähedasem metsamajandamine hõlmab olemasolevaid lähenemisviise, mis on suunatud majandatavate metsade elurikkuse suurendamisele kestliku metsamajandamise üldkontseptsiooni raames.";
const featuresAnswer = "Looduslähedasema metsamajandamise tunnused on ökosüsteemi dünaamikal põhinemine ja suund majandatavate metsade elurikkuse suurendamisele.";
const principleAnswer = "Looduslähedasema metsamajandamise põhimõte on ökosüsteemi dünaamikal põhinemine ja suund majandatavate metsade elurikkuse suurendamisele.";

async function runReader(question, proposedIntro) {
  const items = rankPublicSearchCandidates(question, [guide], { filters });
  const listing = { total: items.length, page: 1, pageSize: 12, pageCount: 1, items, appliedFilters: filters };
  const events = [];
  const attempts = [];
  const run = createSearchJobRun({
    kind: "search",
    scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "offline-descriptive-reader",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    listingDeadline: (start) => start + 5_000,
    listingWindow: () => 4_000,
    publishListing: publicSearchListing,
    flow: streamListingThenAnswer,
    answerDeadline: (start) => start + 8_000,
    fallbackAnswer: ({ reason }) => assert.fail(reason),
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options,
      useCache: false,
      retainRequest: false,
      generateAnswer: async (modelQuery, draft, { evidencePack, singlePassageAttempt }) => {
        const validation = proposedIntro === undefined ? null : validateGroundedAnswer({
          intro: proposedIntro,
          intro_citations: [1],
          parts: [],
        }, draft, modelQuery, evidencePack);
        attempts.push({ evidencePack, singlePassageAttempt, startingAnswer: draft.answer, validation });
        return validation ? {
          ...validation,
          attempt: { provider: "offline-test", status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" },
        } : { answer: null, acceptedClaims: [], attempt: { provider: "offline-test", status: "disabled", reason: "disabled" } };
      },
    }),
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  assert.deepEqual(events.map(({ type }) => type), ["results", "answer"]);
  assert.equal(events[0].payload.searchResults.items[0]?.url, guide.url);
  return { result: events[1].payload.result, attempts };
}

for (const [intent, question, answer] of [
  ["criteria", features, featuresAnswer],
  ["definition", principle, principleAnswer],
]) {
  test(`unanswered descriptive ${intent} gets one cited general reading`, async () => {
    assert.equal(analyzeQueryIntent(question).intent, intent);
    assert.equal(prepareOrdinaryOpenEvidence(question), null);
    const { result, attempts } = await runReader(question, answer);
    assert.equal(attempts.length, 1, JSON.stringify(result.answerAttempt));
    const [{ evidencePack, singlePassageAttempt, startingAnswer, validation }] = attempts;
    assert.equal(singlePassageAttempt, true);
    assert.deepEqual(startingAnswer.introCitations, []);
    assert.equal(evidencePack.complete, true);
    assert.equal(evidencePack.entries.length, 1);
    assert.ok(evidencePack.entries[0].content.includes(support));
    assert.ok(evidencePack.entries[0].content.length <= 700);
    assert.equal(validation.acceptedClaims.length, 1, validation.rejectionDetail);
    assert.equal(result.answer.eyebrow, "AI koondvastus");
    assert.equal(result.answer.intro, answer);
    assert.deepEqual(result.answer.introCitations, [1]);
    assert.equal(result.sources[0].url, guide.url);
  });
}

test("descriptive model-only reading does not quote context or publish a false claim", async () => {
  for (const intro of [
    undefined,
    "Looduslähedasema metsamajandamise tunnused on ökosüsteemi dünaamika eiramine ja suund majandatavate metsade elurikkuse vähendamisele.",
    featuresAnswer.replace("dünaamikal põhinemine", "dünaamika eiramine"),
    featuresAnswer.replace("suurendamisele", "vähendamisele"),
  ]) {
    const { result, attempts } = await runReader(features, intro);
    assert.equal(attempts.length, 1, JSON.stringify(result.answerAttempt));
    assert.equal(result.answer.eyebrow, "Vastust ei leitud", JSON.stringify({
      terminalIntro: result.answer.intro,
      terminalCitations: result.answer.introCitations,
      validatorReason: attempts[0].validation?.rejectionReason,
    }));
    assert.deepEqual(result.answer.introCitations, []);
    if (intro) {
      assert.equal(attempts[0].validation.rejectionReason, "local-rejected");
      assert.deepEqual(attempts[0].validation.acceptedClaims, []);
    }
  }
});

test("opposed nominal directions are checked against the same cited target", () => {
  const claim = "Turbaala taastamise eesmärk on pinnase veekao vähendamine.";
  const supports = "Turbaala taastamine on suunatud pinnase veekao vähendamisele.";
  const opposes = "Turbaala taastamine on suunatud pinnase veekao suurendamisele.";
  const different = "Turbaala taastamine on suunatud pinnase veesisalduse suurendamisele.";
  assert.equal(relationshipClaimHasPassageWitness(claim, [opposes]), false);
  assert.notEqual(relationshipClaimHasPassageWitness(claim, [supports]), false);
  assert.notEqual(relationshipClaimHasPassageWitness(claim, [different]), false);
});

test("descriptive words do not open a general model pack for rules or amounts", () => {
  for (const question of [
    "Millised on looduslähedasema metsamajandamise tunnused metsaseaduse mõistes?",
    "Millised on looduslähedasema metsamajandamise tunnused, mille järgi võib raiuda?",
    "Millised on looduslähedasema metsamajandamise tunnused ja maht?",
    "Mis on metsamaa metsaseaduse mõistes?",
    "Mis on raieküpsus?",
  ]) {
    assert.equal(allowsGeneralReading(question), false, question);
  }
});
