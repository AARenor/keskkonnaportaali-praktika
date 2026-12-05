import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { parseSearchPagination } from "../server/search_route_input.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { ADDITIONAL_OFFICIAL_FORESTRY_EVIDENCE_DOCUMENTS } from "../server/forestry-public.mjs";
import { buildLlmRequest, MAX_PROMPT_EVIDENCE_CHARS } from "../server/llm_prompt.mjs";
import { corpusListingWindows } from "../server/corpus_listing_state.mjs";
import {
  deduplicateResults, hasUnprovenCorpusProvenance, withUnprovenCorpusProvenance,
} from "../server/retrieval_deduplication.mjs";

const marker = "top_pages_fixture";
const virtualModules = new Set([
  "./corpus_runtime.mjs",
  "./corpus_fanout.mjs",
  "./integrations.mjs",
  "./indicators.mjs",
  "./search_catalogue.mjs",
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
    if (base.endsWith("/server/corpus_runtime.mjs")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          import { resultMatchesFilters } from ${JSON.stringify(new URL("../server/retrieval_listing.mjs", import.meta.url).href)};
          import { invalidateAfterHydrationAttempt } from ${JSON.stringify(new URL("../server/corpus_listing_state.mjs", import.meta.url).href)};
          export async function searchCorpus(query, options = {}) {
            globalThis.__topPageCalls.push({ query, options });
            if (globalThis.__topPageAttemptResult) invalidateAfterHydrationAttempt(globalThis.__topPageAttemptResult);
            const documents = globalThis.__topPageDocuments.filter((document) => resultMatchesFilters(document, options.filters));
            return {
              status: "ready", mode: "local-index", total: documents.length, totalRelation: "eq", truncated: false,
              items: documents, rankedWindow: documents, facets: { sources: [], categories: [], years: [] },
              queryRevision: "fixture-revision",
              _corpusWindow: { ids: documents.map((document) => document.id), indexAllowed: documents.map(() => true) },
            };
          }
          export async function validateRetainedCorpusWindow(window, filters, options) {
            globalThis.__topPageValidations.push({ window, items: options.items });
            return true;
          }
        `,
      };
    }
    if (base.endsWith("/server/corpus_fanout.mjs")) {
      return { format: "module", shortCircuit: true, source: "export function buildCorpusFanoutQueries() { return []; } export async function searchCorpusFanout() { return globalThis.__topPageFanout || { subqueries: [], documents: [], statuses: [] }; }" };
    }
    if (base.endsWith("/server/integrations.mjs")) {
      return { format: "module", shortCircuit: true, source: "export async function searchOfficialSites() { return { documents: [] }; }" };
    }
    if (base.endsWith("/server/indicators.mjs")) {
      return { format: "module", shortCircuit: true, source: "export async function loadStructuredIndicatorDocuments() { return []; }" };
    }
    if (base.endsWith("/server/search_catalogue.mjs")) {
      return { format: "module", shortCircuit: true, source: "export function officialServiceCatalogueDocuments() { return []; }" };
    }
    return nextLoad(url, context);
  },
});

const { prepareRankedSearchResults, searchListingRetentionProbe } = await import(new URL(`../server/retrieval.mjs?${marker}`, import.meta.url));

function document(id, overrides = {}) {
  return {
    id,
    title: `Teave ${id}`,
    url: `https://keskkonnaportaal.ee/et/${id}`,
    summary: "Mets ja selle kasutamine.",
    organization: "Keskkonnaagentuur",
    type: "Juhend",
    published: "01.01.2025",
    sourceTier: "official",
    ...overrides,
  };
}

function setDocuments(documents) {
  globalThis.__topPageDocuments = documents;
  globalThis.__topPageCalls = [];
  delete globalThis.__topPageAttemptResult;
  delete globalThis.__topPageFanout;
  globalThis.__topPageValidations = [];
}

function opts(overrides = {}) {
  return { pageSize: 12, filters: { source: "official", category: "Juhend" }, ...overrides };
}

function isSearchListingRetained(listing) {
  return searchListingRetentionProbe(listing)?.() === true;
}

test("deduplication keeps an unproven contributor private and visible to the proof guard", () => {
  const first = document("one", { title: "Mets" });
  const unknown = withUnprovenCorpusProvenance({ ...first, id: "another" });
  const [merged] = deduplicateResults([first, unknown]);
  assert.equal(hasUnprovenCorpusProvenance(merged), true);
  assert.equal(hasUnprovenCorpusProvenance(first), false);
  assert.doesNotMatch(JSON.stringify(merged), /unproven|provenance/iu);
});

test("later pages revalidate only retained contributors, including duplicate aliases", async () => {
  const firstDoc = document("top-a", { title: "Mets", _cataloguePriority: 30 });
  const alias = document("top-alias", { title: "Mets", url: firstDoc.url, _cataloguePriority: 30 });
  setDocuments([
    firstDoc,
    alias,
    document("top-b", { title: "Mets", _cataloguePriority: 20 }),
    document("top-c", { title: "Mets", _cataloguePriority: 10 }),
    document("tail-d", { title: "Mets" }),
    document("tail-e", { title: "Mets" }),
  ]);
  const first = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
  assert.equal(first.pageCount, 3);
  assert.deepEqual(first.evidenceCandidates.map((item) => item.id), ["top-a", "top-b", "top-c"]);
  await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 1, windowId: first.windowId }));
  const [validation] = globalThis.__topPageValidations;
  assert.deepEqual(validation.window.ids, ["top-a", "top-alias", "top-b", "top-c"]);
  assert.deepEqual(validation.items.map((item) => item.id), ["top-a", "top-alias", "top-b", "top-c"]);
});

