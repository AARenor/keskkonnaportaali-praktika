import assert from "node:assert/strict";
import test from "node:test";
import { selectGeneralReadingSources } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rebindAnswerCitationsToVisibleWitnesses } from "../server/search_answer_evidence.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const question = "Miks on lagupuit metsa elustikule kasulik?";
const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
const supported = "Lagupuit pakub metsa elustikule looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet.";
const catalog = officialServiceCatalogueDocuments();

async function runGuideJob(query, proposedIntro, documents = catalog) {
  const ranked = rankPublicSearchCandidates(query, documents, { filters, intentDocuments: documents });
  const listing = {
    status: "ready", mode: "local-index", total: ranked.length, totalRelation: "eq",
    page: 1, pageSize: 12, pageCount: Math.min(3, Math.ceil(ranked.length / 12)),
    items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36), appliedFilters: filters,
  };
  const events = [];
  const attempts = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    acquireSlot: async () => () => {},
    listing: async () => listing,
    publishListing: publicSearchListing,
    flow: streamListingThenAnswer,
    listingDeadline: (startedAt) => startedAt + 6_000,
    listingWindow: ({ remainingMs }) => remainingMs,
    // Below the live HTML hydration reserve, but enough for the local validator.
    answerDeadline: (startedAt) => startedAt + 6_000,
    fallbackAnswer: () => assert.fail("Job failed before publishing the answer"),
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, filters, useCache: false, retainRequest: false,
      persistSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack, singlePassageAttempt }) => {
        const source = draft.sources.find(({ url }) => url === guide.url);
        const entry = evidencePack.entries.find(({ url }) => url === guide.url);
        const proposal = { intro: proposedIntro, intro_citations: [source?.citation ?? 1], parts: [] };
        const checked = validateGroundedAnswer(proposal, draft, modelQuery, evidencePack);
        attempts.push({ checked, entry, singlePassageAttempt });
        return {
          ...checked,
          attempt: { provider: "offline-fixture", status: checked.answer ? "ready" : "degraded", reason: checked.rejectionReason || "none" },
        };
      },
    }),
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  return { events, attempts };
}

test("the ordinary guide explanation survives the validated final job citation", async () => {
  const { events, attempts } = await runGuideJob(question, supported);
  assert.equal(events[0].type, "results");
  const listed = events[0].payload.searchResults.items[0];
  assert.equal(listed.url, guide.url);
  assert.ok(listed.url.endsWith("#page=26"));
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].singlePassageAttempt, true);
  assert.ok(attempts[0].entry?.content.includes("pakkudes looduslikku elupaika"));
  assert.equal(attempts[0].checked.answer?.intro, supported, attempts[0].checked.rejectionDetail);
  const final = events.at(-1);
  assert.equal(final.type, "answer");
  assert.equal(final.payload.result.answer.intro, supported, JSON.stringify(final.payload.result.answerAttempt));
  const cited = final.payload.result.sources.find(({ citation }) => final.payload.result.answer.introCitations.includes(citation));
  assert.equal(cited?.url, listed.url);
  assert.equal(cited.id, listed.id);
  assert.equal(final.payload.result.searchResults.items[0].id, listed.id);
  assert.equal(cited.locator, listed.locator);
  assert.ok(cited.locator.startsWith("Lk 26. Euroopa Komisjon"));
  assert.ok(cited.locator.includes("CC BY 4.0"));
  assert.ok(cited.locator.includes("https://doi.org/10.2779/828234"));
  assert.ok(cited.locator.includes("vabatahtlik ja mittenormatiivne"));
});

test("guide stays out of parcel permission and current volume evidence", async () => {
  for (const query of [
    "Kas tohin oma kinnistul kogu lagupuidu eemaldada?",
    "Kui palju lagupuitu on Eestis praegu hektari kohta?",
  ]) {
    const { events, attempts } = await runGuideJob(query, supported, [guide]);
    assert.equal(attempts.length, 0, query);
    assert.deepEqual(events.at(-1).payload.result.answer.introCitations, [], query);
  }
});

test("the guide passage has to keep its original identity, text and freshness", () => {
  for (const unverified of [
    { ...guide, evidenceScope: "other-guidance" },
    { ...guide, id: "not-the-reviewed-page" },
    { ...guide, _evidenceVersion: "not-the-reviewed-version" },
    { ...guide, locator: "Lk 26. Omistus puudub." },
    { ...guide, _sourcePolicyBinding: "not-the-reviewed-policy" },
    { ...guide, content: `${guide.content} Lagupuitu tuleb alati eemaldada.` },
  ]) {
    assert.deepEqual(selectGeneralReadingSources(question, [unverified]), []);
  }
  const expiredAt = Date.parse(guide._evidenceStatusAt) + guide.freshness.maxAgeMs + 1;
  assert.deepEqual(selectGeneralReadingSources(question, [guide], { now: expiredAt }), []);
});

test("advice, off-topic text and national generalizations cannot borrow the guide citation", async () => {
  for (const intro of [
    "Lagupuitu võib kasutada metsa elustiku heaks, kui metsamulda künda.",
    "Metsas ei teki jäätmeid.",
    `Kõigis Eesti metsades ${supported[0].toLowerCase()}${supported.slice(1)}`,
  ]) {
    const { events, attempts } = await runGuideJob(question, intro, [guide]);
    assert.equal(attempts.length, 1, intro);
    assert.ok(attempts[0].entry, intro);
    assert.equal(attempts[0].checked.answer, null, intro);
    assert.deepEqual(events.at(-1).payload.result.answer.introCitations, [], intro);
  }
});

