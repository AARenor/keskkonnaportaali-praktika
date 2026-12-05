import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import test from "node:test";
import {
  buildAnyPrefixTsQuery,
  buildPrefixTsQuery,
  summarizeUrlOccurrences,
} from "../server/corpus_query.mjs";
import {
  backfillCorpusSourceIdentity,
  limitCorpusDocumentsByAggregateCapacity,
  planCorpusDocumentAdmission,
  CORPUS_OVERFLOW_DELETE_SQL,
  OFFICIAL_DISCOVERY_DELETE_SQL,
  OFFICIAL_DISCOVERY_RETENTION_HOURS,
  OFFICIAL_DISCOVERY_RETIRE_SQL,
  PORTAL_UNAVAILABLE_DELETE_SQL,
} from "../server/corpus_storage.mjs";
import {
  CORPUS_FAILURE_CATEGORIES,
  corpusFailureCategory,
  corpusFailureCounters,
  addCorpusFailure,
  corpusPdfHydrationCandidates,
  persistHydratedCorpusDocument,
} from "../server/corpus_hydration.mjs";
import { fetchCorpusText } from "../server/corpus_fetch.mjs";
import {
  limitOfficialDiscoveryDocuments,
  normalizeOfficialDiscoveryDocuments,
  reviewedCatalogueCorpusRecords,
  shouldRetirePortalCatalog,
} from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import {
  deduplicateCorpusDocuments,
  extractReadablePage,
  hydrationResourceMatches,
  isApprovedCorpusRedirect,
  pageRobotsPolicy,
  parseOfficialSitemapDocument,
  parsePortalReportedTotal,
  parsePortalSearchPage,
  parsePortalSitemap,
  parsePortalSitemapPage,
  parseRobotsTxt,
  robotsAllowsUrl,
} from "../server/corpus_document_parsing.mjs";
import { deduplicateResults } from "../server/retrieval_deduplication.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { sourceEvidenceEligibility } from "../server/source-registry.mjs";
import * as corpus from "../server/corpus_hydration.mjs";
import { SOURCE_IDENTITY_VERSION, sourceResourceKey, sourceWitnessKey } from "../server/source-identity.mjs";

test("full corpus hydration includes sitemap-only pages but excludes files and external hosts", () => {
  assert.equal(typeof corpus.corpusHydrationCandidates, "function");
  assert.deepEqual(corpus.corpusHydrationCandidates([
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaportaal.ee/et/sitemap-only-seire",
    "https://keskkonnaportaal.ee/sites/default/files/aruanne.pdf",
    "https://keskkonnaportaal.ee/sites/default/files/andmed.xlsx",
    "https://example.test/leht",
    "http://keskkonnaportaal.ee/et/mets",
    "https://user:password@keskkonnaportaal.ee/et/mets",
  ]), ["https://keskkonnaportaal.ee/et/mets", "https://keskkonnaportaal.ee/et/sitemap-only-seire"]);
});

test("portal hydration preserves source dates and publisher without treating retrieval or prose dates as updates", () => {
  const page = extractReadablePage(`<main><h1>Puidubilanss</h1>
    <div class="publication-date-author"><span class="card-item__author">Andis välja <a>Keskkonnaagentuur</a></span>
    <span class="card-item__date">Avaldatud: 15.12.2021 / Uuendatud: 01.10.2026</span></div>
    <article><p>Puiduallikad ja kasutamine 2023. aastal.</p></article></main>`, "https://keskkonnaportaal.ee/et/puidubilanss");
  assert.equal(page.publishedAt, "2021-12-15");
  assert.equal(page.updatedAt, "2026-10-01");
  assert.equal(page.organization, "Keskkonnaagentuur");
  const missing = extractReadablePage(`<main><h1>Seire</h1><article><p>Aruanne uuendatud: 31.02.2026. Üritus 01.10.2026.</p></article></main>`, "https://keskkonnaportaal.ee/et/seire");
  assert.equal(missing.updatedAt, null);
  assert.equal(missing.publishedAt, null);
});

test("portal article extraction separates navigation and source metadata from claim passages", () => {
  const page = extractReadablePage(`<main><article><h1>Kuuse-kooreürask</h1>
    <div class="share_socials"><span>Jaga</span></div>
    <span class="card-item__label--type">Publikatsioonid</span>
    <div class="kem-page__field-kem-topic">Keskkonnaseire Mets</div>
    <div class="publication-date-author"><span class="card-item__author">Andis välja <a>Kliimaministeerium</a></span>
      <span class="card-item__date">Avaldatud: 19.04.2024 / Uuendatud: 27.05.2025</span></div>
    <p>Kuuse-kooreürask toitub koore niineosast ja põhjustab kuuskede kuivamist.</p>
    <p>Seotud juhendmaterjal: kahjustuse tuvastamine.</p></article></main>`, "https://keskkonnaportaal.ee/et/urask");
  assert.equal(page.organization, "Kliimaministeerium");
  assert.equal(page.publishedAt, "2024-04-19");
  assert.equal(page.updatedAt, "2025-05-27");
  assert.doesNotMatch(page.content, /Jaga|Publikatsioonid|Keskkonnaseire|Andis välja|Avaldatud|Uuendatud/u);
  assert.match(page.content, /niineosast[\s\S]*Seotud juhendmaterjal/u);
});

test("news without its own body cannot hydrate related cards or comment UI as factual evidence", () => {
  const related = `<section class="card-column-front"><h2>Samal teemal</h2><article class="kem-news--kem-content-page-block"><div class="field--name-field-kem-introduction">Kõrvalartikli pikk väide metsamaa, lindude ja kaitsealade kohta.</div></article></section>`;
  const comments = `<div class="card-item__info-wrap"><button class="card-item__button">Kommenteeri või avalda arvamust</button><div class="form-wrap"><form id="comment-form">Lisa kommentaar</form></div></div>`;
  const empty = extractReadablePage(`<main><h1>Juurepess</h1><article class="kem-news--full"><div class="card-item__info-wrapper">Keskkonnaagentuur | 15.01.2025</div>${comments}${related}<section class="rating-card-section">Palun hinnake</section></article></main>`, "https://keskkonnaportaal.ee/et/uudised/juurepess");
  assert.equal(empty.content, "");
  const own = "Juurepess kahjustab puude juuri. Käesolev väide pärineb artikli enda tekstist.";
  const article = extractReadablePage(`<main><h1>Juurepess</h1><article class="kem-news--full"><div class="field--name-body">${own}</div>${comments}${related}</article></main>`, "https://keskkonnaportaal.ee/et/uudised/juurepess");
  assert.equal(article.content, own);
});

test("comment controls sharing the article wrapper cannot delete the actual rich-text body", () => {
  const own = "Keskkonnaportaali kaardikiht annab ülevaate vee-ettevõtete teeninduspiirkondadest ja veeteenustest.";
  const html = `<main><h1>Veeteenused</h1><article><div class="card-item__info-wrap"><div class="field--name-field-kem-rich-text"><p>${own}</p></div><button class="card-item__button">Kommenteeri või avalda arvamust</button><div class="form-wrap"><form id="comment-form">Lisa kommentaar</form></div></div></article></main>`;
  assert.equal(extractReadablePage(html, "https://keskkonnaportaal.ee/et/uudised/veeteenused").content, own);
});

