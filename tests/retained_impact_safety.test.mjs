import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { selectRetainedImpactReading } from "../server/retained_impact_reading.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const question = "Kuidas mõjutab põud põhjaveetaset ja metsa juurdekasvu?";

function syntheticArticle(content) {
  const records = reviewedCatalogueCorpusRecords();
  const index = records.findIndex(({ metadata }) => metadata.catalogue_id === "forest-condition-review");
  assert.notEqual(index, -1);
  const article = publicSearchItem({ ...records[index], id: index + 1 }, true);
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: article.url, finalUrl: article.url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(article.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: '<meta name="robots" content="max-snippet:900">', headerInstances: [],
  });
  return {
    ...article, content, summary: "", excerpt: "", answer: "", evidenceExcerpt: "",
    sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function runReader(content, intro) {
  const source = syntheticArticle(content);
  const filters = { source: "all", category: "", year: null, sort: "relevance" };
  const items = [source];
  const reading = selectRetainedImpactReading(question, items);
  assert.ok(reading, "the retained source must admit the effect");
  assert.equal(reading.text, content);
  assert.deepEqual(reading.missingFacets, [1]);
  const listing = {
    status: "ready", total: items.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items, evidenceCandidates: items,
  };
  let calls = 0;
  let verdict;
  let recorded;
  const response = await searchEnvironmentLive(question, {
    searchResults: listing, useCache: false,
    recordSearch: async ({ answerProvider, answerStatus, attempt }) => {
      recorded = { answerProvider, answerStatus, reason: attempt?.reason };
      return { status: "disabled" };
    },
    generateAnswer: async (modelQuery, draft, { evidencePack }) => {
      calls += 1;
      verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
      return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
    },
  });
  return { calls, verdict, response, source, recorded };
}

test("a model rewrite cannot drop a condition from a checked retained effect", async () => {
  const content = "Põud põhjustab kuivendatud turbametsades metsa juurdekasvu vähenemist.";
  const broadened = "Põud põhjustab metsa juurdekasvu vähenemist.";
  const { calls, verdict, response, source } = await runReader(content, broadened);
  assert.equal(calls, 1);
  assert.equal(verdict?.answer?.intro, broadened, "the regression must exercise an accepted rewrite");
  assert.equal(response.answer.intro, content);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.answer.note, /nr 1/u);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources[0]?.url, source.url);
  assert.equal(response.answerAttempt?.reason, "visible-rejected");
});

test("a conjunction-only rewrite is not credited as a factual contribution", async () => {
  const content = "Põud põhjustab põhjavee soojenemist ja metsa juurdekasvu vähenemist.";
  const stylistic = "Põud põhjustab põhjavee soojenemist ning metsa juurdekasvu vähenemist.";
  const { calls, verdict, response, source, recorded } = await runReader(content, stylistic);
  assert.equal(calls, 1);
  assert.equal(verdict?.answer?.intro, stylistic, "the stylistic rewrite must pass normal grounding");
  assert.deepEqual(recorded, {
    answerProvider: "deterministic-current-evidence",
    answerStatus: "degraded",
    reason: "no-new-contribution",
  });
  assert.equal(response.answer.intro, content);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.answer.note, /nr 1/u);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources[0]?.url, source.url);
  assert.equal(response.answerAttempt?.reason, "no-new-contribution");
});
