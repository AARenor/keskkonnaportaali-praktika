import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { fetchCorpusText } from "../server/corpus_fetch.mjs";

const syncModule = new URL("../server/corpus.mjs", import.meta.url).href;
const successfulHost = "kik.ee";
const failedHost = "www.ilmateenistus.ee";
const incompleteHost = "keskkonnaagentuur.ee";
const capacityHost = "keskkonnaamet.ee";
const officialPage = `https://${successfulHost}/fixture-page`;

function fixtureModule(source) {
  return `data:text/javascript,${encodeURIComponent(source)}`;
}

// Run the actual sync with a closed set of fake inputs and write boundaries.
// A query not used by this fixture cannot reach a database.
const database = fixtureModule(`
  export const retired = [];
  const stale = [
    "https://www.${successfulHost}/old-page", "https://${failedHost}/old-page",
    "https://${incompleteHost}/old-page", "https://${capacityHost}/old-page",
  ];
  export function databaseEnabled() { return true; }
  export function databaseQuery() { throw new Error("Unexpected background query"); }
  export function withDatabaseClient(operation) {
    return operation({ async query(sql, values) {
      if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.includes("INSERT INTO practice_corpus_runs")) return { rows: [{ id: 1 }] };
      if (sql.includes("canonical_url LIKE ANY")) {
        const matching = stale.filter((url) => values[1].some((pattern) => url.startsWith(pattern.slice(0, -1))));
        retired.push(...matching);
        return { rowCount: matching.length };
      }
      if (sql.includes("UPDATE practice_corpus_runs") || sql.includes("pg_advisory_unlock")) return { rowCount: 1 };
      throw new Error("Unexpected fixture query: " + sql);
    } });
  }
`);
const doubles = new Map([
  ["./database.mjs", database],
  ["./corpus_storage.mjs", fixtureModule(`
    export function ensureCorpusSchema() {}
    export function startCorpusIndexBackfill() {}
    export function enforceCorpusRetention() { return { unavailableDeleted: 0, overflowDeleted: 0 }; }
    export function upsertDocuments(_client, documents) {
      const capacityDropped = documents[0]?.url.startsWith("https://${capacityHost}/") ? 1 : 0;
      return { indexed: documents.length - capacityDropped, capacityDropped };
    }
    export function withCorpusCapacityTransaction(_client, operation) { return operation(); }
  `)],
  ["./corpus_hydration.mjs", fixtureModule(`
    export function corpusFailureCounters() { return {}; }
    export function corpusFailureCategory() { return "http-status"; }
    export function addCorpusFailure(counters, category) { counters[category] = (counters[category] || 0) + 1; }
    export function corpusBackfillHydrateLimit() { throw new Error("Unexpected backfill"); }
    export function hydrateCorpusBacklog() { throw new Error("Unexpected backfill"); }
    export function hydrateUrls() { return { hydrated: 0, skipped: 0, errors: 0 }; }
    export const hydratePdfUrls = hydrateUrls;
  `)],
  ["./corpus_ingestion.mjs", fixtureModule(`
    export function seedReviewedCatalogueDocuments() { return { seeded: 0 }; }
    export function shouldRetirePortalCatalog() { return false; }
    export function saveQuerySnapshot() { throw new Error("Unexpected seed query"); }
    export function isRobotsDisallowedCorpusError() { return false; }
  `)],
  ["./corpus_fetch.mjs", fixtureModule(`
    export const OFFICIAL_SITEMAP_SOURCES = [
      { url: "https://${successfulHost}/sitemap.xml" },
      { url: "https://${failedHost}/sitemap.xml" },
      { url: "https://${incompleteHost}/sitemap.xml" },
      { url: "https://${capacityHost}/sitemap.xml" },
    ];
    export function crawlOfficialSitemap(source) {
      const { hostname, origin } = new URL(source.url);
      if (hostname === "${failedHost}") throw new Error("Corpus source returned 503");
      return { pages: 1, complete: hostname !== "${incompleteHost}", documents: [{ url: origin + "/fixture-page" }] };
    }
    export function crawlPortalSitemap() { return { pages: 1, documents: [] }; }
    export function crawlPortalSearch() { throw new Error("Unexpected portal search"); }
    export function wikipediaDocuments() { throw new Error("Unexpected Wikipedia fetch"); }
    export function isRecoverablePortalSearchError() { return false; }
  `)],
]);

test("only complete, fully persisted official sitemaps can retire rows", async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === syncModule && doubles.has(specifier)) {
        return { url: doubles.get(specifier), shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { syncPortalCorpus } = await import(syncModule);
    const { retired } = await import(database);
    const result = await syncPortalCorpus({ includeCatalog: false, includeWikipedia: false, seedQueries: [] });
    assert.equal(result.status, "ready");
    assert.equal(result.details.officialSitemaps[failedHost].category, "http-status");
    assert.equal(result.details.officialSitemaps[successfulHost].discovered, 1);
    assert.equal(result.indexed, 2, "both readable hosts still add their usable pages");
    assert.equal(result.capacityDropped, 1);
    assert.deepEqual(retired, [`https://www.${successfulHost}/old-page`]);
    assert.equal(result.details.unavailableMarked, 1);
  } finally {
    hooks.deregister();
  }
});

for (const status of [403, 404, 410]) {
  test(`HTTP ${status} is not retried and preserves its robots failure metadata`, async () => {
    let calls = 0;
    await assert.rejects(fetchCorpusText(officialPage, {
      retries: 1,
      reportFailureStatus: true,
      requestText: async (url) => {
        calls += 1;
        return { status, url, headers: {}, body: "" };
      },
    }), { status, finalUrl: officialPage });
    assert.equal(calls, 1);
  });
}

for (const [status, retryAfter] of [[429, "120"], [503, "Thu, 01 Jan 2099 00:00:00 GMT"]]) {
  test(`HTTP ${status} with Retry-After returns without a second request`, async () => {
    let calls = 0;
    await assert.rejects(fetchCorpusText(officialPage, {
      retries: 1,
      requestText: async (url) => {
        calls += 1;
        return { status, url, headers: { "retry-after": retryAfter }, body: "" };
      },
    }), { message: `Corpus source returned ${status}` });
    assert.equal(calls, 1);
  });
}

test("HTTP 503 without Retry-After can recover within the existing retry count", async () => {
  let calls = 0;
  const result = await fetchCorpusText(officialPage, {
    retries: 1,
    requestText: async (url) => {
      calls += 1;
      return calls === 1
        ? { status: 503, url, headers: {}, body: "" }
        : { status: 200, url, headers: { "content-type": "text/html" }, body: "Recovered page" };
    },
  });
  assert.equal(result.text, "Recovered page");
  assert.equal(calls, 2);
});

test("a robots refusal still stops without using the remaining fetch attempts", async () => {
  let calls = 0;
  const refusal = Object.assign(new Error("Robots fixture refusal"), { code: "CORPUS_ROBOTS_DISALLOWED" });
  await assert.rejects(fetchCorpusText(officialPage, {
    retries: 1,
    requestText: async () => {
      calls += 1;
      throw refusal;
    },
  }), refusal);
  assert.equal(calls, 1);
});