test("old news scaffold bodies stay route-only until clean hydration replaces them", () => {
  const row = { id: 123, title: "Juurepess", source_key: "official-page-hydration", canonical_url: "https://keskkonnaportaal.ee/et/uudised/juurepess", source_tier: "official", content_hash: "a".repeat(64), fetched_at: new Date().toISOString(), metadata: { hydrated: true, source_kind: "official-page-hydration" }, content: "Kommenteeri või avalda arvamust Lisa kommentaar Samal teemal Vaata kõiki Kõrvalartikli väide metsamaa ja liikide kohta.", summary: "Kommenteeri või avalda arvamust" };
  const item = publicSearchItem(row, true);
  assert.equal(item._answerEvidenceEligible, false);
  assert.equal(item.evidencePolicy, "route-only");
  assert.equal(item.content, "");
  assert.equal(item.summary, "");
});

test("public corpus source exposes only explicit page update provenance, never sitemap or fetch time", () => {
  const row = { id: 1, source_key: "official-page-hydration", canonical_url: "https://keskkonnaportaal.ee/et/puidubilanss", title: "Puidubilanss", published_label: "15.12.2021", source_tier: "official", fetched_at: "2026-10-02T12:00:00Z", modified_at: "2026-10-02T10:00:00Z", metadata: { source_updated_at: "2026-10-01" } };
  assert.equal(publicSearchItem(row).updated, "01.10.2026");
  assert.equal(publicSearchItem({ ...row, metadata: {} }).updated, undefined);
  assert.equal(publicSearchItem({ ...row, metadata: { source_updated_at: "2026-02-31" } }).updated, undefined);
});

test("live discovery carries a private finite availability deadline", () => {
  const seen = "2026-10-02T12:00:00.000Z";
  const row = {
    id: 8, source_key: "official-live-search", canonical_url: "https://keskkonnaportaal.ee/et/mets",
    title: "Mets", source_tier: "official", last_seen_at: seen, metadata: {},
  };
  const item = publicSearchItem(row);
  assert.equal(item._corpusAvailableUntil, Date.parse(seen) + OFFICIAL_DISCOVERY_RETENTION_HOURS * 3_600_000);
  assert.equal(publicSearchItem({ ...row, last_seen_at: null })._corpusAvailableUntil, 0);
  assert.equal(Object.hasOwn(publicSearchItem({ ...row, source_key: "portal-catalog" }), "_corpusAvailableUntil"), false);
  assert.equal(Object.hasOwn(publicSearchListing({ items: [item] }).items[0], "_corpusAvailableUntil"), false);
});

function mockCorpusHttpsRequest(responses, calls = []) {
  return (url, options, callback) => {
    const request = new EventEmitter();
    let response;
    request.end = () => queueMicrotask(() => {
      const spec = responses.shift();
      calls.push({ url: url.toString(), options });
      response = spec.stream || Readable.from(spec.chunks || [spec.body || ""]);
      response.statusCode = spec.status;
      response.headers = spec.headers || {};
      callback(response);
    });
    request.destroy = (error) => {
      response?.destroy();
      if (error) queueMicrotask(() => request.emit("error", error));
    };
    return request;
  };
}

test("live discovery persistence has explicit retirement and deletion bounds", () => {
  assert.match(OFFICIAL_DISCOVERY_RETIRE_SQL, /source_key = 'official-live-search'/u);
  assert.match(OFFICIAL_DISCOVERY_RETIRE_SQL, /is_available = FALSE/u);
  assert.match(OFFICIAL_DISCOVERY_RETIRE_SQL, /make_interval\(hours => \$1\)/u);
  assert.match(OFFICIAL_DISCOVERY_DELETE_SQL, /DELETE FROM practice_corpus_documents/u);
  assert.match(OFFICIAL_DISCOVERY_DELETE_SQL, /source_key = 'official-live-search'/u);
  assert.match(PORTAL_UNAVAILABLE_DELETE_SQL, /is_available = FALSE/u);
  assert.match(PORTAL_UNAVAILABLE_DELETE_SQL, /portal-sitemap/u);
  assert.match(PORTAL_UNAVAILABLE_DELETE_SQL, /make_interval\(hours => \$1\)/u);
  assert.match(CORPUS_OVERFLOW_DELETE_SQL, /FROM practice_corpus_capacity/u);
  assert.doesNotMatch(CORPUS_OVERFLOW_DELETE_SQL, /GREATEST\(COUNT\(\*\)/u);
  assert.doesNotMatch(CORPUS_OVERFLOW_DELETE_SQL, /GREATEST\(COALESCE\(SUM\(pg_column_size/u);

});

test("live discovery row admission preserves existing URLs and caps new rows", () => {
  const documents = [
    { url: "https://example.test/new-a" },
    { url: "https://example.test/existing" },
    { url: "https://example.test/new-b" },
  ];
  assert.deepEqual(limitOfficialDiscoveryDocuments(
    documents,
    ["https://example.test/existing"],
    2,
    3,
  ).map((item) => item.url), [
    "https://example.test/new-a",
    "https://example.test/existing",
  ]);
  assert.deepEqual(limitOfficialDiscoveryDocuments(
    documents,
    ["https://example.test/existing"],
    3,
    3,
  ).map((item) => item.url), ["https://example.test/existing"]);
});

test("discovery compares stable resource keys without replacing approved transport URLs", () => {
  const original = "https://keskkonnaagentuur.ee/teema?b=2&utm_source=live&a=1#section";
  const reordered = "https://keskkonnaagentuur.ee/teema?a=1&b=2";
  const first = normalizeOfficialDiscoveryDocuments([{ url: original, title: "Esimene" }]);
  const second = normalizeOfficialDiscoveryDocuments([{ url: reordered, title: "Teine" }]);
  assert.equal(first[0].url, original.split("#")[0]);
  assert.equal(first[0].metadata.sourceResourceKey, second[0].metadata.sourceResourceKey);
  assert.equal(first[0].metadata.sourceIdentityVersion, SOURCE_IDENTITY_VERSION);
  assert.notEqual(first[0].externalId, second[0].externalId);
  // Existing canonical_url uniqueness remains URL-specific; shared identity
  // does not merge stored documents or rewrite strict fetch targets.
  assert.equal(normalizeOfficialDiscoveryDocuments([
    { url: original, title: "Esimene" },
    { url: reordered, title: "Teine" },
  ]).length, 2);
  assert.deepEqual(normalizeOfficialDiscoveryDocuments([
    { url: "http://keskkonnaagentuur.ee/teema", title: "Keelatud transport" },
  ]), []);
  const repeats = normalizeOfficialDiscoveryDocuments([
    { url: "https://keskkonnaagentuur.ee/teema?a=1&a=2", title: "Esimene järjekord" },
    { url: "https://keskkonnaagentuur.ee/teema?a=2&a=1", title: "Teine järjekord" },
  ]);
  assert.notEqual(repeats[0].metadata.sourceResourceKey, repeats[1].metadata.sourceResourceKey);
  assert.deepEqual(repeats.map((document) => document.url), [
    "https://keskkonnaagentuur.ee/teema?a=1&a=2",
    "https://keskkonnaagentuur.ee/teema?a=2&a=1",
  ]);
  const pdfPages = normalizeOfficialDiscoveryDocuments([
    { url: "https://keskkonnaportaal.ee/report.pdf#page=22", title: "Lehekülg 22" },
    { url: "https://keskkonnaportaal.ee/report.pdf#page=35", title: "Lehekülg 35" },
  ]);
  assert.deepEqual(pdfPages.map((document) => document.url), [
    "https://keskkonnaportaal.ee/report.pdf#page=22",
    "https://keskkonnaportaal.ee/report.pdf#page=35",
  ]);
  assert.equal(pdfPages[0].metadata.sourceResourceKey, pdfPages[1].metadata.sourceResourceKey);
});

test("aggregate corpus admission includes available rows, bytes and existing updates", () => {
  const documents = [
    { url: "https://example.test/new-a", content: "a" },
    { url: "https://example.test/existing", content: "b" },
    { url: "https://example.test/new-b", content: "c" },
  ];
  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    documents,
    ["https://example.test/existing"],
    2,
    0,
    3,
    100_000,
  ).map((item) => item.url), [
    "https://example.test/new-a",
    "https://example.test/existing",
  ]);
  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    documents,
    ["https://example.test/existing"],
    3,
    0,
    3,
    100_000,
  ).map((item) => item.url), ["https://example.test/existing"]);
  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    documents,
    ["https://example.test/existing"],
    0,
    95_000,
    3,
    100_000,
  ), []);
});

