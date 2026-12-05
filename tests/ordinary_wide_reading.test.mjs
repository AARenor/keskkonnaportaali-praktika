import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

// The real retrieval module, ranker and retained-window store run here. Only the
// database, network discovery and indicator sources are replaced with empty
// offline ones, so the 36 ranked rows come from the actual reviewed catalogue.
// The catalogue itself stays real unless a test installs a changed copy.
const marker = "ordinary_wide_reading_fixture";
const virtualModules = new Set([
  "./corpus_runtime.mjs", "./corpus_fanout.mjs", "./integrations.mjs", "./indicators.mjs", "./search_catalogue.mjs",
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!String(context.parentURL || "").includes(marker) || !virtualModules.has(specifier)) {
      return nextResolve(specifier, context);
    }
    return { url: `${new URL(specifier, context.parentURL).href}?${marker}`, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.includes(marker)) return nextLoad(url, context);
    const [base] = url.split("?");
    const source = (text) => ({ format: "module", shortCircuit: true, source: text });
    if (base.endsWith("/server/corpus_runtime.mjs")) {
      return source(`
        export async function searchCorpus() {
          return {
            status: "ready", mode: "local-index", total: 0, totalRelation: "eq", truncated: false,
            items: [], rankedWindow: [], facets: { sources: [], categories: [], years: [] },
            queryRevision: "offline-wide-reading-revision", _corpusWindow: { ids: [], indexAllowed: [] },
          };
        }
        export async function validateRetainedCorpusWindow() { return true; }
      `);
    }
    if (base.endsWith("/server/corpus_fanout.mjs")) {
      return source("export function buildCorpusFanoutQueries() { return []; } export async function searchCorpusFanout() { return { subqueries: [], documents: [], statuses: [] }; }");
    }
    if (base.endsWith("/server/integrations.mjs")) return source("export async function searchOfficialSites() { return { documents: [] }; }");
    if (base.endsWith("/server/indicators.mjs")) return source("export async function loadStructuredIndicatorDocuments() { return []; }");
    if (base.endsWith("/server/search_catalogue.mjs")) {
      return source(`
        import * as real from ${JSON.stringify(new URL("../server/search_catalogue.mjs", import.meta.url).href)};
        export function officialServiceCatalogueDocuments() {
          return globalThis.__wideReadingCatalogue ? globalThis.__wideReadingCatalogue() : real.officialServiceCatalogueDocuments();
        }
      `);
    }
    return nextLoad(url, context);
  },
});

const { prepareRankedSearchResults, searchListingRetentionProbe } = await import(new URL(`../server/retrieval.mjs?${marker}`, import.meta.url));
const { officialServiceCatalogueDocuments } = await import("../server/search_catalogue.mjs");

const question = "Miks jäetakse metsa surnud puitu?";
const witness = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";
const filters = { source: "all", category: "", year: null, sort: "relevance" };

function provider(t, respond) {
  const settings = {
    LLM_API_KEY: "offline-fixture-key", LLM_ENABLED: "true", LLM_ORCHESTRATION: "agents",
    LLM_BASE_URL: "https://terrapoint.arle.top/v1", LLM_MODEL: "fixture/primary",
    LLM_MODEL_FALLBACKS: "fixture/fallback", LLM_REASONING_EFFORT: "low",
    MULTILINGUAL_SEARCH_ENABLED: "true", ALL_ENVIRONMENT_SEARCH_ENABLED: "true",
  };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const requests = [];
  t.mock.method(https, "request", (_url, _options, receive) => {
    const request = new EventEmitter();
    request.end = (body) => queueMicrotask(() => {
      const payload = JSON.parse(body);
      requests.push(payload);
      const input = JSON.parse(payload.input.find(({ role }) => role === "user").content[0].text);
      const response = new EventEmitter();
      response.statusCode = 200;
      response.headers = { "content-type": "application/json" };
      receive(response);
      response.emit("data", Buffer.from(JSON.stringify({
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(respond(input)) }] }],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      })));
      response.emit("end");
    });
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    delete globalThis.__wideReadingCatalogue;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return requests;
}

async function runJob(generateAnswer, query = question) {
  let listing;
  const events = [];
  const job = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "offline-wide-reading", acquireSlot: async () => () => undefined,
    listing: async ({ page, pageSize, filters: applied, deadlineAt, signal }) => {
      listing = await prepareRankedSearchResults(query, { page, pageSize, filters: applied, deadlineAt, signal });
      return listing;
    },
    listingRetentionProbe: searchListingRetentionProbe,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }), generateAnswer,
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 20_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  assert.equal(typeof listing.windowId, "string", "the production retained window must be created");
  assert.equal(searchListingRetentionProbe(listing)?.(), true, "the production retention lookup must hold");
  return { ranked: listing.evidenceCandidates, result: events.at(-1).result };
}

