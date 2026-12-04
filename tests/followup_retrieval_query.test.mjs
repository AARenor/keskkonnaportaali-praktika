import assert from "node:assert/strict";
import test from "node:test";
import { buildLlmRequest } from "../server/llm_prompt.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { finalizeFollowUpResult } from "../server/search_followup_result.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { isNoticeReviewDurationQuestion } from "../server/query_intent.mjs";
import { composeNoAnswerResponse } from "../server/search_response.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import {
  blockedFollowUpAssessment,
  conversationContext,
  contextualRetrievalQuery,
} from "../server/retrieval_context.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const SELECTED_MODEL = "test-model";
const ROOT = "Kui palju metsamaad on Eestis?";
const FOLLOW_UP = "Selgita seda";

function payloadFor(options) {
  const body = buildLlmRequest({ selectedModel: SELECTED_MODEL, ...options }).body;
  return JSON.parse(body.input[1].content[0].text);
}

test("a short follow-up keeps the minimized question and inherits the root directive", () => {
  const retrievalQuery = contextualRetrievalQuery(ROOT, FOLLOW_UP, []);
  assert.match(retrievalQuery, /Kui palju metsamaad on Eestis\?/u);

  const payload = payloadFor({ query: FOLLOW_UP, retrievalQuery });
  assert.equal(payload.question, FOLLOW_UP);
  assert.equal(payload.conversation_context, undefined);
  assert.match(payload.intent_directive, /metsamaa hulka/iu);
  assert.match(payload.intent_directive, /Vasta küsitud arvuga/iu);
  assert.equal(payload.evidence.length, 0);

  const bare = payloadFor({ query: FOLLOW_UP });
  assert.doesNotMatch(bare.intent_directive, /metsamaa hulka/iu);
});

test("follow-up retrieval strips owner narratives from root, previous turns, and the new question", () => {
  const root = "Eelmise tormiga kukkus mu metsas mitu kuuske. Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima?";
  const previous = "Oma metsas märkasin noortel mändidel kahjustusi. Kuidas saab männikuid ulukikahjustuste eest kaitsta?";
  const question = "Viimase lumega murdus oma metsas üks mänd. Kuidas hinnata lumekahjustuste mõju metsauuendusele?";
  const standalone = contextualRetrievalQuery(root, question, []);
  assert.equal(standalone, "Kuidas hinnata lumekahjustuste mõju metsauuendusele?");
  const inherited = contextualRetrievalQuery(root, "Aga miks?", [previous]);
  assert.match(inherited, /Kuidas saab männikuid ulukikahjustuste eest kaitsta\?/u);
  assert.match(inherited, /Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima\?/u);
  assert.doesNotMatch(inherited, /Eelmise tormiga|Oma metsas|märkasin|kukkus/u);
});

test("a private-person follow-up still throws before a prompt is built", () => {
  const privateQuestion = "Kus elab Jaan Tamm?";
  assert.throws(
    () => payloadFor({ query: privateQuestion, retrievalQuery: `${privateQuestion} ${ROOT}` }),
    (error) => error?.code === "PRIVATE_PERSON_LLM_QUERY",
  );
});

test("the follow-up pipeline sends the canonical retrieval query to the answer generator", async () => {
  const retrievalQuery = contextualRetrievalQuery(ROOT, FOLLOW_UP, []);
  const documents = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(retrievalQuery, documents, { intentDocuments: documents }).slice(0, 12);
  let captured;

  await searchEnvironmentLive(FOLLOW_UP, {
    startedAt: Date.now(),
    deadlineAt: Date.now() + 9_000,
    useCache: false,
    assessmentQuery: retrievalQuery,
    retrievalQuery,
    rootContext: ROOT,
    conversationContext: conversationContext(ROOT, []),
    allowSafeEllipticalFollowUp: true,
    onDraft: () => {},
    searchResults: { total: items.length, items },
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (query, draft, options) => {
      captured = { query, retrievalQuery: options.retrievalQuery };
      return { answer: null, acceptedClaims: [], attempt: {} };
    },
  });

  assert.ok(captured, "the answer generator must run for this fixture");
  assert.equal(captured.query, FOLLOW_UP);
  assert.equal(captured.retrievalQuery, retrievalQuery);

  const payload = payloadFor({
    query: captured.query,
    retrievalQuery: captured.retrievalQuery,
    conversationContext: conversationContext(ROOT, []),
  });
  assert.equal(payload.question, FOLLOW_UP);
  assert.match(payload.intent_directive, /metsamaa hulka/iu);
  assert.ok(!payload.evidence.some((entry) => String(entry.content || "").includes(ROOT)));
});

