import { createHmac, randomBytes } from "node:crypto";

// Pagination lives in this process only. Keep neither the wording nor a guessable hash.
const paginationSecret = randomBytes(32);

// Bound corpus reranking while leaving headroom for three 50-item pages.
export const LISTING_WINDOW_CANDIDATE_LIMIT = 192;
export const LISTING_WINDOW_MAX_PAGES = 3;
// Retain through a 285 second answer job plus ten minutes to read.
export const LISTING_WINDOW_TTL_MS = 900_000;

// Corpus cache clears invalidate sibling result windows.
let listingWindowInvalidationEpoch = 0;
// Policy withdrawals also invalidate publication replay. Ordinary pager churn
// must not discard independently verified first-page copies.
let sourcePolicyEpoch = 0;

export function searchSourcePolicyEpoch() {
  return sourcePolicyEpoch;
}

function normalizedFilters(filters = {}) {
  const requestedYear = filters.year === null || filters.year === undefined || filters.year === ""
    ? null
    : Number(filters.year);
  return {
    source: String(filters.source || "all"),
    category: String(filters.category || ""),
    year: Number.isInteger(requestedYear) ? requestedYear : null,
    sort: String(filters.sort || "relevance"),
  };
}

export function listingWindowKey({
  query,
  filters,
  revision,
  includeContent = false,
  excludeUrls = [],
} = {}) {
  const excluded = [...new Set((Array.isArray(excludeUrls) ? excludeUrls : [])
    .map((value) => String(value || ""))
    .filter(Boolean))]
    .sort();
  return createHmac("sha256", paginationSecret).update(JSON.stringify([
    String(query || ""),
    normalizedFilters(filters),
    String(revision || ""),
    Boolean(includeContent),
    excluded,
  ])).digest("base64url");
}

export function getBoundListingWindow(cache, options = {}) {
  const expectedWindowId = typeof options.windowId === "string" ? options.windowId : "";
  if (!expectedWindowId || typeof cache?.getWindow !== "function") return null;
  return cache.getWindow(options);
}

export function createListingWindowCache({
  ttlMs = LISTING_WINDOW_TTL_MS,
  maxEntries = 8,
  now = Date.now,
} = {}) {
  const lifetime = Math.max(1, Math.trunc(Number(ttlMs) || LISTING_WINDOW_TTL_MS));
  const capacity = Math.max(1, Math.trunc(Number(maxEntries) || 8));
  const entries = new Map();
  let observedEpoch = listingWindowInvalidationEpoch;
  let freshness = 0;
  const synchronizeInvalidation = () => {
    if (observedEpoch !== listingWindowInvalidationEpoch) {
      entries.clear();
      observedEpoch = listingWindowInvalidationEpoch;
    }
    return observedEpoch;
  };
  const windowKey = (id) => JSON.stringify(["retained-window", id]);
  const bindingKey = (options) => listingWindowKey({ ...options, revision: "" });

  return {
    generation() {
      return synchronizeInvalidation();
    },
    freshness() {
      synchronizeInvalidation();
      return freshness;
    },
    get(key) {
      synchronizeInvalidation();
      const entry = entries.get(String(key));
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(String(key));
        return null;
      }
      entries.delete(String(key));
      entries.set(String(key), entry);
      return entry.value;
    },
    set(key, value, options = {}) {
      const generation = synchronizeInvalidation();
      if ((options.expectedGeneration ?? generation) !== generation) return false;
      if (options.expectedFreshness !== undefined && options.expectedFreshness !== freshness) return false;
      const current = now();
      const expiresAt = Number.isFinite(options.expiresAt)
        ? Math.min(current + lifetime, options.expiresAt) : current + lifetime;
      if (expiresAt <= current) return false;
      const cacheKey = String(key);
      entries.delete(cacheKey);
      entries.set(cacheKey, { value, expiresAt });
      while (entries.size > capacity) entries.delete(entries.keys().next().value);
      return true;
    },
    getWindow(options = {}) {
      const entry = this.get(windowKey(options.windowId));
      return entry?.binding === bindingKey(options) ? entry.value : null;
    },
    windowMarker(windowId, value) {
      if (typeof windowId !== "string" || !windowId || !value || typeof value !== "object") return null;
      const entry = this.get(windowKey(windowId));
      return entry?.value === value ? entry.marker : null;
    },
    hasWindowMarker(windowId, marker) {
      if (typeof windowId !== "string" || !windowId || !marker || typeof marker !== "object") return false;
      return this.get(windowKey(windowId))?.marker === marker;
    },
    setWindow(options, value, settings = {}) {
      const generation = synchronizeInvalidation();
      if ((settings.expectedGeneration ?? generation) !== generation || !value?.windowId) return false;
      const key = windowKey(value.windowId);
      if (this.get(key)) return false;
      return this.set(key, { binding: bindingKey(options), value, marker: Object.freeze({}) }, settings);
    },
    clearFreshness() {
      synchronizeInvalidation();
      freshness += 1;
      entries.clear();
    },
    delete(key) {
      synchronizeInvalidation();
      return entries.delete(String(key));
    },
    clear({ sourcePolicyChanged = false } = {}) {
      listingWindowInvalidationEpoch += 1;
      if (sourcePolicyChanged) sourcePolicyEpoch += 1;
      return synchronizeInvalidation();
    },
    get size() {
      synchronizeInvalidation();
      return entries.size;
    },
  };
}

export function pageListingWindow(items, {
  page = 1,
  pageSize = 12,
  offset = null,
  total = 0,
  totalRelation = "eq",
} = {}) {
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  const safePageSize = Math.max(1, Math.min(50, Math.trunc(Number(pageSize) || 12)));
  const candidates = Array.isArray(items) ? items : [];
  const accessibleCount = Math.min(candidates.length, safePageSize * LISTING_WINDOW_MAX_PAGES);
  const accessibleItems = candidates.slice(0, accessibleCount);
  const pageCount = Math.min(LISTING_WINDOW_MAX_PAGES, Math.ceil(accessibleCount / safePageSize));
  const safeOffset = offset === null || offset === undefined || offset === ""
    ? (safePage - 1) * safePageSize
    : Math.max(0, Math.trunc(Number(offset) || 0));
  const offsetPage = Math.floor(safeOffset / safePageSize) + 1;
  return {
    items: offsetPage <= LISTING_WINDOW_MAX_PAGES
      ? accessibleItems.slice(safeOffset, safeOffset + safePageSize)
      : [],
    pageCount,
    hasMore: offsetPage < pageCount,
    totalRelation: totalRelation === "gte" ? "gte" : "eq",
    truncated: totalRelation === "gte"
      || candidates.length > accessibleCount
      || Number(total) > accessibleCount,
  };
}