test("ordinary reading reaches the late ranked authorised guide passage in one provider request", async (t) => {
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  assert.ok(guide);
  let received;
  const requests = provider(t, (input) => {
    received = input.evidence.find((entry) => entry.url === guide.url && entry.content.includes(witness));
    return received
      ? { intro: "Surnud puitu jäetakse metsa metsatulekahjude vältimiseks.", intro_citations: [received.citation], parts: [] }
      : { intro: "", intro_citations: [], parts: [] };
  });
  const { generateGroundedAnswer } = await import("../server/llm.mjs?ordinary_wide_positive");
  const { ranked, result } = await runJob(generateGroundedAnswer);
  const guideRank = ranked.findIndex(({ id }) => id === guide.id);
  assert.ok(guideRank >= 12 && guideRank < 36, `guide rank: ${guideRank + 1}`);
  assert.ok(requests.length >= 1 && requests.length <= 2, "one attempt plus at most the existing single repair");
  assert.ok(received, "the serialized provider prompt must contain the original page 26 witness");
  assert.ok(received.citation > 3, `expected a citation beyond the legacy three, got ${received.citation}`);
  const rankedGuide = ranked[guideRank];
  assert.equal(received.evidence_scope, rankedGuide.evidenceScope);
  assert.equal(received.locator, rankedGuide.locator);
  const answerText = [result.answer.intro, ...(result.answer.parts || []).map(({ text }) => text)].join(" ");
  assert.ok(!answerText.includes("metsatulekahjude vältimiseks"), JSON.stringify(result.answer));
});

test("a supported guide explanation is published with its own ranked locator", async (t) => {
  const query = "Millist rolli täidab lagupuit metsaökosüsteemis?";
  const intro = "Lagupuit täidab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika.";
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  let received;
  const requests = provider(t, (input) => {
    received = input.evidence.find((entry) => entry.url === guide.url && entry.content.includes(witness));
    return received
      ? { intro, intro_citations: [received.citation], parts: [] }
      : { intro: "", intro_citations: [], parts: [] };
  });
  process.env.LLM_ORCHESTRATION = "direct";
  const { generateGroundedAnswer } = await import("../server/llm.mjs?ordinary_wide_supported");
  const { ranked, result } = await runJob(generateGroundedAnswer, query);
  const rankedGuide = ranked.find(({ id }) => id === guide.id);
  assert.ok(received);
  assert.ok(requests.length >= 1 && requests.length <= 2, "one attempt plus at most the existing single repair");
  assert.equal(received.evidence_scope, rankedGuide.evidenceScope);
  assert.equal(received.locator, rankedGuide.locator);
  assert.equal(result.answer.intro, intro);
  const cited = result.sources.find(({ citation, url }) => result.answer.introCitations.includes(citation) && url === rankedGuide.url);
  assert.equal(cited?.locator, rankedGuide.locator);
});

test("wide reading withholds both expired and changed retained passages", async (t) => {
  const inputs = [];
  const requests = provider(t, (input) => {
    inputs.push(input);
    return { intro: "", intro_citations: [], parts: [] };
  });
  const { generateGroundedAnswer } = await import("../server/llm.mjs?ordinary_wide_permissions");
  const documents = officialServiceCatalogueDocuments();
  const baseline = await runJob(generateGroundedAnswer);
  assert.ok(requests.length >= 1 && requests.length <= 2, "one attempt plus at most the existing single repair");
  const guide = baseline.ranked.find(({ id }) => id === "eu-forest-guide-page-26");
  const first = inputs[0].evidence.find(({ url }) => url === guide.url);
  const second = inputs[0].evidence.find((entry) => entry.url !== guide.url
    && baseline.ranked.some((source) => source.url === entry.url && typeof source._contentHash === "string"));
  assert.ok(first?.content.includes(witness));
  assert.ok(second, "baseline must include another body-hash-bound passage");
  const other = baseline.ranked.find(({ url }) => url === second.url);
  const changedText = `${other.content} Lisatud kontrollimata lause.`;
  globalThis.__wideReadingCatalogue = () => documents.map((source) => {
    if (source.id === guide.id) return { ...source, _evidenceStatusAt: "1970-01-01T00:00:00.000Z" };
    if (source.id === other.id) return { ...source, content: changedText };
    return source;
  });
  await runJob(generateGroundedAnswer);
  assert.ok(requests.length >= 2 && requests.length <= 4, "each job makes one attempt plus at most the existing single repair");
  const secondJobInput = inputs.at(-1);
  assert.ok(!secondJobInput.evidence.some(({ url }) => url === guide.url), "expired passage reached the provider");
  const sameUrl = secondJobInput.evidence.filter(({ url }) => url === other.url).map((entry) => ({
    citation: entry.citation, version: entry.version, original: entry.content.includes(other.content),
    changed: entry.content.includes(changedText), head: entry.content.slice(0, 80),
  }));
  assert.ok(!sameUrl.length, JSON.stringify({ otherId: other.id, sameUrl }));
  assert.ok(!JSON.stringify(secondJobInput).includes(changedText));
});