test("known fanout origins are validated and unknown origins are marked unproven", async () => {
  const original = process.env.AI_MODE_FANOUT_ENABLED;
  process.env.AI_MODE_FANOUT_ENABLED = "true";
  try {
    setDocuments([document("local", { title: "Mets" })]);
    const known = document("fanout-known", { title: "Mets" });
    const unknown = document("fanout-unknown", { title: "Mets" });
    globalThis.__topPageFanout = {
      subqueries: ["fixture"], documents: [known, unknown], statuses: [{ status: "ready" }],
      corpusWindows: [{ window: { ids: [known.id], indexAllowed: [true] }, items: [known] }],
    };
    const first = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
    assert.equal(first.pageCount, 3);
    assert.equal(hasUnprovenCorpusProvenance(first.evidenceCandidates.find((item) => item.id === known.id)), false);
    assert.equal(hasUnprovenCorpusProvenance(first.evidenceCandidates.find((item) => item.id === unknown.id)), true);
    await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 1, windowId: first.windowId }));
    assert.deepEqual([...globalThis.__topPageValidations[0].window.ids].sort(), [known.id, "local"].sort());
  } finally {
    if (original === undefined) delete process.env.AI_MODE_FANOUT_ENABLED;
    else process.env.AI_MODE_FANOUT_ENABLED = original;
    delete globalThis.__topPageFanout;
  }
});

test("only retained contributor deadlines bound page fetch and replay together", async () => {
  const now = Date.now();
  setDocuments([
    document("top-a", { title: "Mets", _cataloguePriority: 30, _corpusAvailableUntil: now + 60_000 }),
    document("top-b", { title: "Mets", _cataloguePriority: 20 }),
    document("top-c", { title: "Mets", _cataloguePriority: 10 }),
    document("tail", { title: "Mets", _corpusAvailableUntil: now - 1 }),
  ]);
  const first = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
  assert.deepEqual(first.evidenceCandidates.map((item) => item.id), ["top-a", "top-b", "top-c"]);
  const probe = searchListingRetentionProbe(first);
  assert.equal(typeof probe, "function", "an expired unshown candidate does not remove a valid window");
  assert.equal(probe(), true);
  const second = await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 1, windowId: first.windowId }));
  assert.equal(second.page, 2);
  assert.equal(second.windowExpired, undefined);

  setDocuments([
    document("top-a", { title: "Mets", _cataloguePriority: 30, _corpusAvailableUntil: now - 1 }),
    document("top-b", { title: "Mets", _cataloguePriority: 20 }),
    document("top-c", { title: "Mets", _cataloguePriority: 10 }),
    document("tail", { title: "Mets" }),
  ]);
  const expired = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
  assert.equal(expired.evidenceCandidates[0].id, "top-a");
  assert.equal(expired.windowId, null, "an expired retained contributor cannot produce a page window");
  assert.equal(expired.pageCount, 1);
  assert.equal(searchListingRetentionProbe(expired), null);
});

