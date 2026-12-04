import assert from "node:assert/strict";
import test from "node:test";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { blockedFollowUpAssessment, contextualRetrievalQuery, conversationContext } from "../server/retrieval_context.mjs";
import { finalizeFollowUpResult } from "../server/search_followup_result.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { composeNoAnswerResponse } from "../server/search_response.mjs";

const root = "Olen metsaomanik. Kuidas esitan metsateatise?";

async function runFollowUp(question, { sources = officialServiceCatalogueDocuments(), contextRoot = root } = {}) {
  const retrievalQuery = contextualRetrievalQuery(contextRoot, question, []);
  const items = rankPublicSearchCandidates(retrievalQuery, sources, { intentDocuments: sources }).slice(0, 12);
  const listing = { total: items.length, items };
  const events = [];
  const run = createSearchJobRun({
    kind: "follow-up",
    scope: { question, retrievalQuery, page: 1, pageSize: 12, filters: {}, blockedAssessment: blockedFollowUpAssessment(contextRoot, question, []) },
    clientKey: "protected-followup-fixture",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    answerFollowUp: async ({ searchResults, ...options }) => {
      const result = await searchEnvironmentLive(question, {
        ...options,
        assessmentQuery: retrievalQuery,
        retrievalQuery,
        rootContext: contextRoot,
        conversationContext: conversationContext(contextRoot, []),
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
    answerDeadline: (now) => now + 15_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  const answer = events.find((event) => event.type === "answer");
  assert.ok(answer);
  return answer.payload.result;
}

for (const question of [
  "Kas see kehtib ka siis, kui kinnistu asub kaitsealal?",
  "Aga kui mets asub kaitsealal?",
  "Aga mis juhtub siis, kui mu kinnistu asub kaitsealal?",
  "Aga kaitsealal?",
  "Aga kui see asub kaitsealal?",
]) {
  test(`protected area notice followup explains a cited limitation: ${question}`, async () => {
    const result = await runFollowUp(question);
    const answer = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(result.answer.intro, /käsitsi.*tingimust.*keelami/iu);
    assert.match(answer, /kaitseala|kaitstava ala/iu);
    assert.match(answer, /piirang|kaitse-eeskir|vöönd/iu);
    assert.match(answer, /kontroll|sõltub|käsitsi/iu);
    assert.doesNotMatch(answer, /Ava metsaregister|Logi sisse/iu);
    const source = result.sources.find((item) => item.id === "forest-register-workflow");
    assert.ok(source);
    assert.ok(result.answer.introCitations.includes(source.citation));
    assert.match(source.evidenceExcerpt, /kaitstava ala/iu);
    assert.match(source.evidenceExcerpt, /käsitsi/iu);
    assert.match(source.evidenceExcerpt, /tingimust|keelami/iu);
  });
}

test("owner filing narrative is minimized before the protected area followup job", async () => {
  const contextRoot = "Ostsin äsja metsakinnistu ja tahan talvel osa metsast maha võtta. Kuhu ja kuidas ma sellest riigile teatan?";
  const question = "Kas see kehtib ka siis, kui kinnistu jääb kaitsealale?";
  assert.doesNotMatch(contextualRetrievalQuery(contextRoot, question, []), /ostsin|talvel/iu);
  assert.doesNotMatch(conversationContext(contextRoot, []), /ostsin|talvel/iu);
  const result = await runFollowUp(question, { contextRoot });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(result.answer.intro, /käsitsi.*tingimust.*keelami/iu);
  const source = result.sources.find((item) => item.id === "forest-register-workflow");
  assert.ok(source);
  assert.ok(result.answer.introCitations.includes(source.citation));
  assert.match(source.evidenceExcerpt, /käsitsi.*tingimust.*keelami/iu);
});

test("protected area followup does not invent an answer without evidence", async () => {
  const result = await runFollowUp("Kas see kehtib ka siis, kui kinnistu asub kaitsealal?", { sources: [] });
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
});

test("a camping question does not receive the filing procedure answer", async () => {
  for (const question of [
    "Aga kui mets asub kaitsealal, kas seal tohib telkida?",
    "Aga kui mets asub kaitsealal, kuidas seal telkida?",
  ]) {
    const result = await runFollowUp(question);
    const answer = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.doesNotMatch(answer, /metsateatis|käsitsi üle/iu);
  }
});

test("unrelated and private followups do not inherit protected notice scope", () => {
  const unrelated = contextualRetrievalQuery(root, "Milline ilm on täna?", []);
  assert.doesNotMatch(unrelated, /metsateatis|kaitseala/iu);
  assert.equal(blockedFollowUpAssessment(root, "Kus elab Liira Tolven?", [])?.reason, "personal-data-lookup");
});
