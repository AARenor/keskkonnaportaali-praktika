import assert from "node:assert/strict";
import test from "node:test";
import {
  createListingWindowCache,
  getBoundListingWindow,
  listingWindowKey,
  LISTING_WINDOW_TTL_MS,
  pageListingWindow,
  searchSourcePolicyEpoch,
} from "../server/listing_window.mjs";
import * as corpusListingState from "../server/corpus_listing_state.mjs";

const keyParts = {
  query: "mida loetakse lageraieks",
  filters: { source: "official", category: "Juhend", year: 2025, sort: "relevance" },
  revision: "corpus-19:ready:policy-v2",
  includeContent: true,
  excludeUrls: [],
};

test("listing window keys keep the full query, filters, and corpus revision distinct", () => {
  const base = listingWindowKey(keyParts);
  assert.ok(!base.includes(keyParts.query), "retained pagination keys must not contain the reader's question");
  assert.notEqual(listingWindowKey({ ...keyParts, query: "mida loetakse metsaks" }), base);
  assert.notEqual(listingWindowKey({ ...keyParts, filters: { ...keyParts.filters, category: "Õigusakt" } }), base);
  assert.notEqual(listingWindowKey({ ...keyParts, revision: "corpus-20:ready:policy-v2" }), base);
  assert.notEqual(listingWindowKey({ ...keyParts, excludeUrls: ["https://keskkonnaportaal.ee/et/mets"] }), base);
  assert.equal(listingWindowKey({ ...keyParts, filters: { ...keyParts.filters } }), base);
});
test("page two binds query, filters, content mode, exclusions, and ID but ignores revision", () => {
  const cache = createListingWindowCache({ ttlMs: 1_000, now: () => 0 });
  const window = { windowId: "window-r1", queryRevision: "corpus-r1", rankedIds: ["first", "second"] };
  assert.equal(cache.setWindow(keyParts, window), true);

  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: "window-r1" }), window);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, revision: "corpus-r2", windowId: "window-r1" }), window);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: "window-other" }), null);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, query: "mida loetakse metsaks", windowId: "window-r1" }), null);
  assert.equal(getBoundListingWindow(cache, {
    ...keyParts,
    filters: { ...keyParts.filters, category: "Õigusakt" },
    windowId: "window-r1",
  }), null);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, includeContent: false, windowId: "window-r1" }), null);
  assert.equal(getBoundListingWindow(cache, {
    ...keyParts,
    excludeUrls: ["https://keskkonnaportaal.ee/et/mets"],
    windowId: "window-r1",
  }), null);
});

test("page two exclusion order is canonical and distinct snapshots never overwrite", () => {
  const cache = createListingWindowCache({ ttlMs: 1_000, now: () => 0 });
  const excluded = { ...keyParts, excludeUrls: ["https://example.ee/b", "https://example.ee/a"] };
  const first = { windowId: "window-r1", queryRevision: "corpus-r1", rankedIds: ["old"] };
  const second = { windowId: "window-r2", queryRevision: "corpus-r2", rankedIds: ["new"] };

  assert.equal(cache.setWindow(excluded, first), true);
  assert.equal(cache.setWindow({ ...excluded, revision: "corpus-r2" }, second), true);
  assert.equal(cache.setWindow(excluded, { ...first, rankedIds: ["replacement"] }), false);
  assert.equal(getBoundListingWindow(cache, {
    ...excluded,
    excludeUrls: [...excluded.excludeUrls].reverse(),
    revision: "corpus-r3",
    windowId: first.windowId,
  }), first);
  assert.equal(getBoundListingWindow(cache, { ...excluded, windowId: second.windowId }), second);
  assert.deepEqual(first.rankedIds, ["old"]);
});

test("listing window expiry prunes its lookup index", () => {
  let now = 0;
  const cache = createListingWindowCache({ ttlMs: 100, maxEntries: 2, now: () => now });
  const window = { windowId: "window-r1", queryRevision: "corpus-r1" };
  cache.setWindow(keyParts, window);

  now = 100;
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), null);
  assert.equal(cache.size, 0);
  assert.equal(cache.setWindow(keyParts, window), true);
});