async function noticeFollowUpJob({ root, question, omitReviewPeriod = false }) {
  const retrievalQuery = contextualRetrievalQuery(root, question, []);
  const directory = officialServiceCatalogueDocuments();
  const reviewedGuide = directory.find((source) => source.id === "forest-notice-guidance");
  assert.ok(reviewedGuide);
  const sources = omitReviewPeriod ? [{
    ...reviewedGuide,
    summary: "Metsateatise esitamise juhis.",
    locator: "Metsateatise esitamise juhis.",
    content: "Esitamise sammud Metsaregistris: (1) Ava metsaregister. (2) Logi sisse ID-kaardi, Mobiil-ID või Smart-IDga. (3) Vali oma kinnistu. (4) Täida metsateatise vorm ja esita see. Raiet lubav metsateatis kehtib 24 kuud metsaregistris registreerimisest.",
  }] : directory;
  const items = rankPublicSearchCandidates(retrievalQuery, sources, { intentDocuments: sources }).slice(0, 12);
  const listing = { total: items.length, items };
  const events = [];
  const run = createSearchJobRun({
    kind: "follow-up",
    scope: { question, retrievalQuery, page: 1, pageSize: 12, filters: {}, blockedAssessment: blockedFollowUpAssessment(root, question, []) },
    clientKey: "notice-followup-fixture",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    answerFollowUp: async ({ searchResults, ...options }) => {
      const result = await searchEnvironmentLive(question, {
        ...options,
        assessmentQuery: retrievalQuery,
        retrievalQuery,
        rootContext: root,
        conversationContext: conversationContext(root, []),
        allowSafeEllipticalFollowUp: true,
        searchResults,
        useCache: false,
        recordSearch: async () => ({ status: "disabled" }),
        generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "local-rejected" } }),
      });
      return finalizeFollowUpResult({ question, checkQuery: retrievalQuery, result, previousAnswers: ["Ava metsaregister ja esita metsateatis."], listing: publicSearchListing(searchResults) });
    },
    fallbackAnswer: () => composeNoAnswerResponse(question),
    blockedPayload: () => ({ ...composeNoAnswerResponse(question), searchResults: { total: 0, items: [] } }),
    publishListing: publicSearchListing,
    emptyListing: () => ({ total: 0, items: [] }),
    flow: streamListingThenAnswer,
    listingDeadline: (start) => start + 10_000,
    listingWindow: () => 1_000,
    answerDeadline: (now) => now + 5_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  const answerEvent = events.find((event) => event.type === "answer");
  assert.ok(answerEvent);
  return { retrievalQuery, result: answerEvent.payload.result };
}

for (const question of [
  "Kui kaua menetlus kestab?",
  "Kui kaua selle läbivaatamine aega võtab?",
]) {
  test(`a notice filing follow-up job returns the separately cited review period: ${question}`, async () => {
    const root = "Kuidas esitan metsateatise?";
    const { result } = await noticeFollowUpJob({ root, question });
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(text, /15 tööpäeva/u);
    assert.match(text, /kuni 30 tööpäeva/u);
    assert.doesNotMatch(text, /24 kuu|Ava metsaregister/u);
    const source = result.sources.find((item) => item.id === "forest-notice-guidance");
    assert.ok(source);
    assert.ok(result.answer.introCitations.includes(source.citation));
    assert.match(source.evidenceExcerpt, /15 tööpäeva/u);
    assert.match(source.evidenceExcerpt, /30 tööpäeva/u);
  });
}

test("a notice review follow-up job does not invent a missing period", async () => {
  const { result } = await noticeFollowUpJob({
    root: "Kuidas esitan metsateatise?",
    question: "Kui kaua menetlus kestab?",
    omitReviewPeriod: true,
  });
  const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
  assert.doesNotMatch(text, /(?:15|30)\s+tööpäeva|24\s+kuu/u);
});

test("notice context keeps validity, specific qualifiers, and private requests separate", () => {
  const root = "Kuidas esitan metsateatise?";
  assert.equal(isNoticeReviewDurationQuestion(contextualRetrievalQuery(root, "Kui kaua see kehtib?", [])), false);
  const privateQuestion = "Kui kaua menetlus kestab? Kus elab Liira Tolven?";
  assert.equal(blockedFollowUpAssessment(root, privateQuestion, [])?.reason, "personal-data-lookup");
  assert.equal(contextualRetrievalQuery(root, privateQuestion, []), "");
  const qualifiedRoot = "Kuidas esitan metsateatise hoiualal?";
  const qualified = contextualRetrievalQuery(qualifiedRoot, "Kui kaua menetlus kestab?", []);
  assert.match(qualified, /hoiualal/u);
  const datedRoot = "Kuidas esitan metsateatise 2023. aastal?";
  assert.match(contextualRetrievalQuery(datedRoot, "Kui kaua menetlus kestab?", []), /2023/u);
});
