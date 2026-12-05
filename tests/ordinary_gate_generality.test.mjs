import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { analyzeQueryIntent } from "../server/query_intent.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const catalogue = officialServiceCatalogueDocuments();
const deadwoodPage = catalogue.find(({ id }) => id === "eu-forest-guide-page-26");

async function run(question, documents) {
  const ranked = rankPublicSearchCandidates(question, documents, { filters });
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36),
  };
  const events = [];
  let calls = 0;
  let captured;
  const job = createSearchJobRun({
    kind: "search", scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "gate-generality-offline", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (_modelQuery, draft, { evidencePack }) => {
        calls += 1;
        captured = { pack: evidencePack };
        return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
      },
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 12_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return { result: events.at(-1).result, calls, captured };
}

test("a definition question for an unrecognised forest compound reaches the ordinary attempt with a retained on-topic source", async () => {
  assert.ok(deadwoodPage, "the retained reviewed page exists");
  const { result, calls, captured } = await run("Mida tähendab lagupuit?", [deadwoodPage]);
  assert.equal(calls, 1);
  assert.equal(captured?.pack?.complete, true);
  assert.ok(captured.pack.entries.some(({ content }) => /lagupuit/iu.test(content)));
  // Without a model answer the card is the cited extract, never an invented text.
  assert.equal(result.answer.eyebrow, "Allikapõhine kokkuvõte");
  assert.match(result.answer.intro, /lagupuit/iu);
  assert.deepEqual(result.sources.map(({ id }) => id), [deadwoodPage.id]);
});

test("the same route stays closed when the retained window lacks a root of the question", async () => {
  const { result, calls } = await run("Mida tähendab lagupuit ja taimekaitsevahend?", [deadwoodPage]);
  assert.equal(calls, 0);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("the route stays closed when no retained source names the compound", async () => {
  const other = catalogue.find(({ id }) => id === "eu-forest-guide-page-25");
  const { calls, result } = await run("Mida tähendab lagupuit?", [other]);
  assert.equal(calls, 0);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
});

test("an equative degree is not a quantity request, while real quantity wording still is", () => {
  const quantity = (question) => analyzeQueryIntent(question).intent;
  for (const question of [
    "Kas laanemetsad kannavad sama palju vett kui rabad?",
    "Kas tuul kahjustab okaspuid niisama palju kui lumi?",
    "Mõjutab põud noori puid nii palju kui vanu puid?",
  ]) {
    assert.notEqual(quantity(question), "quantitative", question);
    assert.notEqual(resolvePublicForestryIntent(question)?.kind, "forest-area", question);
  }
  for (const question of [
    "Kui palju vett kannavad laanemetsad?",
    "Mitu puud kasvab hektaril?",
    "Kui suur on laanemetsade ala?",
  ]) {
    assert.equal(quantity(question), "quantitative", question);
  }
});

test("a modal with an inanimate subject is not an owner's permission to fell", () => {
  for (const question of [
    "Kas tugev tuul võib metsas puid langetada?",
    "Kas jää võib metsas puid raiuda murdes?",
  ]) {
    assert.notEqual(resolvePublicForestryIntent(question)?.kind, "forest-notice-exception", question);
  }
  for (const question of [
    "Kas ma võin oma metsas puid langetada?",
    "Kas omanik võib metsas puid langetada?",
    "Kas eraisik peab metsas puid langetades luba taotlema?",
    "Kas metsaomanik tohib puid langetada?",
  ]) {
    assert.equal(resolvePublicForestryIntent(question)?.kind, "forest-notice-exception", question);
  }
});