test("aggregate corpus admission charges existing rows only for conservative positive growth", () => {
  const existing = { url: "https://example.test/existing", content: "replacement" };
  const newDocument = { url: "https://example.test/new", content: "new" };
  const estimatedExistingBytes = Buffer.byteLength(JSON.stringify(existing), "utf8") + 8_192;
  const oldBytes = 1_000;
  const positiveDelta = estimatedExistingBytes - oldBytes;

  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    [existing, newDocument],
    [{ canonical_url: existing.url, existing_bytes: estimatedExistingBytes }],
    1,
    100_000,
    2,
    100_000,
  ).map((item) => item.url), [existing.url]);

  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    [existing],
    [{ canonical_url: existing.url, existing_bytes: oldBytes }],
    1,
    100_000 - positiveDelta,
    2,
    100_000,
  ).map((item) => item.url), [existing.url]);

  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    [existing],
    [{ canonical_url: existing.url, existing_bytes: oldBytes }],
    1,
    100_001 - positiveDelta,
    2,
    100_000,
  ), []);

  assert.deepEqual(limitCorpusDocumentsByAggregateCapacity(
    [existing],
    [existing.url],
    1,
    100_000,
    2,
    100_000,
  ), []);
});

test("capacity rejection preserves only existing document liveness", () => {
  const existingUrl = "https://example.test/existing";
  const plan = planCorpusDocumentAdmission(
    [
      { url: existingUrl, content: "replacement" },
      { url: "https://example.test/new", content: "new" },
    ],
    [{ canonical_url: existingUrl, existing_bytes: 0 }],
    1,
    100_000,
    2,
    100_000,
  );
  assert.deepEqual(plan.admittedDocuments, []);
  assert.deepEqual(plan.livenessOnlyUrls, [existingUrl]);
  assert.equal(plan.capacityDropped, 2);
});

test("authoritative portal retirement is suppressed only by truncated portal discovery", () => {
  assert.equal(shouldRetirePortalCatalog({ includeCatalog: true }), true);
  assert.equal(shouldRetirePortalCatalog({
    includeCatalog: true,
    authoritativeCapacityDropped: 1,
  }), false);
  assert.equal(shouldRetirePortalCatalog({
    includeCatalog: false,
    authoritativeCapacityDropped: 0,
  }), false);
  assert.equal(shouldRetirePortalCatalog({
    includeCatalog: true,
    catalogSkipped: true,
    authoritativeCapacityDropped: 0,
  }), false);
});

test("hydration commits only when the locked post-update capacity counter stays below the byte ceiling", async () => {
  const run = async (totalBytes) => {
    const calls = [];
    const client = {
      async query(sql) {
        const text = String(sql).trim();
        calls.push(text);
        if (text.startsWith("SELECT document.source_key")) {
          return { rowCount: 1, rows: [{
            source_key: "official-page-hydration", metadata: {}, body_index_allowed: false,
            is_available: true, has_copy: true, policy_valid: false,
          }] };
        }
        if (text.startsWith("UPDATE practice_corpus_documents")) {
          return { rowCount: 1, rows: [{ id: 1, next_policy: null, next_policy_valid: false }] };
        }
        if (text.startsWith("SELECT row_count, total_bytes, version")) {
          return { rows: [{ row_count: "1", total_bytes: String(totalBytes), version: 1 }] };
        }
        return { rowCount: 0, rows: [] };
      },
    };
    const persisted = await persistHydratedCorpusDocument(client, {
      url: "https://keskkonnaportaal.ee/et/test",
      title: "Test",
      content: "Sisuline ametlik lehekülg.",
      contentHash: "a".repeat(64),
      metadata: JSON.stringify({ hydrated: true }),
      runId: 1,
    }, { maximumBytes: 1_000 });
    return { calls, persisted };
  };

  const accepted = await run(1_000);
  assert.equal(accepted.persisted, true);
  assert.equal(accepted.calls.at(-1), "COMMIT");
  assert.ok(accepted.calls.findIndex((sql) => sql.includes("practice-corpus-retention-capacity"))
    < accepted.calls.findIndex((sql) => sql.startsWith("UPDATE practice_corpus_documents")));
  assert.ok(accepted.calls.findIndex((sql) => sql.includes("FOR UPDATE"))
    < accepted.calls.findIndex((sql) => sql.startsWith("UPDATE practice_corpus_documents")));

  const rejected = await run(1_001);
  assert.equal(rejected.persisted, false);
  assert.equal(rejected.calls.at(-1), "ROLLBACK");
  assert.equal(rejected.calls.includes("COMMIT"), false);
});

test("duplicate URLs are merged before a PostgreSQL upsert batch", () => {
  const documents = deduplicateCorpusDocuments([
    {
      url: "https://keskkonnaportaal.ee/et/mets",
      title: "Mets",
      summary: "",
      organization: null,
      publishedLabel: null,
      topics: ["Mets"],
      quality: 1,
      metadata: { placeholder: true },
    },
    {
      url: "https://keskkonnaportaal.ee/et/mets",
      title: "Metsa ülevaade",
      summary: "Sisuline kokkuvõte.",
      topics: ["Seire"],
      quality: 3,
      metadata: { placeholder: false },
    },
  ]);
  assert.equal(documents.length, 1);
  assert.equal(documents[0].title, "Metsa ülevaade");
  assert.equal(documents[0].summary, "Sisuline kokkuvõte.");
  assert.deepEqual(documents[0].topics, ["Mets", "Seire"]);
  assert.equal(documents[0].metadata.placeholder, false);
  assert.notEqual(documents[0].organization, "null");
  assert.notEqual(documents[0].publishedLabel, "null");
});

test("one source identity is written once even when URLs differ", () => {
  const documents = deduplicateCorpusDocuments([
    {
      externalId: "stable-identity",
      sourceKey: "official-sitemap",
      url: "https://keskkonnaagentuur.ee/uudised/esimene",
      title: "Lühem kirje",
      content: "Lühike sisu.",
      quality: 2,
      topics: ["mets"],
    },
    {
      externalId: "stable-identity",
      sourceKey: "official-sitemap",
      url: "https://keskkonnaagentuur.ee/uudised/teine",
      title: "Pikem kirje",
      content: "Pikem ja täielikum sisu.",
      quality: 3,
      topics: ["seire"],
    },
  ]);
  assert.equal(documents.length, 1);
  assert.equal(documents[0].url, "https://keskkonnaagentuur.ee/uudised/teine");
  assert.equal(documents[0].title, "Pikem kirje");
  assert.deepEqual(documents[0].topics, ["mets", "seire"]);
});