test("four pages of candidates are matched, filtered and ranked before limiting the visible window", async () => {
  const documents = Array.from({ length: 48 }, (_, index) => document(`weak-${String(index).padStart(2, "0")}`));
  documents.unshift(...Array.from({ length: 15 }, (_, index) => document(`unrelated-${index}`, { summary: "Merevee temperatuur." })));
  documents.push(document("strong-last", { title: "Mets", summary: "Mets ja metsakasvatus." }));
  documents.push(document("wrong-category", { title: "Mets", type: "Uudis", _cataloguePriority: 100 }));
  documents.push(document("wrong-source", { title: "Mets", sourceTier: "supplementary", _cataloguePriority: 100 }));
  documents.push({ ...documents[15], id: "duplicate" });
  setDocuments(documents);

  const first = await prepareRankedSearchResults("mets", opts());
  assert.equal(first.pageCount, 3);
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 12);
  assert.equal(first.items[0].id, "strong-last");
  assert.ok(first.windowId);
  assert.equal(globalThis.__topPageCalls.length, 1, "the first page needs no tail query");

  const second = await prepareRankedSearchResults("mets", opts({ page: 2, windowId: first.windowId }));
  const third = await prepareRankedSearchResults("mets", opts({ page: 3, windowId: first.windowId }));
  assert.equal(second.page, 2);
  assert.equal(third.page, 3);
  assert.equal(third.items.length, 12);
  assert.equal(second.hasMore, true);
  assert.equal(third.hasMore, false);
  const visible = [...first.items, ...second.items, ...third.items];
  assert.equal(new Set(visible.map((item) => item.url)).size, 36);
  assert.ok(visible.every((item) => item.sourceTier === "official" && item.type === "Juhend"));
  assert.equal(globalThis.__topPageCalls.length, 1, "retained pages do not rerun corpus search");
  assert.ok(visible.every((item) => !item.id.startsWith("unrelated-")));
  assert.deepEqual(first.facets.categories, [{ value: "Juhend", count: 49 }]);
  assert.ok(first.evidenceCandidates.every((item) => visible.some((result) => result.id === item.id && result.url === item.url)));
  assert.equal(first.truncated, true);
  assert.ok(first.totalRelation === "gte" || first.total <= 49);
});

test("small and empty filtered results do not fetch a tail or advertise another page", async () => {
  for (const documents of [[document("one")], []]) {
    setDocuments(documents);
    const first = await prepareRankedSearchResults("mets", opts());
    assert.equal(first.items.length, documents.length);
    assert.equal(first.pageCount, documents.length ? 1 : 0);
    assert.equal(first.hasMore, false);
    assert.equal(globalThis.__topPageCalls.length, 1);
  }
});

test("filtered results keep newest relevant sources ahead of older ones", async () => {
  setDocuments([
    document("old", { title: "Mets", published: "01.01.2023" }),
    document("new", { title: "Mets", published: "01.01.2025" }),
    document("wrong-kind", { title: "Mets", type: "Uudis", published: "01.01.2026" }),
  ]);
  const result = await prepareRankedSearchResults("mets", opts({
    filters: { source: "official", category: "Juhend", sort: "newest" },
  }));
  assert.deepEqual(result.items.map((item) => item.id), ["new", "old"]);
  assert.equal(result.pageCount, 1);
  assert.equal(globalThis.__topPageCalls.length, 1);
});

test("the 2024 year filter retains the checked current forest management guide", async () => {
  const guide = ADDITIONAL_OFFICIAL_FORESTRY_EVIDENCE_DOCUMENTS.find((item) => item.id === "forest-management-guide");
  assert.ok(guide);
  assert.equal(guide.published, "jooksev");
  assert.equal(guide._publishedAt, "2024-05-31");
  setDocuments([{ ...guide, sourceTier: "official" }]);
  const filtered = await prepareRankedSearchResults("Metsa korraldamise juhend", opts({
    filters: { source: "official", category: "Kehtiv õigusakt", year: 2024 },
  }));
  assert.ok(filtered.items.some((item) => item.id === "forest-management-guide"));
  assert.deepEqual(filtered.facets.years, [{ value: 2024, count: 1 }]);
  assert.equal(globalThis.__topPageCalls.length, 1);
  const published = publicSearchListing(filtered).items.find((item) => item.id === "forest-management-guide");
  assert.equal(published.publicationYear, 2024);
  assert.equal(published.published, "jooksev");
  assert.equal(Object.hasOwn(published, "_publishedAt"), false);
});

test("the largest three-page window retains its 150 witnesses without forwarding them all to the model", async () => {
  setDocuments(Array.from({ length: 160 }, (_, index) => document(`large-${String(index).padStart(3, "0")}`)));
  const first = await prepareRankedSearchResults("mets", opts({ pageSize: 50 }));
  const second = await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 50, windowId: first.windowId }));
  const third = await prepareRankedSearchResults("mets", opts({ page: 3, pageSize: 50, windowId: first.windowId }));
  const visible = [...first.items, ...second.items, ...third.items];
  assert.equal(visible.length, 150);
  assert.equal(first.evidenceCandidates.length, 150);
  assert.deepEqual(first.evidenceCandidates.map((item) => item.id), visible.map((item) => item.id));
  assert.equal(third.hasMore, false);
  assert.equal(globalThis.__topPageCalls.length, 1);
  const evidence = first.evidenceCandidates.map((_item, index) => ({ citation: index + 1, content: "Mets." }));
  assert.throws(() => buildLlmRequest({ selectedModel: "fixture", query: "mets", evidence }),
    (error) => error?.code === "LLM_CONTEXT_LIMIT");
  const request = buildLlmRequest({ selectedModel: "fixture", query: "mets", evidence: evidence.slice(0, 10) });
  const payload = JSON.parse(request.body.input[1].content[0].text);
  assert.equal(payload.evidence.length, 10);
  assert.ok(JSON.stringify(payload.evidence).length <= MAX_PROMPT_EVIDENCE_CHARS);
});