test("listing window cache expires entries and invalidates late writes after refresh", () => {
  let now = 0;
  const cache = createListingWindowCache({ ttlMs: 100, maxEntries: 2, now: () => now });
  const window = { windowId: "window-r1", queryRevision: "corpus-r1", ids: ["1", "2"] };
  const generation = cache.generation();
  assert.equal(cache.setWindow(keyParts, window, { expectedGeneration: generation }), true);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), window);

  now = 100;
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), null);
  assert.equal(cache.setWindow(keyParts, { ...window, windowId: "stale" }, { expectedGeneration: generation }), true);
  cache.clear();
  assert.equal(cache.setWindow(keyParts, { ...window, windowId: "late-stale" }, { expectedGeneration: generation }), false);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: "late-stale" }), null);
});

test("a corpus refresh invalidates sibling retrieval windows and late writes", () => {
  const corpusCache = createListingWindowCache({ now: () => 0 });
  const retrievalCache = createListingWindowCache({ now: () => 0 });
  const generation = retrievalCache.generation();
  const window = { windowId: "window-r1", queryRevision: "corpus-r1", ids: ["stale"] };
  assert.equal(retrievalCache.setWindow(keyParts, window, { expectedGeneration: generation }), true);

  corpusCache.clear();

  assert.equal(getBoundListingWindow(retrievalCache, { ...keyParts, windowId: window.windowId }), null);
  assert.equal(retrievalCache.setWindow(keyParts, { ...window, windowId: "late-stale" }, { expectedGeneration: generation }), false);
  assert.equal(retrievalCache.setWindow(keyParts, { ...window, windowId: "fresh" }), true);
});

test("benign discovery or hydration refreshes corpus lookup without expiring a retained page", () => {
  const corpusCache = createListingWindowCache({ now: () => 0 });
  const retrievalCache = createListingWindowCache({ now: () => 0 });
  const generation = retrievalCache.generation();
  const freshness = corpusCache.freshness();
  const window = { windowId: "retained", queryRevision: "old", ids: ["first", "second"] };
  corpusCache.set("fresh-query", { ids: ["old"] });
  retrievalCache.setWindow(keyParts, window, { expectedGeneration: generation });

  corpusCache.clearFreshness();
  assert.equal(corpusCache.get("fresh-query"), null);
  assert.equal(corpusCache.set("fresh-query", { ids: ["stale"] }, { expectedFreshness: freshness }), false);
  assert.equal(getBoundListingWindow(retrievalCache, { ...keyParts, revision: "new", windowId: "retained" }), window);
  assert.equal(retrievalCache.setWindow(keyParts, { ...window, windowId: "later" }, { expectedGeneration: generation }), true);
});

test("unwitnessed hydration failures keep in-flight pages, but revocations invalidate them", () => {
  const { corpusListingWindows, invalidateAfterHydrationAttempt } = corpusListingState;
  assert.equal(typeof invalidateAfterHydrationAttempt, "function");
  const retrievalCache = createListingWindowCache({ now: () => 0 });
  const generation = retrievalCache.generation();
  const policyEpoch = searchSourcePolicyEpoch();
  const first = { windowId: "attempt-first", ids: ["one", "two"] };
  corpusListingWindows.set("attempt-lookup", { ids: ["one"] });

  invalidateAfterHydrationAttempt({ rowCount: 1, possiblyRevoked: false });
  assert.equal(corpusListingWindows.get("attempt-lookup"), null);
  assert.equal(searchSourcePolicyEpoch(), policyEpoch);
  assert.equal(retrievalCache.generation(), generation);
  assert.equal(retrievalCache.setWindow(keyParts, first, { expectedGeneration: generation }), true);
  assert.equal(getBoundListingWindow(retrievalCache, { ...keyParts, windowId: first.windowId }), first);

  invalidateAfterHydrationAttempt({ rowCount: 1, possiblyRevoked: true });
  assert.notEqual(searchSourcePolicyEpoch(), policyEpoch);
  assert.equal(getBoundListingWindow(retrievalCache, { ...keyParts, windowId: first.windowId }), null);
  assert.equal(retrievalCache.setWindow(keyParts, { ...first, windowId: "attempt-late" }, { expectedGeneration: generation }), false);

  const afterRevocation = retrievalCache.generation();
  invalidateAfterHydrationAttempt({ rowCount: 0, possiblyRevoked: false });
  assert.equal(retrievalCache.generation(), afterRevocation);
  invalidateAfterHydrationAttempt({ rowCount: 1 });
  assert.notEqual(retrievalCache.generation(), afterRevocation, "unknown classifications invalidate conservatively");
});