test("federated snippets can never replace a non-live page body or its provenance", () => {
  const url = "https://keskkonnaportaal.ee/et/vesi/provenance";
  const hydrated = {
    sourceKey: "portal-catalog",
    url,
    title: "Hüdreeritud leht",
    summary: "Ametliku lehe kokkuvõte.",
    content: "OFFICIAL_PAGE_BODY kontrollitud lehesisu.",
    topics: ["lehe teema"],
    sourceTier: "official",
    quality: 2,
    metadata: { source_kind: "portal-catalog", hydrated: true },
  };
  const live = {
    sourceKey: "official-live-search",
    url,
    title: "LIVE_INDEX_TITLE",
    summary: "LIVE_INDEX_SUMMARY",
    content: `LIVE_INDEX_BODY ${"otsinguindeksi tekst ".repeat(50)}`,
    topics: ["LIVE_INDEX_TOPIC"],
    sourceTier: "reviewed",
    quality: 5,
    metadata: { source_kind: "official-live-search", injected: true },
  };
  const left = deduplicateCorpusDocuments([hydrated, live])[0];
  const right = deduplicateCorpusDocuments([live, hydrated])[0];
  for (const merged of [left, right]) {
    assert.equal(merged.sourceKey, "portal-catalog");
    assert.equal(merged.title, "Hüdreeritud leht");
    assert.equal(merged.summary, "Ametliku lehe kokkuvõte.");
    assert.equal(merged.content, "OFFICIAL_PAGE_BODY kontrollitud lehesisu.");
    assert.deepEqual(merged.topics, ["lehe teema"]);
    assert.equal(merged.sourceTier, "official");
    const { sourceResourceKey: resourceKey, sourceIdentityVersion, ...historicMetadata } = merged.metadata;
    assert.deepEqual(historicMetadata, { source_kind: "portal-catalog", hydrated: true });
    assert.equal(resourceKey, sourceResourceKey(url));
    assert.equal(sourceIdentityVersion, SOURCE_IDENTITY_VERSION);
    assert.doesNotMatch(JSON.stringify(merged), /LIVE_INDEX/u);
  }
  assert.deepEqual(left, right);

  const emptyNonLive = {
    ...hydrated,
    summary: "",
    content: "",
    topics: [],
    metadata: { source_kind: "portal-sitemap" },
  };
  for (const order of [[emptyNonLive, live], [live, emptyNonLive]]) {
    const merged = deduplicateCorpusDocuments(order)[0];
    assert.equal(merged.sourceKey, "portal-catalog");
    assert.equal(merged.content, "");
    assert.equal(merged.summary, "");
    const { sourceResourceKey: resourceKey, sourceIdentityVersion, ...historicMetadata } = merged.metadata;
    assert.deepEqual(historicMetadata, { source_kind: "portal-sitemap" });
    assert.equal(resourceKey, sourceResourceKey(url));
    assert.equal(sourceIdentityVersion, SOURCE_IDENTITY_VERSION);
  }
});

test("only an atomically validated corpus hydration row becomes answer evidence", () => {
  const base = {
    id: 7,
    source_key: "portal-catalog",
    canonical_url: "https://keskkonnaportaal.ee/et/kontrollitud-leht",
    title: "Kontrollitud leht",
    summary: "Ametlik kokkuvõte",
    content: "Kontrollitud ametliku lehe tõendikeha. ".repeat(4),
    organization: "Keskkonnaportaal",
    category: "Artikkel",
    published_at: "2026-08-19",
    published_label: "19.08.2026",
    topics: ["keskkond"],
    source_tier: "official",
    content_hash: "a".repeat(64),
    fetched_at: "2026-08-20T12:00:00Z",
    metadata: {},
  };
  for (const row of [
    base,
    { ...base, source_key: "portal-sitemap" },
    { ...base, source_key: "official-live-search" },
    { ...base, source_key: "official-page-hydration", metadata: { hydrated: true } },
    { ...base, source_key: "official-page-hydration", content_hash: "invalid", metadata: { hydrated: true, source_kind: "official-page-hydration" } },
    ...[base.fetched_at,"2026-08-21T12:00:00Z","invalid"].map((attempt) => ({...base,source_key:"official-page-hydration",metadata:{hydrated:true,source_kind:"official-page-hydration",hydration_attempted_at:attempt}})),
  ]) {
    const item = publicSearchItem(row, true);
    assert.equal(item.evidencePolicy, "route-only");
    assert.equal(item._answerEvidenceEligible, false);
    assert.equal(sourceEvidenceEligibility(item).eligible, false);
  }
  // A hydrated row without a stored source policy is route-only now: the old
  // assertion that such a body was "versioned" pinned the wiring this change
  // replaces. The permitting cases live in tests/corpus_source_policy.test.mjs.
});

test("reviewed catalogue seeding covers the supplied legal and terminology sources without duplicate URLs", () => {
  const records = reviewedCatalogueCorpusRecords();
  assert.ok(records.length >= 50, `expected a broad reviewed catalogue, got ${records.length}`);
  const urls = records.map((record) => record.canonical_url);
  assert.equal(new Set(urls).size, urls.length);
  for (const id of ["forest-law", "forest-management-rules", "forest-management-guide", "fao-fra-terms-2025", "metsandusteatmik"]) {
    const record = records.find((row) => row.external_id.startsWith(`reviewed:${id}:`));
    assert.ok(record, id);
    assert.equal(record.source_key, "reviewed-catalogue-source");
    assert.equal(record.source_tier, "official");
    assert.equal(record.metadata.source_kind, "reviewed-catalogue");
    assert.equal(record.metadata.hydrated, true);
    assert.equal(record.metadata.evidence_policy, "versioned");
    assert.match(record.content_hash, /^[a-f0-9]{64}$/u);
  }
});

test("reviewed catalogue rows are citable while crawled catalogue rows stay route-only", () => {
  const seeds = reviewedCatalogueCorpusRecords();
  const source = seeds.find(({ metadata }) => metadata.catalogue_id === "forest-management-guide");
  assert.ok(source);
  const now = Date.parse(source.metadata.reviewed_at);
  const row = {
    ...source,
    id: "901",
    published_at: new Date(source.published_at),
    fetched_at: new Date(now),
  };
  const item = publicSearchItem(row, true);
  assert.equal(item.retrieval, "reviewed-catalogue-source");
  assert.equal(item.evidencePolicy, "versioned");
  assert.equal(item._answerEvidenceEligible, true);
  assert.equal(item._evidenceVersion, row.content_hash);
  assert.equal(item._evidenceStatusAt, source.metadata.reviewed_at);
  assert.equal(sourceEvidenceEligibility(item, { now }).eligible, true);
  assert.equal(sourceEvidenceEligibility(publicSearchItem({
    ...row,
    source_key: "portal-catalog",
  }), { now }).eligible, false);
  const navigation = seeds.find(({ metadata }) => metadata.evidence_policy === "route-only");
  assert.ok(navigation);
  const route = publicSearchItem({
    ...navigation,
    id: "902",
    published_at: navigation.published_at ? new Date(navigation.published_at) : null,
    fetched_at: new Date(now),
  }, true);
  assert.equal(route.retrieval, "reviewed-catalogue-route");
  assert.equal(route.evidencePolicy, "route-only");
  assert.equal(route._answerEvidenceEligible, false);
  assert.equal(sourceEvidenceEligibility(route, { now }).eligible, false);
});

