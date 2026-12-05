import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const syncModule = new URL("../server/corpus.mjs", import.meta.url).href;
const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const doubles = new Map([
  ["./database.mjs", moduleUrl(`
    export function databaseEnabled() { return true; }
    export function databaseQuery() { throw new Error('Unexpected query'); }
    export function withDatabaseClient(fn) { return fn({ async query(sql, values) {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }] };
      if (sql.includes('INSERT INTO practice_corpus_runs')) return { rows: [{ id: 1 }] };
      if (sql.includes('UPDATE practice_corpus_documents')) {
        throw new Error('Portal retirement must not run for discovery-only feeds');
      }
      if (sql.includes('UPDATE practice_corpus_runs') || sql.includes('pg_advisory_unlock')) return { rowCount: 1 };
      throw new Error('Unexpected query');
    } }); }
  `)],
  ["./corpus_storage.mjs", moduleUrl(`
    export function ensureCorpusSchema() {}
    export function startCorpusIndexBackfill() {}
    export function enforceCorpusRetention() { return { unavailableDeleted: 0, overflowDeleted: 0 }; }
    export function withCorpusCapacityTransaction(_client, fn) { return fn(); }
    export function upsertDocuments(_client, docs) {
      const source = docs[0]?.source || (docs[0]?.sourceKey === 'portal-sitemap' ? 'sitemap' : undefined);
      if (globalThis.portalFixture.writeError && globalThis.portalFixture.writeError === source) throw new Error('fixture write error');
      const dropped = globalThis.portalFixture.drop && globalThis.portalFixture.drop === source ? 1 : 0;
      const short = globalThis.portalFixture.shortWrite && globalThis.portalFixture.shortWrite === source ? 1 : 0;
      return { indexed: docs.length - dropped - short, capacityDropped: dropped };
    }
  `)],
  ["./corpus_hydration.mjs", moduleUrl(`
    export function corpusFailureCounters() { return {}; }
    export function corpusFailureCategory() { return 'http-status'; }
    export function addCorpusFailure(counters, category) { counters[category] = (counters[category] || 0) + 1; }
    export function corpusBackfillHydrateLimit() { return 0; }
    export function hydrateCorpusBacklog() { throw new Error('Unexpected backfill'); }
    export function hydrateUrls() { return { hydrated: 0, skipped: 0, errors: 0 }; }
    export const hydratePdfUrls = hydrateUrls;
  `)],
  ["./corpus_ingestion.mjs", moduleUrl(`
    export function seedReviewedCatalogueDocuments() { return { seeded: 0 }; }
    export function saveQuerySnapshot() { throw new Error('Unexpected query'); }
    export function isRobotsDisallowedCorpusError() { return false; }
  `)],
  ["./corpus_fetch.mjs", moduleUrl(`
    export const OFFICIAL_SITEMAP_SOURCES = [];
    export function crawlOfficialSitemap() { throw new Error('Unexpected official crawl'); }
    export function wikipediaDocuments() { throw new Error('Unexpected Wikipedia crawl'); }
    export function isRecoverablePortalSearchError() { return true; }
    export function crawlPortalSitemap() {
      if (globalThis.portalFixture.realSitemap) return globalThis.portalFixture.realSitemap();
      if (globalThis.portalFixture.sitemapError) throw new Error('fixture fetch error');
      return { pages: 1, complete: globalThis.portalFixture.sitemapComplete, documents: [{ url: 'https://keskkonnaportaal.ee/sitemap', source: 'sitemap' }] };
    }
    export async function crawlPortalSearch(_query, onDocuments) {
      if (globalThis.portalFixture.catalogError) throw new Error('fixture fetch error');
      await onDocuments([{ url: 'https://keskkonnaportaal.ee/catalog', source: 'catalog' }], 0);
      return { total: 51, pages: 2, repeatedPages: globalThis.portalFixture.repeatedPages || 0, complete: globalThis.portalFixture.catalogComplete, orderedUrls: ['https://keskkonnaportaal.ee/catalog'] };
    }
  `)],
]);

const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === syncModule && doubles.has(specifier)) return { url: doubles.get(specifier), shortCircuit: true };
  return nextResolve(specifier, context);
} });
const { syncPortalCorpus } = await import(syncModule);
hooks.deregister();