test("opaque retained-window markers bind an exact entry and honor eviction and expiry", () => {
  let now = 0;
  const cache = createListingWindowCache({ ttlMs: 100, maxEntries: 1, now: () => now });
  const first = { windowId: "identity-first", corpusItems: [{ content: "private source copy" }] };
  const second = { windowId: "identity-second" };
  assert.equal(cache.setWindow(keyParts, first), true);
  const firstMarker = cache.windowMarker(first.windowId, first);
  assert.ok(firstMarker);
  assert.equal(Object.isFrozen(firstMarker), true);
  assert.deepEqual(Reflect.ownKeys(firstMarker), []);
  assert.equal(cache.windowMarker(first.windowId, { ...first }), null);
  assert.equal(cache.hasWindowMarker(first.windowId, firstMarker), true);
  assert.equal(cache.hasWindowMarker(first.windowId, Object.freeze({})), false);
  assert.equal(cache.hasWindowMarker("wrong-window", firstMarker), false);
  assert.equal(cache.setWindow(keyParts, second), true);
  const secondMarker = cache.windowMarker(second.windowId, second);
  assert.equal(cache.hasWindowMarker(first.windowId, firstMarker), false);
  assert.equal(cache.hasWindowMarker(second.windowId, secondMarker), true);
  assert.equal(cache.setWindow(keyParts, first), true);
  assert.equal(cache.hasWindowMarker(first.windowId, firstMarker), false, "same ID and value get a new entry identity");
  assert.equal(cache.hasWindowMarker(second.windowId, secondMarker), false);
  const replacementMarker = cache.windowMarker(first.windowId, first);
  now = 100;
  assert.equal(cache.hasWindowMarker(first.windowId, replacementMarker), false);
});

test("policy epoch changes only on explicit policy invalidation", () => {
  const cache = createListingWindowCache({ now: () => 0 });
  const policyEpoch = searchSourcePolicyEpoch();
  cache.clearFreshness();
  assert.equal(searchSourcePolicyEpoch(), policyEpoch);
  cache.clear();
  assert.equal(searchSourcePolicyEpoch(), policyEpoch);
  cache.clear({ sourcePolicyChanged: true });
  assert.equal(searchSourcePolicyEpoch(), policyEpoch + 1);
});

test("a known dependency deadline bounds both page lookup and marker replay", () => {
  let now = 0;
  const cache = createListingWindowCache({ ttlMs: 1_000, now: () => now });
  const window = { windowId: "deadline-window" };
  assert.equal(cache.setWindow(keyParts, window, { expiresAt: 50 }), true);
  const marker = cache.windowMarker(window.windowId, window);
  now = 49;
  assert.equal(cache.hasWindowMarker(window.windowId, marker), true);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), window);
  now = 50;
  assert.equal(cache.hasWindowMarker(window.windowId, marker), false);
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), null);
  assert.equal(cache.setWindow(keyParts, window, { expiresAt: 50 }), false);
});