test("persisted reviewed locators coalesce identical cards without merging different passages", () => {
  const directory = officialServiceCatalogueDocuments();
  const seeds = reviewedCatalogueCorpusRecords();
  const makeRow = (id) => {
    const seed = seeds.find(({ metadata }) => metadata.catalogue_id === id);
    assert.ok(seed);
    return {
      ...seed,
      id: "18467",
      published_at: seed.published_at ? new Date(seed.published_at) : null,
      fetched_at: new Date(),
    };
  };
  const appendix = directory.find(({ id }) => id === "forest-growth-stage-maturity");
  const row = makeRow(appendix.id);
  const storedAppendix = publicSearchItem(row, true);
  const appendixListing = publicSearchListing({ items: deduplicateResults([appendix, storedAppendix]) });
  assert.equal(appendixListing.items.length, 1, "the current reviewed PDF must appear once");
  assert.match(appendixListing.items[0].locator, /rida Y/u);
  assert.equal(sourceWitnessKey(storedAppendix), sourceWitnessKey(appendix));

  const overview = directory.find(({ id }) => id === "forest-yearbook-overview");
  const regeneration = directory.find(({ id }) => id === "forest-regeneration-2025-availability");
  const storedOverview = publicSearchItem(makeRow(overview.id), true);
  const yearbookListing = publicSearchListing({
    items: deduplicateResults([overview, storedOverview, regeneration]),
  });
  assert.deepEqual(yearbookListing.items.map(({ url, locator }) => ({ url, locator })), [
    { url: overview.url, locator: overview.locator },
    { url: regeneration.url, locator: regeneration.locator },
  ]);
});

test("an unverified catalogue row cannot add a passage or claim the current review", () => {
  const seed = reviewedCatalogueCorpusRecords()
    .find(({ metadata }) => metadata.catalogue_id === "forest-growth-stage-maturity");
  const row = { ...seed, id: "18467", published_at: new Date(seed.published_at), fetched_at: new Date() };
  for (const changed of [
    { metadata: { ...row.metadata, locator: "Lisa 3, lk 1, rida Z." } },
    { metadata: { ...row.metadata, reviewed_at: "2025-12-01T00:00:00.000Z" } },
    { metadata: { ...row.metadata, evidence_policy: "route-only" } },
    { metadata: { ...row.metadata, source_policy: { use: { displaySnippet: false } } } },
    { content: `${row.content} Muudetud väljavõte.` },
    { source_key: "official-page-hydration" },
  ]) {
    const item = publicSearchItem({ ...row, ...changed }, true);
    assert.equal(item.locator, undefined);
    assert.equal(item._evidenceStatusAt, undefined);
    assert.equal(item._answerEvidenceEligible, false);
    assert.equal(item.content, "");
    assert.equal(item.summary, "");
    assert.equal(item.url, row.canonical_url);
  }
});

test("portal search parser preserves upstream total and card metadata", () => {
  const html = `
    <main>
      <h1>Tulemused otsingule (953)</h1>
      <div class="search-results__item-wrap">
        <div class="search-results__category">Uudis</div>
        <div class="search-results__item"><a href="/et/uudised/metsa-seire">
          <h2 class="search-results__title">Metsa seire</h2>
          <p class="search-results__text">Ametlik kokkuvõte metsade seisundist.</p>
        </a></div>
        <div class="search-results__author">Keskkonnaagentuur</div>
        <div class="search-results__date">17.08.2026</div>
        <div class="search-results__topic"><a>Mets</a><a>Seire</a></div>
      </div>
    </main>`;
  const result = parsePortalSearchPage(html);
  assert.equal(result.total, 953);
  assert.equal(result.documents.length, 1);
  assert.equal(result.documents[0].url, "https://keskkonnaportaal.ee/et/uudised/metsa-seire");
  assert.equal(result.documents[0].title, "Metsa seire");
  assert.equal(result.documents[0].organization, "Keskkonnaagentuur");
  assert.equal(result.documents[0].publishedAt, "2026-08-17");
  assert.deepEqual(result.documents[0].topics, ["Mets", "Seire"]);
  assert.equal(result.documents[0].sourceTier, "official");
});

test("portal search parser handles 64,000 digits without a result label in linear time", (t) => {
  const html = `<main>${"1".repeat(64_000)}</main>`;
  const started = performance.now();
  const result = parsePortalSearchPage(html);
  const elapsed = performance.now() - started;
  t.diagnostic(`64,000 digits without tulemost: ${elapsed.toFixed(2)} ms`);
  assert.equal(result.total, 0);
  assert.deepEqual(result.documents, []);
  assert.ok(elapsed < 1_000, `digit-run parsing took ${elapsed.toFixed(2)} ms`);
});

test("portal search parser preserves a valid result count after a non-digit boundary", () => {
  assert.equal(parsePortalSearchPage("<main>Leiti 17 tulemost</main>").total, 17);
});

test("portal search parser rejects placeholder result URLs", () => {
  const card = (href, title) => `
    <div class="search-results__item-wrap">
      <div class="search-results__item"><a href="${href}">
        <h2 class="search-results__title">${title}</h2>
      </a></div>
    </div>`;
  const result = parsePortalSearchPage(`
    <main>
      <h1>Tulemused otsingule (5)</h1>
      ${card("/et/kehtiv", "Kehtiv tulemus")}
      ${card("/et/undefined", "Undefined placeholder")}
      ${card("undefined", "Relative placeholder")}
      ${card("/et/null?source=portal", "Null placeholder")}
      ${card("/et/%75ndefined", "Encoded placeholder")}
    </main>`);
  assert.deepEqual(result.documents.map((document) => document.url), [
    "https://keskkonnaportaal.ee/et/kehtiv",
  ]);
});

test("portal search parser accepts links nested inside result titles", () => {
  const result = parsePortalSearchPage(`
    <main>
      <h1>Tulemused otsingule (1)</h1>
      <div class="search-results__item-wrap">
        <div class="search-results__category">Mõõdik</div>
        <div class="search-results__item">
          <h2 class="search-results__title">
            <a href="/et/riigivalitsemine">Riigivalitsemine</a>
          </h2>
          <p class="search-results__text">Keskkonna valdkonna mõõdiku kaart.</p>
        </div>
      </div>
    </main>`);
  assert.equal(result.documents.length, 1);
  assert.equal(result.documents[0].url, "https://keskkonnaportaal.ee/et/riigivalitsemine");
  assert.equal(result.documents[0].title, "Riigivalitsemine");
});

test("portal result counts are bounded before they can control crawl work", () => {
  assert.equal(parsePortalReportedTotal("953"), 953);
  assert.throws(() => parsePortalReportedTotal("999999"), /configured result limit/u);
  assert.throws(() => parsePortalSearchPage("<main><h1>Tulemused otsingule (999999)</h1></main>"), /configured result limit/u);
  assert.throws(() => parsePortalReportedTotal("9007199254740993"), /invalid result count/u);
});

test("portal snapshot preserves upstream occurrences but pages distinct URLs", () => {
  const summary = summarizeUrlOccurrences([
    "https://keskkonnaportaal.ee/et/a",
    "https://keskkonnaportaal.ee/et/a",
    "https://keskkonnaportaal.ee/et/b",
  ]);
  assert.equal(summary.occurrenceCount, 3);
  assert.equal(summary.distinctCount, 2);
  assert.deepEqual(summary.distinctUrls, [
    "https://keskkonnaportaal.ee/et/a",
    "https://keskkonnaportaal.ee/et/b",
  ]);
});