async function run(options = {}) {
  globalThis.portalFixture = { retired: [], ...options };
  const result = await syncPortalCorpus({ includeWikipedia: false, seedQueries: [], pdfHydrateLimit: 0 });
  return { result, retired: globalThis.portalFixture.retired };
}

test("unproven portal crawls keep all old rows while preserving partial writes", async () => {
  const { result, retired } = await run({ repeatedPages: 1 });
  assert.deepEqual(retired, []);
  assert.equal(result.indexed, 2);
  assert.equal(result.details.catalogRepeatedPages, 1);
  assert.equal(result.details.portalRetirement.catalog.reason, 'unproven-search-coverage');
});

test("even purportedly complete feeds cannot retire unrelated portal rows", async () => {
  const { retired } = await run({ sitemapComplete: true, catalogComplete: true });
  assert.deepEqual(retired, []);
});

test("failures and incomplete writes never retire their affected source", async () => {
  for (const options of [
    { sitemapError: true, catalogComplete: true },
    { writeError: 'sitemap', catalogComplete: true },
    { sitemapComplete: true, catalogComplete: true, shortWrite: 'sitemap' },
    { sitemapComplete: true, catalogComplete: true, drop: 'sitemap' },
    { sitemapComplete: true, catalogError: true },
    { sitemapComplete: true, catalogComplete: true, repeatedPages: 1 },
    { sitemapComplete: true, catalogComplete: true, shortWrite: 'catalog' },
    { sitemapComplete: true, catalogComplete: true, drop: 'catalog' },
  ]) {
    const { retired } = await run(options);
    assert.deepEqual(retired, []);
  }
});

test("the real catalogue reader does not prove completeness after a repeated page", async () => {
  const fetchModule = new URL("../server/corpus_fetch.mjs?portal-retirement-fixture", import.meta.url).href;
  const transport = moduleUrl(`
    export function validateApprovedPublicHttpsUrl(url) { return new URL(url); }
    export function requestApprovedPublicHttpsText(url) {
      const body = globalThis.portalRoutes.get(url);
      if (body === undefined) throw new Error('Unexpected fixture request');
      return { status: 200, url, headers: {}, body };
    }
  `);
  const fixtureHooks = registerHooks({ resolve(specifier, context, nextResolve) {
    if (context.parentURL === fetchModule && specifier === "./public-https.mjs") {
      return { url: transport, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  } });
  try {
    const { crawlPortalSearch, crawlPortalSitemap } = await import(fetchModule);
    const card = '<main>Tulemused otsingule (51)<div class="search-results__item-wrap"><div class="search-results__item"><a href="/et/new" class="search-results__title">New</a></div></div></main>';
    globalThis.portalRoutes = new Map([
      ["https://keskkonnaportaal.ee/robots.txt", "User-agent: *\nAllow: /\n"],
      ["https://keskkonnaportaal.ee/et/search?items_per_page=50", card],
      ["https://keskkonnaportaal.ee/et/search?items_per_page=50&page=1", card],
    ]);
    const result = await crawlPortalSearch("", async () => {}, { delayMs: 0, retryDelayMs: 0 });
    assert.equal(result.total, 51);
    assert.equal(result.repeatedPages, 1);
    assert.equal(result.distinctUrls.length, 1);
    assert.equal(result.complete, false);
    globalThis.portalRoutes.set("https://keskkonnaportaal.ee/et/sitemap.xml?page=1",
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://keskkonnaportaal.ee/et/page</loc></url></urlset>');
    const sitemap = await crawlPortalSitemap({ delayMs: 0 });
    assert.equal(sitemap.documents.length, 1);
    assert.equal(sitemap.complete, false);
    const sync = await run({ realSitemap: () => crawlPortalSitemap({ delayMs: 0 }) });
    assert.deepEqual(sync.retired, []);
    assert.equal(sync.result.details.portalRetirement.sitemap.reason, "unproven-pagination");
    assert.equal(sync.result.details.portalRetirement.sitemap.indexed, 1);
  } finally {
    fixtureHooks.deregister();
    delete globalThis.portalRoutes;
  }
});