test("default listing retention spans answer generation and normal reading", () => {
  let now = 0;
  const cache = createListingWindowCache({ now: () => now });
  const window = { windowId: "window-r1", queryRevision: "corpus-r1", ids: ["first", "second"] };
  cache.setWindow(keyParts, window);

  now = 285_000 + 600_000 - 1;
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), window);
  assert.equal(LISTING_WINDOW_TTL_MS, 900_000);
  now = LISTING_WINDOW_TTL_MS;
  assert.equal(getBoundListingWindow(cache, { ...keyParts, windowId: window.windowId }), null);
});

test("listing window cache evicts the least recently used bounded entry and prunes its index", () => {
  const cache = createListingWindowCache({ ttlMs: 1_000, maxEntries: 2, now: () => 0 });
  const firstOptions = { ...keyParts, query: "esimene" };
  const secondOptions = { ...keyParts, query: "teine" };
  const thirdOptions = { ...keyParts, query: "kolmas" };
  const first = { windowId: "window-1", ids: ["1"] };
  const second = { windowId: "window-2", ids: ["2"] };
  const third = { windowId: "window-3", ids: ["3"] };
  cache.setWindow(firstOptions, first);
  cache.setWindow(secondOptions, second);
  assert.equal(getBoundListingWindow(cache, { ...firstOptions, windowId: first.windowId }), first);
  cache.setWindow(thirdOptions, third);
  assert.equal(getBoundListingWindow(cache, { ...secondOptions, windowId: second.windowId }), null);
  assert.equal(getBoundListingWindow(cache, { ...firstOptions, windowId: first.windowId }), first);
  assert.equal(getBoundListingWindow(cache, { ...thirdOptions, windowId: third.windowId }), third);
});

test("listing window preserves rank order and exposes at most three pages", () => {
  const ranked = Array.from({ length: 192 }, (_value, index) => ({ id: `item-${index + 1}` }));
  const first = pageListingWindow(ranked, { page: 1, pageSize: 12, total: 200, totalRelation: "eq" });
  const second = pageListingWindow(ranked, { page: 2, pageSize: 12, total: 200, totalRelation: "eq" });
  const third = pageListingWindow(ranked, { page: 3, pageSize: 12, total: 200, totalRelation: "eq" });
  const fourth = pageListingWindow(ranked, { page: 4, pageSize: 12, total: 200, totalRelation: "eq" });

  assert.deepEqual(first.items.map((item) => item.id), Array.from({ length: 12 }, (_value, index) => `item-${index + 1}`));
  assert.deepEqual(second.items.map((item) => item.id), Array.from({ length: 12 }, (_value, index) => `item-${index + 13}`));
  assert.deepEqual(third.items.map((item) => item.id), Array.from({ length: 12 }, (_value, index) => `item-${index + 25}`));
  assert.equal(first.pageCount, 3);
  assert.equal(first.hasMore, true);
  assert.equal(second.hasMore, true);
  assert.equal(third.hasMore, false);
  assert.equal(first.truncated, true);
  assert.deepEqual(fourth.items, []);
  const thirdByOffset = pageListingWindow(ranked, {
    page: 1, pageSize: 12, offset: 24, total: 200, totalRelation: "eq",
  });
  assert.deepEqual(thirdByOffset.items, third.items);
  assert.equal(thirdByOffset.hasMore, false);
  assert.equal(fourth.hasMore, false);

  const unknownTotal = pageListingWindow(ranked.slice(0, 1), {
    page: 1, pageSize: 12, total: 1, totalRelation: "gte",
  });
  assert.equal(unknownTotal.truncated, true);
  const underfilled = pageListingWindow(ranked.slice(0, 8), {
    page: 1, pageSize: 12, total: 200, totalRelation: "eq",
  });
  assert.equal(underfilled.pageCount, 1);
  assert.equal(underfilled.hasMore, false);
  assert.equal(underfilled.truncated, true);
  const singleItemPages = pageListingWindow(ranked, { page: 3, pageSize: 1, total: 200 });
  assert.equal(singleItemPages.pageCount, 3);
  assert.deepEqual(singleItemPages.items.map((item) => item.id), ["item-3"]);
});