test("sitemap parser keeps the approved original path and modification time", () => {
  const documents = parsePortalSitemap(`
    <urlset>
      <url><loc>http://keskkonnaportaal.ee/et/mets/</loc><lastmod>2026-08-16T12:00:00Z</lastmod></url>
      <url><loc>javascript:alert(1)</loc></url>
    </urlset>`);
  assert.equal(documents.length, 1);
  assert.equal(documents[0].url, "https://keskkonnaportaal.ee/et/mets/");
  assert.equal(documents[0].modifiedAt, "2026-08-16T12:00:00.000Z");
  assert.equal(documents[0].sourceTier, "official");
});

test("corpus dates are calendar-valid before PostgreSQL casts", () => {
  const sitemap = parsePortalSitemap(`
    <urlset>
      <url><loc>https://keskkonnaportaal.ee/et/kehtiv</loc><lastmod>2024-02-29T12:30:00+02:00</lastmod></url>
      <url><loc>https://keskkonnaportaal.ee/et/vigane</loc><lastmod>2024-02-30T12:30:00Z</lastmod></url>
    </urlset>
  `);
  assert.equal(sitemap[0].modifiedAt, "2024-02-29T10:30:00.000Z");
  assert.equal(sitemap[1].modifiedAt, null);

  const [invalidPublished] = deduplicateCorpusDocuments([{
    url: "https://keskkonnaportaal.ee/et/vigane-kuupaev",
    title: "Kirje",
    publishedAt: "2024-02-30",
  }]);
  assert.equal(invalidPublished.publishedAt, null);
});

test("portal sitemap cannot delegate its official tier to off-host entries", () => {
  const xml = `
    <urlset>
      <url><loc>https://keskkonnaportaal.ee/et/vesi</loc></url>
      <url><loc>https://example.com/copied-official-page</loc></url>
      <url><loc>https://keskkonnaamet.ee/uudised/ametlik-kuid-mitte-portaali-sitemap</loc></url>
    </urlset>`;
  const documents = parsePortalSitemap(xml);
  assert.deepEqual(documents.map((document) => document.url), ["https://keskkonnaportaal.ee/et/vesi"]);
  assert.equal(documents[0].sourceTier, "official");
  assert.deepEqual(
    { entryCount: parsePortalSitemapPage(xml).entryCount, rejectedCount: parsePortalSitemapPage(xml).rejectedCount },
    { entryCount: 3, rejectedCount: 2 },
  );
});

test("PostgreSQL prefix query drops conversational stop words", () => {
  assert.equal(buildPrefixTsQuery("Kas meie metsad muutuvad nooremaks?"), "mets:* & (muut:* | trend:*) & (noor:* | vanus:*)");
  assert.equal(buildPrefixTsQuery("Kas see on Eestis?"), "");
  assert.equal(
    buildPrefixTsQuery("Eesti kasvuhoonegaaside heide 2022"),
    "kasvuhoonegaas:* & (heit:* | heid:*) & 2022:*",
  );
  assert.equal(
    buildPrefixTsQuery("põhjavee seisund Harjumaal 2024"),
    "põhjave:* & seisund:* & harjumaa:* & 2024:*",
  );
  assert.equal(
    buildPrefixTsQuery("metsastatistika vanuseline jaotus"),
    "mets:* & statist:* & (vanus:* | noor:* | vana:*) & jaotus:*",
  );
  assert.equal(
    buildPrefixTsQuery("kaitsealuse liigi elupaiga andmed"),
    "kait:* & (liik:* | liig:*) & (elupaik:* | elupaig:*) & andmed:*",
  );
});

test("open-question recall query matches any subject term while the strict query stays available", () => {
  assert.equal(
    buildAnyPrefixTsQuery("Kuidas taotleda keskkonnaluba väikesele puidutööstusele?"),
    "taotl:* | keskkonnaluba:* | väikesele:* | puidutööstusele:*",
  );
  assert.equal(buildAnyPrefixTsQuery("kuidas ja mis"), "");
});

test("official sitemap parser accepts Drupal and WordPress indexes and rejects foreign or non-Estonian URLs", () => {
  const index = parseOfficialSitemapDocument(`<?xml version="1.0"?>
    <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>https://keskkonnaagentuur.ee/sitemap.xml?page=1</loc></sitemap>
      <sitemap><loc>https://example.test/sitemap.xml</loc></sitemap>
    </sitemapindex>`);
  assert.deepEqual(index.indexUrls, ["https://keskkonnaagentuur.ee/sitemap.xml?page=1"]);
  const page = parseOfficialSitemapDocument(`<?xml version="1.0"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://keskkonnaamet.ee/jaatmevaldkonna-keskkonnaluba</loc><lastmod>2026-09-01</lastmod></url>
      <url><loc>https://kik.ee/en/projects</loc></url>
      <url><loc>https://example.test/leht</loc></url>
    </urlset>`);
  assert.deepEqual(page.entries, [{
    url: "https://keskkonnaamet.ee/jaatmevaldkonna-keskkonnaluba",
    lastmod: "2026-09-01",
  }]);
  assert.equal(page.entryCount, 3);
  assert.equal(page.rejectedCount, 2);
});

test("reviewed catalogue rows keep a URL-stable external identity across trailing-slash moves", () => {
  const records = reviewedCatalogueCorpusRecords();
  assert.ok(records.length > 100);
  const ids = records.map((record) => record.external_id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(records.every((record) => /^reviewed:[^:]+:[a-f0-9]{16}$/u.test(record.external_id)));
  assert.ok(records.every((record) => {
    const url = new URL(record.canonical_url);
    return url.pathname === "/" || !url.pathname.endsWith("/");
  }));
});

test("readable page extraction removes navigation, forms and scripts", () => {
  const result = extractReadablePage(`
    <html><head><title>Varupealkiri</title></head><body>
      <nav>Menüü salatekst</nav>
      <main><h1>Metsade ülevaade</h1><form>Otsi</form>
        <article><p>Metsade seisundit hinnatakse pika aegrea põhjal.</p><script>steal()</script></article>
      </main>
    </body></html>`, "https://keskkonnaportaal.ee/et/mets");
  assert.equal(result.title, "Metsade ülevaade");
  assert.match(result.content, /pika aegrea/iu);
  assert.doesNotMatch(result.content, /Menüü|Otsi|steal/iu);
});

test("crawler enforces the portal robots allow/disallow precedence", () => {
  const rules = parseRobotsTxt(`
    User-agent: *
    Allow: /core/*.css$
    Disallow: /core/
    Disallow: /admin/
    Disallow: /search/
  `);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/et/search?search_api_fulltext=mets", rules), true);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/admin/config", rules), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/core/app.css", rules), true);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/core/app.js", rules), false);
});

test("crawler bounds robots rules and matches wildcards without dynamic regular expressions", () => {
  const rules = parseRobotsTxt(`
    User-agent: *
    Disallow: /*/private/*/export$
    Allow: /public/*
  `);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/a/private/b/export", rules), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/a/private/b/export/more", rules), true);
  assert.throws(
    () => parseRobotsTxt(`User-agent: *\nDisallow: /${"*x".repeat(9)}`),
    /over-complex rule/u,
  );
  assert.throws(
    () => parseRobotsTxt(`User-agent: *\nDisallow: /${"x".repeat(600)}`),
    /oversized line/u,
  );
});