const considerationsQuestion = "Mida arvestatakse looduslähedases metsamajandamises?";
const considerationsGuide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-13");
const considerationsIntro = "Looduslähedases metsamajandamises arvestatakse ökosüsteemi toimimise ja vastupanuvõime kaitsmisega.";
const socialPart = "Looduslähedases metsamajandamises arvestatakse ka sotsiaalseid kaalutlusi.";
const technicalPart = "Selle metsamajandamisviisi puhul kaalutakse ka tehnilisi ja majanduslikke küsimusi.";
const unsupportedPart = "Selle metsamajandamisviisi puhul kaalutakse ka puidu turuhinda ja müügimahtu.";

async function runConsiderationsJob(t, secondPart, { inheritedHeading = "" } = {}) {
  t.mock.method(Date, "now", () => Date.parse(considerationsGuide._evidenceStatusAt) + 60_000);
  const listing = {
    status: "ready", mode: "local-index", items: [considerationsGuide],
    evidenceCandidates: [considerationsGuide], total: 1, totalRelation: "eq",
    page: 1, pageCount: 1, pageSize: 12, appliedFilters: filters,
  };
  const events = [];
  const attempts = [];
  const run = createSearchJobRun({
    kind: "search",
    scope: { question: considerationsQuestion, retrievalQuery: considerationsQuestion, page: 1, pageSize: 12, filters },
    acquireSlot: async () => () => {},
    listing: async () => listing,
    publishListing: publicSearchListing,
    flow: streamListingThenAnswer,
    listingDeadline: (startedAt) => startedAt + 6_000,
    listingWindow: ({ remainingMs }) => remainingMs,
    answerDeadline: (startedAt) => startedAt + 6_000,
    fallbackAnswer: () => assert.fail("Job failed before publishing the answer"),
    answerSearch: (options) => searchEnvironmentLive(considerationsQuestion, {
      ...options, filters, useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (query, draft, { evidencePack }) => {
        assert.ok((draft.answer.parts || []).every((part) => !Object.hasOwn(part, "_presentationHeading")));
        const validationDraft = inheritedHeading ? {
          ...draft, answer: { ...draft.answer, parts: [{ title: inheritedHeading, text: socialPart, citations: [1] }] },
        } : draft;
        const checked = validateGroundedAnswer({
          intro: considerationsIntro, intro_citations: [1],
          parts: [socialPart, secondPart].map((text) => ({
            text, citations: [1], ...(inheritedHeading ? { _presentationHeading: true } : {}),
          })),
        }, validationDraft, query, evidencePack);
        attempts.push(checked);
        return { ...checked, attempt: { provider: "offline-fixture", status: "ready", reason: "none" } };
      },
    }),
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  return { events, attempts };
}

test("generated section headings do not hide supported guide paraphrases in the final job", async (t) => {
  const { events, attempts } = await runConsiderationsJob(t, technicalPart);
  assert.equal(attempts.length, 1);
  assert.deepEqual(attempts[0].answer.parts.map(({ text }) => text), [socialPart, technicalPart]);
  const result = events.at(-1).payload.result;
  assert.equal(events.at(-1).type, "answer");
  assert.equal(result.answer.intro, considerationsIntro);
  assert.deepEqual(result.answer.parts.map(({ text }) => text), [socialPart, technicalPart]);
  assert.deepEqual(result.answer.parts.map(({ citations }) => citations), [[1], [1]]);
  assert.equal(result.answer.parts[1].title, "Oluline täpsustus");
  assert.equal(result.sources[0].id, considerationsGuide.id);
  assert.ok(result.sources[0].evidenceExcerpt);
  assert.ok(result.answer.parts.every((part) => !Object.hasOwn(part, "_presentationHeading")));
});

test("unsupported market and volume claims cannot borrow a guide citation in the final job", async (t) => {
  const { events, attempts } = await runConsiderationsJob(t, unsupportedPart);
  assert.equal(attempts.length, 1);
  assert.deepEqual(attempts[0].answer.parts.map(({ text }) => text), [socialPart]);
  const result = events.at(-1).payload.result;
  assert.equal(result.answer.intro, considerationsIntro);
  assert.deepEqual(result.answer.parts.map(({ text }) => text), [socialPart]);
  assert.deepEqual(result.answer.parts[0].citations, [1]);
  assert.equal(result.sources[0].id, considerationsGuide.id);
});

test("authored factual headings remain subject to visible evidence", async (t) => {
  const { events } = await runConsiderationsJob(t, technicalPart);
  const result = events.at(-1).payload.result;
  const rebound = rebindAnswerCitationsToVisibleWitnesses({
    ...result,
    answer: {
      ...result.answer,
      parts: [{ title: "Puidu turuhind 900 eurot", text: technicalPart, citations: [1] }],
    },
  });
  assert.deepEqual(rebound.answer.parts[0].citations, []);
});

test("provider metadata cannot turn an inherited factual heading into presentation", async (t) => {
  const { events, attempts } = await runConsiderationsJob(t, technicalPart, { inheritedHeading: "Puidu turuhind 900 eurot" });
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].answer.parts[0].title, "Puidu turuhind 900 eurot");
  assert.notEqual(attempts[0].answer.parts[0]._presentationHeading, true);
  const answer = events.at(-1).payload.result.answer;
  assert.ok(!answer.parts.some(({ text }) => text === socialPart || text === technicalPart));
});