test("page-size and filter changes cannot reuse a retained window", async () => {
  setDocuments(Array.from({ length: 10 }, (_, index) => document(`matched-${index}`)));
  const first = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
  assert.equal(first.pageCount, 3);
  assert.equal(first.items.length, 1);
  assert.equal(first.evidenceCandidates.length, 3);
  const third = await prepareRankedSearchResults("mets", opts({ page: 3, pageSize: 1, windowId: first.windowId }));
  assert.equal(third.items.length, 1);
  assert.equal(third.hasMore, false);
  const changedSize = await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 2, windowId: first.windowId }));
  assert.equal(changedSize.windowExpired, true);
  assert.deepEqual(changedSize.items, []);
  const changedFilters = await prepareRankedSearchResults("mets", opts({
    page: 2, pageSize: 1, windowId: first.windowId, filters: { source: "reviewed" },
  }));
  assert.equal(changedFilters.windowExpired, true);
  assert.equal(globalThis.__topPageCalls.length, 1);
});

test("retained-window probes bind original and later pages without holding a view or trusting copied metadata", async () => {
  setDocuments(Array.from({ length: 10 }, (_, index) => document(`retained-${index}`)));
  const first = await prepareRankedSearchResults("mets", opts({ pageSize: 1 }));
  let second = await prepareRankedSearchResults("mets", opts({ page: 2, pageSize: 1, windowId: first.windowId }));
  let third = await prepareRankedSearchResults("mets", opts({ page: 3, pageSize: 1, windowId: first.windowId }));
  const firstProbe = searchListingRetentionProbe(first);
  const secondProbe = searchListingRetentionProbe(second);
  const thirdProbe = searchListingRetentionProbe(third);
  assert.equal(firstProbe(), true);
  assert.equal(secondProbe(), true);
  assert.equal(thirdProbe(), true);
  assert.equal(searchListingRetentionProbe({ ...first }), null);
  second = null;
  third = null;
  corpusListingWindows.clearFreshness();
  assert.equal(secondProbe(), true);
  assert.equal(thirdProbe(), true);
  corpusListingWindows.clear();
  assert.equal(firstProbe(), false);
  assert.equal(secondProbe(), false);
  assert.equal(thirdProbe(), false);
  assert.equal(searchListingRetentionProbe(first), null);
});

test("nonrevoking attempts during retrieval keep all three bound pages", async () => {
  setDocuments(Array.from({ length: 48 }, (_, index) => document(`benign-${index}`)));
  globalThis.__topPageAttemptResult = { rowCount: 1, possiblyRevoked: false };
  const first = await prepareRankedSearchResults("mets", opts());
  assert.equal(first.pageCount, 3);
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 12);
  assert.equal(first.evidenceCandidates.length, 36);
  assert.equal(isSearchListingRetained(first), true);
  const third = await prepareRankedSearchResults("mets", opts({ page: 3, windowId: first.windowId }));
  assert.equal(third.page, 3);
  assert.equal(third.items.length, 12);
  assert.equal(third.hasMore, false);
  assert.equal(isSearchListingRetained(third), true);
  assert.equal(globalThis.__topPageCalls.length, 1);
  delete globalThis.__topPageAttemptResult;
});

test("a real revocation during retrieval never rebases a stale window", async () => {
  setDocuments(Array.from({ length: 48 }, (_, index) => document(`revoked-${index}`)));
  globalThis.__topPageAttemptResult = { rowCount: 1, possiblyRevoked: true };
  const first = await prepareRankedSearchResults("mets", opts());
  assert.equal(first.pageCount, 1);
  assert.equal(first.hasMore, false);
  assert.equal(first.windowId, null);
  assert.equal(isSearchListingRetained(first), false);
  delete globalThis.__topPageAttemptResult;
});

test("page three uses its bound window and page four is rejected", () => {
  assert.deepEqual(parseSearchPagination({ body: { page: 3, page_size: 12, window_id: "window_1" } }, { includeWindowId: true }), {
    ok: true, page: 3, pageSize: 12, windowId: "window_1",
  });
  assert.equal(parseSearchPagination({ body: { page: 4 } }, { includeWindowId: true }).ok, false);
  assert.equal(parseSearchPagination({ body: { page: 1, window_id: "window_1" } }, { includeWindowId: true }).ok, false);
  assert.equal(parseSearchPagination({ body: { page: 3, page_size: 50 } }).ok, true);
  assert.equal(parseSearchPagination({ body: { page: 3, page_size: 51 } }).ok, false);
});
