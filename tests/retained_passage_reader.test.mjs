import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const records = reviewedCatalogueCorpusRecords();
const growthQuestion = "Kuidas mõjutab põud põhjaveetaset ja metsa juurdekasvu?";
const growthWitness = "Metsa juurdekasv on viimastel aastatel vähenenud nii Eestis kui mujal Põhja-Euroopas, mis on tõenäoliselt tingitud põudadest ja teistest kliimamuutustega võimendunud teguritest, aga ka metsade liigilise ja vanuselise struktuuri muutumisest.";
const beetleQuestion = "Miks on kuuse-kooreürask oluline kuusekahjur?";
const beetleWitness = "Kuuse-kooreürask on üks olulisemaid kuusekahjureid Euroopas. Mardikas kaevandab kuuse koore all, toitub koore niineosast ja põhjustab sellega kuuskede kuivamist.";

function reviewedArticle(id) {
  const at = records.findIndex(({ metadata }) => metadata.catalogue_id === id);
  assert.notEqual(at, -1, id);
  return publicSearchItem({ ...records[at], id: at + 1 }, true);
}

function publisherCopy(article, { content = article.content, cap = 900 } = {}) {
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: article.url, finalUrl: article.url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(article.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="max-snippet:${cap}">`, headerInstances: [],
  });
  return {
    ...article, content, summary: "", excerpt: "", answer: "", evidenceExcerpt: "",
    sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function runReader(query, sources, proposal) {
  const ranked = rankPublicSearchCandidates(query, sources, { filters });
  const items = ranked.slice(0, 12);
  const listing = {
    status: "ready", total: items.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items, evidenceCandidates: items,
  };
  const attempts = [];
  const events = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "offline-retained-reader", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack }) => {
        const verdict = proposal && validateGroundedAnswer({ intro: proposal, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
        attempts.push({ evidencePack, verdict });
        return verdict
          ? { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } }
          : { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
      },
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 8_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return { card: events.at(-1).result, attempts, items };
}

function assertQuote(card, article, text, label) {
  assert.equal(card.answer.eyebrow, label);
  assert.equal(card.answer.intro, text);
  assert.deepEqual(card.answer.introCitations, [1]);
  assert.equal(card.sources[0]?.url, article.url);
}

test("the final reader cites one retained effect without claiming the missing effect", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  for (const query of [growthQuestion, "Kuidas põud mõjutab põhjaveetaset ja metsa juurdekasvu?"]) {
    const { card, attempts, items } = await runReader(query, [article]);
    assert.equal(items[0]?.url, article.url);
    assertQuote(card, article, growthWitness, "Osaline vastus");
    assert.match(card.answer.note, /nr 1/u);
    assert.match(card.sources[0].evidenceExcerpt, /tõenäoliselt tingitud põudadest/u);
    assert.equal(attempts.length, 1);
    assert.ok(Object.isFrozen(attempts[0].evidencePack));
    assert.deepEqual(attempts[0].evidencePack.entries.map(({ content }) => content), [growthWitness]);
  }
});

test("the same retained effect stays cited after an invented or reversed model claim", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  for (const proposal of [
    "Põud tõstab põhjaveetaset ja suurendab metsa juurdekasvu.",
    "Põuad on tõenäoliselt tingitud metsa juurdekasvu vähenemisest.",
  ]) {
    const { card, attempts } = await runReader(growthQuestion, [article], proposal);
    assertQuote(card, article, growthWitness, "Osaline vastus");
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].verdict.answer, null);
    assert.match(card.answer.note, /nr 1/u);
  }
});

test("the normal model validator accepts the intact retained effect from the same pack", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  const { card, attempts } = await runReader(growthQuestion, [article], growthWitness);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].verdict.answer?.intro, growthWitness, attempts[0].verdict.rejectionDetail);
  assert.equal(attempts[0].verdict.acceptedClaims.length, 1);
  assertQuote(card, article, growthWitness, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
  assert.equal(card.answerAttempt?.reason, "no-new-contribution");
});

test("a supported paraphrase cannot present the single proved effect as a complete answer", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  const proposal = "Viimastel aastatel on metsa juurdekasv vähenenud nii Eestis kui mujal Põhja-Euroopas, mis on tõenäoliselt tingitud põudadest ja teistest kliimamuutustega võimendunud teguritest, aga ka metsade liigilise ja vanuselise struktuuri muutumisest.";
  const { card, attempts } = await runReader(growthQuestion, [article], proposal);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].verdict.answer?.intro, proposal, attempts[0].verdict.rejectionDetail);
  assert.equal(attempts[0].verdict.acceptedClaims.length, 1);
  assert.equal(card.answer.eyebrow, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
  assert.deepEqual(card.answer.introCitations, [1]);
  assert.equal(card.sources[0]?.url, article.url);
  assert.equal(card.answer.parts.length, 0);
});

test("the final reader uses the ordinary official guide for a complete cause", async () => {
  const guide = reviewedArticle("bark-beetle-guidance");
  const { card, attempts } = await runReader(beetleQuestion, [guide]);
  assertQuote(card, guide, beetleWitness, "Allikapõhine vastus");
  assert.equal(attempts.length, 1);
  assert.match(attempts[0].evidencePack.entries[0].content, /põhjustab sellega kuuskede kuivamist/u);
});

test("the final reader abstains on reversed, qualified, unrelated and clipped evidence", async () => {
  const report = reviewedArticle("forest-condition-review");
  const growth = publisherCopy(report);
  const unrelated = publisherCopy(report, {
    content: "Metsa juurdekasv on vähenenud puistu vananemise tõttu. Põuda uuriti eraldi.",
  });
  for (const [query, article] of [
    ["Kuidas metsa juurdekasv mõjutab põhjaveetaset ja põuda?", growth],
    ["Kuidas talvine põud mõjutab põhjaveetaset ja metsa juurdekasvu?", growth],
    [growthQuestion, unrelated],
    [growthQuestion, publisherCopy(report, { cap: 45 })],
    ["Miks aitab kuuse-kooreürask kuuskedel kiiremini kasvada?", reviewedArticle("bark-beetle-guidance")],
  ]) {
    const { card } = await runReader(query, [article]);
    assert.equal(card.answer.eyebrow, "Vastust ei leitud", query);
    assert.deepEqual(card.answer.introCitations, [], query);
  }
});