test("crawler obeys the most specific matching robots product group and merges only equal groups", () => {
  const product = "keskkonnaportaali-praktika-corpus";
  // The shorter name is a prefix of ours, not ours. The published robots
  // specification selects the single group whose user-agent match is the most
  // specific, so the long group decides and the short group must not be merged
  // in to soften it.
  const nested = parseRobotsTxt([
    "User-agent: keskkonnaportaali-praktika",
    "Allow: /private",
    "",
    `User-agent: ${product}`,
    "Disallow: /private",
    "Disallow: /admin",
    "",
  ].join("\n"), product);
  assert.equal(
    robotsAllowsUrl("https://keskkonnaportaal.ee/private", nested),
    false,
    "the group that matches the whole product name decides, so its disallow is not softened by a shorter product's allow",
  );
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/admin", nested), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/et/mets", nested), true);

  // Repeated groups that match the product equally combine their rules.
  const equal = parseRobotsTxt([
    `User-agent: ${product}`,
    "Disallow: /esimene",
    "",
    `User-agent: ${product}`,
    "Disallow: /teine",
    "",
  ].join("\n"), product);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/esimene", equal), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/teine", equal), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/kolmas", equal), true);

  // The wildcard group is the fallback when no group names the product, and it
  // stays a fallback only, never an addition to a group that does match.
  const fallbackOnly = parseRobotsTxt("User-agent: *\nDisallow: /privaatne\n", product);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/privaatne", fallbackOnly), false);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/avalik", fallbackOnly), true);
  const withProductGroup = parseRobotsTxt([
    "User-agent: *",
    "Disallow: /privaatne",
    "",
    `User-agent: ${product}`,
    "Disallow: /esimene",
    "",
  ].join("\n"), product);
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/esimene", withProductGroup), false);
  assert.equal(
    robotsAllowsUrl("https://keskkonnaportaal.ee/privaatne", withProductGroup),
    true,
    "a wildcard group is a fallback, so its rule is not added to the group that names the product",
  );

  // An empty user-agent value names no crawler, so the rules written under it
  // belong to nobody and cannot displace the wildcard group that does apply.
  const emptyAgent = parseRobotsTxt([
    "User-agent:",
    "Allow: /private",
    "",
    "User-agent: *",
    "Disallow: /private",
    "",
  ].join("\n"), product);
  assert.equal(
    robotsAllowsUrl("https://keskkonnaportaal.ee/private", emptyAgent),
    false,
    "an empty user-agent line is not a named match, so the wildcard disallow still applies",
  );
  assert.equal(robotsAllowsUrl("https://keskkonnaportaal.ee/avalik", emptyAgent), true);
});

test("crawler validates every redirect target before following it", () => {
  assert.equal(isApprovedCorpusRedirect(
    "https://keskkonnaportaal.ee/et/mets",
    "https://www.keskkonnaportaal.ee/et/mets",
  ), true);
  assert.equal(isApprovedCorpusRedirect(
    "https://keskkonnaportaal.ee/et/mets",
    "https://example.com/private",
  ), false);
  assert.equal(isApprovedCorpusRedirect(
    "https://et.wikipedia.org/w/api.php",
    "http://et.wikipedia.org/w/api.php",
  ), false);
  assert.equal(isApprovedCorpusRedirect(
    "https://keskkonnaportaal.ee/et/mets",
    "https://10.0.0.1/internal",
  ), false);
  assert.equal(isApprovedCorpusRedirect(
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaportaal.ee:444/internal",
  ), false);
  assert.equal(isApprovedCorpusRedirect(
    "https://keskkonnaportaal.ee/et/mets",
    "https://user:secret@keskkonnaportaal.ee/internal",
  ), false);
});

test("corpus fetch uses the shared public-only HTTPS transport on every hop", async () => {
  let redirectDestroyed = false;
  let redirectReads = 0;
  const redirectBody = new Readable({
    read() {
      redirectReads += 1;
      this.push(Buffer.alloc(64 * 1024));
    },
    destroy(error, callback) {
      redirectDestroyed = true;
      callback(error);
    },
  });
  const calls = [];
  const result = await fetchCorpusText("https://keskkonnaportaal.ee/et/start", {
    retries: 0,
    requestImpl: mockCorpusHttpsRequest([
      {
        status: 302,
        headers: { location: "https://www.keskkonnaportaal.ee/et/final" },
        stream: redirectBody,
      },
      {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "index, follow" },
        body: "<main>Avalik kontrollitud leht</main>",
      },
    ], calls),
  });
  assert.equal(result.finalUrl, "https://www.keskkonnaportaal.ee/et/final");
  assert.equal(result.contentType, "text/html; charset=utf-8");
  assert.equal(result.robotsTag, "index, follow");
  assert.equal(redirectDestroyed, true);
  assert.equal(redirectReads, 0);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.options.headers["Accept-Encoding"] === "identity"));

  let unsafeCalls = 0;
  const mustNotRun = () => {
    unsafeCalls += 1;
    throw new Error("unsafe corpus URL reached the transport");
  };
  await assert.rejects(fetchCorpusText("https://keskkonnaportaal.ee:444/private", {
    retries: 0,
    requestImpl: mustNotRun,
  }), /approved HTTPS origins/u);
  await assert.rejects(fetchCorpusText("https://user:secret@keskkonnaportaal.ee/private", {
    retries: 0,
    requestImpl: mustNotRun,
  }), /approved HTTPS origins/u);
  assert.equal(unsafeCalls, 0);

  const dnsAwareRequest = (url, options, callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => options.lookup(url.hostname, {}, (error) => {
      if (error) {
        request.emit("error", error);
        return;
      }
      const response = Readable.from(["must not reach response"]);
      response.statusCode = 200;
      response.headers = {};
      callback(response);
    }));
    request.destroy = (error) => {
      if (error) queueMicrotask(() => request.emit("error", error));
    };
    return request;
  };
  await assert.rejects(fetchCorpusText("https://keskkonnaportaal.ee/private-dns", {
    retries: 0,
    requestImpl: dnsAwareRequest,
    lookupImpl: (_hostname, _options, callback) => callback(null, [
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ]),
  }), /non-public DNS answer/u);

  const privatePeerRequest = (_url, _options, _callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => {
      const socket = new EventEmitter();
      socket.remoteAddress = "127.0.0.1";
      request.emit("socket", socket);
    });
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  };
  await assert.rejects(fetchCorpusText("https://keskkonnaportaal.ee/private-peer", {
    retries: 0,
    requestImpl: privatePeerRequest,
  }), /non-public address/u);
});

test("hydration resource matching accepts a canonical publisher alias and rejects unrelated resources", () => {
  assert.equal(hydrationResourceMatches(
    "https://keskkonnaportaal.ee/et/mets/",
    "https://www.keskkonnaportaal.ee/et/mets?utm_source=redirect",
  ), true);
  assert.equal(hydrationResourceMatches(
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaportaal.ee/et/muu-leht",
  ), false);
  assert.equal(hydrationResourceMatches(
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaamet.ee/et/mets",
  ), false);

});

test("crawler refuses HTML or response headers marked noindex", () => {
  assert.equal(pageRobotsPolicy(`
    <html><head><meta name="robots" content="noindex, follow"></head><body>Avalik sisu</body></html>
  `).noindex, true);
  assert.equal(pageRobotsPolicy("<html><body>Avalik sisu</body></html>", "none").noindex, true);
  assert.equal(pageRobotsPolicy("<html><body>Avalik sisu</body></html>", "index, follow").noindex, false);
});

test("identity backfill preserves historical records, is bounded and idempotent, and rolls back over capacity", async () => {
  const originals = [
    { id: "41", canonical_url: "https://www.keskkonnaportaal.ee/et/mets?b=2&a=1",
      content: "Ajaloolise versiooni keha.", content_hash: "old-hash", published_at: "2024-06-10",
      metadata: { locator: "Tabel 1.1", source_updated_at: "2024-06-12", private_history: { imported: "2024-08-01" } } },
    { id: "42", canonical_url: "https://keskkonnaagentuur.ee/teema?a=2&a=1",
      content: "Teine dokument.", content_hash: "second-hash", published_at: null,
      metadata: { _evidenceVersion: "extract-v2" } },
  ];
  let records = structuredClone(originals);
  let transactionSnapshot;
  let totalBytes = 900;
  const batchLengths = [];
  const client = {
    async query(sql, values = []) {
      const text = String(sql).trim();
      if (text === "BEGIN") transactionSnapshot = structuredClone(records);
      if (text === "ROLLBACK") records = transactionSnapshot;
      if (text.startsWith("SELECT id, canonical_url")) {
        const pending = records.filter((record) => record.metadata.sourceIdentityVersion !== values[0]
          || !Object.hasOwn(record.metadata, "sourceResourceKey")).slice(0, values[1]);
        batchLengths.push(pending.length);
        return { rows: pending.map((record) => ({ ...record, metadata_type: "object" })) };
      }
      if (text.startsWith("UPDATE practice_corpus_documents AS document")) {
        for (const update of JSON.parse(values[0])) {
          const record = records.find((item) => item.id === update.id);
          record.metadata.sourceResourceKey = update.resource_key;
          record.metadata.sourceIdentityVersion = update.identity_version;
        }
      }
      if (text.startsWith("SELECT row_count, total_bytes, version")) return { rows: [{ row_count: "2", total_bytes: String(totalBytes), version: 1 }] };
      return { rows: [] };
    },
  };
  await assert.rejects(backfillCorpusSourceIdentity(client, { batchSize: 1, maximumBytes: 899 }),
    /exceeds aggregate storage capacity/u);
  assert.deepEqual(records, originals);
  const migrated = await backfillCorpusSourceIdentity(client, { batchSize: 1, maximumBytes: 900 });
  assert.equal(migrated.updatedRows, 2);
  assert.ok(batchLengths.every((length) => length <= 1));
  assert.equal(records[0].metadata.sourceResourceKey, "https://keskkonnaportaal.ee/mets?a=1&b=2");
  assert.equal(records[1].metadata.sourceResourceKey, "https://keskkonnaagentuur.ee/teema?a=2&a=1");
  const historicalFields = records.map((record) => {
    const copy = structuredClone(record);
    delete copy.metadata.sourceResourceKey;
    delete copy.metadata.sourceIdentityVersion;
    return copy;
  });
  assert.deepEqual(historicalFields, originals);
  assert.equal((await backfillCorpusSourceIdentity(client, { batchSize: 1, maximumBytes: 900 })).updatedRows, 0);
  const producer = normalizeOfficialDiscoveryDocuments([{ url: originals[0].canonical_url, title: "Uus kataloogivaade" }])[0];
  assert.equal(producer.metadata.sourceResourceKey, records[0].metadata.sourceResourceKey);
  assert.equal(producer.metadata.sourceIdentityVersion, records[0].metadata.sourceIdentityVersion);
});

test("identity backfill rejects non-object legacy JSON before mutation and preserves its bytes", async () => {
  for (const metadata of [null, [], ["historical-entry"], "legacy-text", 7, true]) {
    const original = {
      id: "51", canonical_url: "https://keskkonnaportaal.ee/et/legacy",
      content: "Ajalooline tõendikeha.", content_hash: "retained-version",
      metadata,
    };
    let record = structuredClone(original);
    let transactionSnapshot;
    let selections = 0;
    const operations = [];
    const client = {
      async query(sql, values = []) {
        const text = String(sql).trim();
        operations.push(text);
        if (text === "BEGIN") transactionSnapshot = structuredClone(record);
        if (text === "ROLLBACK") record = transactionSnapshot;
        if (text.startsWith("SELECT id, canonical_url")) {
          selections += 1;
          if (selections > 1) throw new Error("Repeated unbackfillable legacy metadata row");
          const metadataType = record.metadata === null ? "null"
            : Array.isArray(record.metadata) ? "array" : typeof record.metadata;
          return { rows: [{ ...record, metadata_type: metadataType }] };
        }
        if (text.startsWith("UPDATE practice_corpus_documents AS document")) {
          const identity = JSON.parse(values[0])[0];
          // PostgreSQL concatenation cannot turn non-object JSON into an
          // object; its newly nested keys would remain unreadable by ->>.
          record.metadata = [
            ...(Array.isArray(record.metadata) ? record.metadata : [record.metadata]),
            { sourceResourceKey: identity.resource_key, sourceIdentityVersion: identity.identity_version },
          ];
        }
        if (text.startsWith("SELECT row_count, total_bytes, version")) return { rows: [{ row_count: "1", total_bytes: String(totalBytes), version: 1 }] };
        return { rows: [] };
      },
    };
    await assert.rejects(backfillCorpusSourceIdentity(client), /requires object metadata \(document 51\)/u);
    assert.deepEqual(record, original);
    assert.equal(JSON.stringify(record.metadata), JSON.stringify(metadata));
    assert.equal(selections, 1);
    assert.equal(operations.at(-1), "ROLLBACK");
    assert.equal(operations.some((sql) => sql.startsWith("UPDATE practice_corpus_documents")), false);
  }
});

test("hydration failure diagnostics are bounded aggregate categories", () => {
  const counters = corpusFailureCounters();
  addCorpusFailure(counters, corpusFailureCategory(
    new Error("Corpus source returned 503 https://keskkonnaportaal.ee/et/era?isik=Jaan"),
  ));
  addCorpusFailure(counters, corpusFailureCategory(
    Object.assign(new Error("lookup failed"), { code: "ENOTFOUND" }),
  ));
  addCorpusFailure(counters, corpusFailureCategory(
    Object.assign(new Error("refused"), { code: "CORPUS_ROBOTS_DISALLOWED" }),
  ));
  addCorpusFailure(counters, corpusFailureCategory(new Error("midagi muud")));
  addCorpusFailure(counters, "mitte-olemas");
  assert.equal(counters["http-status"], 1);
  assert.equal(counters.dns, 1);
  assert.equal(counters["robots-disallowed"], 1);
  assert.equal(counters.unknown, 2);
  // A stored run keeps counts, never the URL, a query value or a message.
  const serialized = JSON.stringify(counters);
  assert.equal(serialized.includes("keskkonnaportaal"), false);
  assert.equal(serialized.includes("Jaan"), false);
  assert.equal(serialized.includes("midagi"), false);
  for (const key of Object.keys(counters)) {
    assert.ok(CORPUS_FAILURE_CATEGORIES.includes(key), `unbounded category key ${key}`);
  }
  assert.deepEqual(
    Object.keys(corpusFailureCounters()).sort(),
    [...CORPUS_FAILURE_CATEGORIES].sort(),
  );
});

test("the PDF hydration candidate list keeps only approved PDF resources", () => {
  assert.deepEqual(corpusPdfHydrationCandidates([
    "https://keskkonnaportaal.ee/sites/default/files/a.pdf",
    "https://keskkonnaportaal.ee/sites/default/files/a.pdf",
    "https://keskkonnaportaal.ee/et/mets",
    "https://keskkonnaportaal.ee/sites/default/files/a.xlsx",
    "https://naide.example/a.pdf",
    "http://keskkonnaportaal.ee/a.pdf",
  ]), ["https://keskkonnaportaal.ee/sites/default/files/a.pdf"]);
});
