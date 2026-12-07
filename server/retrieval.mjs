import { randomUUID } from "node:crypto";
import { sourceWitnessKey } from "./source-identity.mjs";
import { enqueueOfficialDiscoveryDocuments } from "./corpus_ingestion.mjs";
import { normalizeSearchFilters } from "./corpus_query.mjs";
import { searchCorpus, validateRetainedCorpusWindow } from "./corpus_runtime.mjs";
import { searchCorpusFanout } from "./corpus_fanout.mjs";
import { searchOfficialSites } from "./integrations.mjs";
import { loadStructuredIndicatorDocuments } from "./indicators.mjs";
import { buildDiscoveryQueries } from "./search.mjs";
import { canonicalizePublicSearchQuery } from "./search_query_canonicalization.mjs";
import { waitForPendingForestLaw } from "./law-texts.mjs";
import { noticeFilingCandidate, volunteeredNoticePersonalPreamble } from "./notice_query.mjs";
import {
  assessSearchQuery,
  isForestRelatedQuery,
} from "./search_query_assessment.mjs";
import { containsPrivatePersonLookup, hasVolunteeredOwnerAdvicePreamble, minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import { officialServiceCatalogueDocuments } from "./search_catalogue.mjs";
import { forestEvidenceIntent } from "./search_query_terms.mjs";
import {
  createListingWindowCache,
  getBoundListingWindow,
  LISTING_WINDOW_MAX_PAGES,
  pageListingWindow,
} from "./listing_window.mjs";
import { CORPUS_PROVENANCE, withUnprovenCorpusProvenance } from "./retrieval_deduplication.mjs";
import { rankPublicSearchCandidates } from "./retrieval_ranking.mjs";
import { currentListingEvidencePlan, retainOverviewPlan } from "./retrieval_evidence.mjs";
import { resultMatchesFilters, mergedFacets, officialDocument, shouldUseLiveDiscovery, parseBoundedSearchInteger } from "./retrieval_listing.mjs";

const retrievalListingWindows = createListingWindowCache();
const retainedListingBindings = new WeakMap();

function bindRetainedListing(listing, window) {
  const windowId = listing.windowId;
  const marker = retrievalListingWindows.windowMarker(windowId, window);
  if (!marker) return false;
  retainedListingBindings.set(listing, Object.freeze({ windowId, marker }));
  return true;
}

function retainedWindowProbe(windowId, marker) {
  return () => retrievalListingWindows.hasWindowMarker(windowId, marker);
}

export function searchListingRetentionProbe(listing) {
  if (!listing || typeof listing !== "object") return null;
  const binding = retainedListingBindings.get(listing);
  if (!binding || binding.windowId !== listing.windowId) return null;
  const probe = retainedWindowProbe(binding.windowId, binding.marker);
  return probe() ? probe : null;
}

function taggedCorpusCandidates(local, fanout) {
  const origins = new WeakMap();
  const groups = [
    { window: local?._corpusWindow, items: local?.rankedWindow },
    ...(Array.isArray(fanout?.corpusWindows) ? fanout.corpusWindows : []),
  ];
  for (const { window, items } of groups) {
    if (!Array.isArray(window?.ids) || !Array.isArray(window?.indexAllowed)
      || window.ids.length !== window.indexAllowed.length || !Array.isArray(items)) continue;
    const byId = new Map(items.filter((item) => item && typeof item === "object").map((item) => [String(item.id), item]));
    for (let index = 0; index < window.ids.length; index += 1) {
      const id = String(window.ids[index]);
      const item = byId.get(`corpus-${id}`) || byId.get(id);
      if (!id || !item || typeof window.indexAllowed[index] !== "boolean") continue;
      const known = origins.get(item) || [];
      if (!known.some((origin) => origin.id === id && origin.indexAllowed === window.indexAllowed[index])) {
        known.push({ id, indexAllowed: window.indexAllowed[index], item });
      }
      origins.set(item, known);
    }
  }
  const tag = (item) => {
    const known = item && typeof item === "object" ? origins.get(item) : null;
    return known?.length ? { ...item, [CORPUS_PROVENANCE]: known } : withUnprovenCorpusProvenance(item);
  };
  const localItems = local?.rankedWindow || local?.items || [];
  return {
    local: Array.isArray(localItems) ? localItems.map(tag) : [],
    fanout: Array.isArray(fanout?.documents) ? fanout.documents.map(tag) : [],
  };
}

function retainedCorpusDependencies(ranked, local, fanout) {
  const permissions = new Map();
  const items = [];
  const seenItems = new Set();
  let expiresAt = Infinity;
  for (const candidate of ranked) {
    for (const origin of candidate?.[CORPUS_PROVENANCE] || []) {
      if (typeof origin?.id !== "string" || !origin.item || typeof origin.indexAllowed !== "boolean") continue;
      permissions.set(origin.id, Boolean(permissions.get(origin.id) || origin.indexAllowed));
      if (!seenItems.has(origin.item)) {
        seenItems.add(origin.item);
        items.push(origin.item);
      }
      const availableUntil = origin.item._corpusAvailableUntil;
      if (Number.isFinite(availableUntil)) expiresAt = Math.min(expiresAt, availableUntil);
      const unavailableAfter = Date.parse(origin.item._sourcePolicy?.directives?.unavailableAfter || "");
      if (Number.isFinite(unavailableAfter)) expiresAt = Math.min(expiresAt, unavailableAfter);
    }
  }
  const hasCorpusWindow = Boolean(local?._corpusWindow)
    || (Array.isArray(fanout?.corpusWindows) && fanout.corpusWindows.length > 0);
  return {
    window: hasCorpusWindow ? { ids: [...permissions.keys()], indexAllowed: [...permissions.values()] } : null,
    items,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
  };
}

function remaining(deadlineAt, reserve = 0) {
  return Number.isFinite(deadlineAt) ? Math.max(0, deadlineAt - Date.now() - reserve) : 2_500;
}
function rankedWindowRevision(local, query, generation) {
  if (typeof local?.queryRevision === "string" && local.queryRevision) return local.queryRevision;
  return isForestRelatedQuery(query) ? `forest-ranked:${generation}` : null;
}

function throwIfRetrievalClosed(signal, deadlineAt) {
  if (!signal?.aborted && (!Number.isFinite(deadlineAt) || Date.now() < deadlineAt)) return;
  throw signal?.reason instanceof Error
    ? signal.reason
    : new DOMException("The retrieval window closed", "AbortError");
}


function expiredListingWindow({ page, pageSize, filters, queryRevision }) {
  return {
    status: "window-expired",
    mode: "local-index",
    total: 0,
    totalRelation: "gte",
    truncated: true,
    page,
    pageSize,
    pageCount: 0,
    hasMore: false,
    queryRevision: queryRevision || null,
    windowId: null,
    windowExpired: true,
    items: [],
    facets: { sources: [], categories: [], years: [] },
    appliedFilters: filters,
    fanout: { subqueryCount: 0, mergedCandidates: 0 },
    updatedAt: new Date().toISOString(),
  };
}

export async function prepareRankedSearchResults(query, {
  page = 1,
  pageSize = 12,
  filters = {},
  deadlineAt,
  signal,
  clientKey = "unknown",
  windowId: requestedWindowId,
} = {}) {
  const appliedFilters = normalizeSearchFilters(filters);
  const safePage = parseBoundedSearchInteger(page, 1, LISTING_WINDOW_MAX_PAGES);
  const safePageSize = parseBoundedSearchInteger(pageSize, 12, 50);
  const canonicalInput = canonicalizePublicSearchQuery(query);
  const acceptedQuery = canonicalInput.ok ? canonicalInput.query : "";
  const assessment = assessSearchQuery(query);
  const privatePersonLookup = canonicalInput.ok
    && (containsPrivatePersonLookup(query) || containsPrivatePersonLookup(acceptedQuery));
  const personalPreamble = canonicalInput.ok && (
    volunteeredNoticePersonalPreamble(query) || volunteeredNoticePersonalPreamble(acceptedQuery)
    || hasVolunteeredOwnerAdvicePreamble(query) || hasVolunteeredOwnerAdvicePreamble(acceptedQuery)
  );
  const publicPersonalQuery = personalPreamble && !privatePersonLookup && assessment.kind !== "out-of-scope"
    ? minimizePublicProviderQuery(query)
    : "";
  // Do not send private-person, injection, or other explicitly out-of-scope
  // queries to PostgreSQL or any external discovery provider. This guard is
  // deliberately inside retrieval so every current and future route inherits
  // it even if a caller forgets to classify first. Keep the direct privacy
  // predicate independent from the broader assessment result so an allowlist
  // regression cannot silently reopen retrieval.
  if (!canonicalInput.ok || privatePersonLookup || assessment.kind === "out-of-scope"
    || (personalPreamble && !publicPersonalQuery)) {
    return {
      status: "empty",
      mode: "blocked-before-retrieval",
      total: 0,
      totalRelation: "eq",
      truncated: false,
      page: safePage,
      pageSize: safePageSize,
      pageCount: 0,
      hasMore: false,
      queryRevision: null,
      windowId: null,
      items: [],
      facets: { sources: [], categories: [], years: [] },
      appliedFilters,
      fanout: { subqueryCount: 0, mergedCandidates: 0 },
      updatedAt: new Date().toISOString(),
    };
  }
  throwIfRetrievalClosed(signal, deadlineAt);
  // Assess the original request first, then use only its validated public
  // question for every search and retained listing key.
  const filingQuery = noticeFilingCandidate(acceptedQuery);
  const windowQuery = personalPreamble ? publicPersonalQuery : acceptedQuery;
  const retrievalQuery = personalPreamble ? publicPersonalQuery : filingQuery || acceptedQuery;
  const candidateQuery = personalPreamble ? publicPersonalQuery : filingQuery || query;
  const retainedPlanQuery = personalPreamble ? publicPersonalQuery : query;
  const retrievalWindowGeneration = retrievalListingWindows.generation();
  if (safePage > 1) {
    const cached = getBoundListingWindow(retrievalListingWindows, {
      query: windowQuery,
      filters: appliedFilters,
      includeContent: true,
      windowId: requestedWindowId,
    });
    const corpusValid = cached && cached.pageSize === safePageSize && (cached.corpusWindow
      ? await validateRetainedCorpusWindow(cached.corpusWindow, appliedFilters, {
        signal, deadlineAt, items: cached.corpusItems,
      })
      : (cached.corpusStatus === "disabled" || cached.corpusStatus === "degraded")
        && Array.isArray(cached.corpusItems) && cached.corpusItems.length === 0);
    if (!cached || !corpusValid || retrievalListingWindows.generation() !== retrievalWindowGeneration
      || getBoundListingWindow(retrievalListingWindows, {
        query: windowQuery, filters: appliedFilters, includeContent: true, windowId: requestedWindowId,
      }) !== cached) {
      console.info("Search result window expired:", JSON.stringify({
        cacheHit: Boolean(cached),
        corpusStatus: cached?.corpusStatus || "unavailable",
        retainedStatus: cached?.corpusStatus || "missing",
        retainedCorpus: Boolean(cached?.corpusWindow),
        corpusValid: Boolean(corpusValid),
        generationChanged: retrievalListingWindows.generation() !== retrievalWindowGeneration,
      }));
      return expiredListingWindow({
        page: safePage,
        pageSize: safePageSize,
        filters: appliedFilters,
        queryRevision: cached?.queryRevision,
      });
    }
    const pageWindow = pageListingWindow(cached.rankedPrefix, {
      page: safePage,
      pageSize: safePageSize,
      total: cached.total,
      totalRelation: cached.totalRelation,
    });
    const listing = {
      ...cached.listing,
      totalRelation: pageWindow.totalRelation,
      truncated: pageWindow.truncated,
      queryRevision: cached.queryRevision,
      windowId: cached.windowId,
      page: safePage,
      pageSize: safePageSize,
      pageCount: pageWindow.pageCount,
      hasMore: pageWindow.hasMore,
      items: pageWindow.items,
      evidenceCandidates: cached.rankedPrefix,
      appliedFilters,
    };
    retainOverviewPlan(
      listing,
      retainedPlanQuery,
      currentListingEvidencePlan(cached.listing, candidateQuery, cached.rankedPrefix, appliedFilters.sort),
      appliedFilters.sort,
    );
    if (!bindRetainedListing(listing, cached)) {
      return expiredListingWindow({
        page: safePage, pageSize: safePageSize, filters: appliedFilters, queryRevision: cached.queryRevision,
      });
    }
    return listing;
  }
  const fanoutEnabled = process.env.AI_MODE_FANOUT_ENABLED !== "false";
  const localRequest = searchCorpus(retrievalQuery, {
    page: 1, pageSize: safePageSize, includeContent: true,
    preferSnapshot: false, filters: appliedFilters, returnRankedWindow: true, signal, deadlineAt,
  });
  // One request ranks the same catalogue documents two or three times; share
  // one score cache so only the first pass pays for scoring.
  const scoreCache = new Map();
  const fanoutResult = !fanoutEnabled
    ? Promise.resolve({ subqueries: [], documents: [], statuses: [] })
    : searchCorpusFanout(candidateQuery, {
      filters: appliedFilters, deadlineAt, signal,
      primarySearch: {
        query: retrievalQuery,
        result: localRequest,
        options: { filters: appliedFilters, includeContent: true, preferSnapshot: false, returnRankedWindow: true, excludeUrls: [] },
      },
    }).catch(() => ({ subqueries: [], documents: [], statuses: [] }));
  const useLiveDiscovery = shouldUseLiveDiscovery(safePage);
  const visibleDirectory = () => officialServiceCatalogueDocuments()
    .filter((document) => resultMatchesFilters(document, appliedFilters));
  const reviewedOverview = useLiveDiscovery && forestEvidenceIntent(candidateQuery)?.kind === "forest-overview";
  let directory = reviewedOverview ? visibleDirectory() : [];
  const reviewedDirectory = reviewedOverview
    ? rankPublicSearchCandidates(candidateQuery, directory, { sort: appliedFilters.sort, filters: appliedFilters, intentDocuments: directory, scoreCache })
    : null;
  const reviewedPlan = currentListingEvidencePlan(reviewedDirectory, candidateQuery, reviewedDirectory || [], appliedFilters.sort);
  let reviewedRankedPrefix = null;
  if (reviewedPlan) {
    const [local, fanout] = await Promise.all([
      localRequest.catch(() => null),
      fanoutResult,
    ]);
    throwIfRetrievalClosed(signal, deadlineAt);
    const tagged = taggedCorpusCandidates(local, fanout);
    const reviewedCandidates = [...tagged.local, ...tagged.fanout];
    const ranked = reviewedCandidates.length
      ? rankPublicSearchCandidates(candidateQuery, [...reviewedCandidates, ...directory], {
          sort: appliedFilters.sort,
          filters: appliedFilters,
          intentDocuments: directory,
          previouslyRanked: reviewedDirectory,
          reuseRankings: new Set(reviewedDirectory),
          scoreCache,
        })
      : reviewedDirectory;
    // Reuse only the unchanged actual role set. A changed required snapshot
    // runs the ordinary planner and retains normal retrieval even if it passes.
    if (currentListingEvidencePlan(ranked, candidateQuery, ranked.slice(0, safePageSize), appliedFilters.sort) === reviewedPlan) {
      reviewedRankedPrefix = ranked;
    }
  }
  const reviewedOverviewReady = reviewedRankedPrefix !== null;
  // Discovery providers reject foreign-script queries outright, so build
  // discovery terms from the raw query: the Russian bridge and dictionary
  // roots translate Cyrillic intent into searchable Estonian/English terms.
  const discoveryQueries = buildDiscoveryQueries(candidateQuery, 3);
  const discoveryTimeout = Math.max(250, Math.min(2_200, remaining(deadlineAt, 12_000)));
  // Structured official datasets are compact and high-value evidence. The
  // hydrology PostgREST endpoint can take roughly four seconds, so keep each
  // structured fetch bounded at 5.5 s inside the stream's 7.5 s listing half.
  const structuredTimeout = Math.max(250, Math.min(5_500, remaining(deadlineAt, 9_000)));
  const liveDiscovery = !reviewedOverviewReady && useLiveDiscovery
    ? discoveryQueries.map((discoveryQuery) => searchOfficialSites(discoveryQuery, 6, {
      timeoutMs: discoveryTimeout,
      signal,
    }))
    : [];
  const [localResult, fanoutSettled, structuredResult, ...officialResults] = await Promise.allSettled([
    localRequest,
    fanoutResult,
    reviewedOverviewReady ? Promise.resolve([]) : loadStructuredIndicatorDocuments(windowQuery, {
      timeoutMs: structuredTimeout,
      signal,
    }),
    ...liveDiscovery,
  ]);
  if (useLiveDiscovery && !reviewedOverview) {
    // Take the curated snapshot after work that was already running, so a
    // startup verification completed in parallel is available in this listing.
    const pendingLaw = waitForPendingForestLaw(candidateQuery, {
      timeoutMs: Math.min(1_000, remaining(deadlineAt, 600)),
      signal,
    });
    if (pendingLaw) await pendingLaw;
    throwIfRetrievalClosed(signal, deadlineAt);
    directory = visibleDirectory();
  }
  throwIfRetrievalClosed(signal, deadlineAt);
  const local = localResult.status === "fulfilled"
    ? localResult.value
    : { status: "degraded", total: 0, items: [], facets: {} };
  const fanout = fanoutSettled.status === "fulfilled"
    ? fanoutSettled.value
    : { subqueries: [], documents: [] };
  const tagged = taggedCorpusCandidates(local, fanout);
  const fanoutCandidates = tagged.fanout;
  const live = officialResults
    .filter((result) => result.status === "fulfilled")
    .flatMap((result) => result.value.documents || [])
    .map(officialDocument);
  const structured = structuredResult.status === "fulfilled" ? structuredResult.value : [];
  const filteredLive = live.filter((document) => resultMatchesFilters(document, appliedFilters));
  const filteredStructured = structured.filter((document) => resultMatchesFilters(document, appliedFilters));
  if (process.env.PRAKTIKA_DEBUG_RETRIEVAL === "1") {
    console.error("DBG retrieval", JSON.stringify({ reviewedOverviewReady, windowQuery, structured: structured.length, filteredStructured: filteredStructured.length, structuredIds: filteredStructured.map((d) => d.id) }));
  }
  enqueueOfficialDiscoveryDocuments(filteredLive, { signal, clientKey });
  // Match and deduplicate the complete candidate set before applying the
  // visible window. The same set supplies both counts and filter facets.
  const localCandidates = tagged.local.filter((document) => resultMatchesFilters(document, appliedFilters));
  const rankedInput = [...localCandidates, ...filteredStructured, ...filteredLive, ...directory, ...fanoutCandidates];
  const ranked = (reviewedRankedPrefix || rankPublicSearchCandidates(candidateQuery, rankedInput, {
    sort: appliedFilters.sort,
    filters: appliedFilters,
    intentDocuments: directory,
    scoreCache,
  })).filter((document) => resultMatchesFilters(document, appliedFilters));
  if (process.env.PRAKTIKA_DEBUG_RETRIEVAL === "1") {
    console.error("DBG ranked", JSON.stringify({ candidates: rankedInput.length, ranked: ranked.length, rankedIds: ranked.slice(0, 6).map((d) => d.id) }));
  }
  const rankedPrefix = ranked.slice(0, safePageSize * LISTING_WINDOW_MAX_PAGES);
  const localUrls = new Set(localCandidates.map((document) => sourceWitnessKey(document)));
  const facetExtras = ranked.filter((document) => !localUrls.has(sourceWitnessKey(document)));
  const selected = rankedPrefix.slice(0, safePageSize);
  const total = ranked.length;
  const totalRelation = local.totalRelation === "eq"
    && localCandidates.length >= Number(local.total || 0)
    && facetExtras.length === 0 ? "eq" : "gte";
  const queryRevision = rankedWindowRevision(local, candidateQuery, retrievalWindowGeneration);
  const windowId = queryRevision ? randomUUID() : null;
  const pageWindow = pageListingWindow(rankedPrefix, {
    page: safePage,
    pageSize: safePageSize,
    total,
    totalRelation,
  });
  const pageCount = windowId ? pageWindow.pageCount : Math.min(1, pageWindow.pageCount);
  const listing = {
    status: rankedPrefix.length || selected.length ? "ready" : local.status,
    mode: live.length ? "current-hybrid" : local.mode || "local-index",
    total,
    totalRelation,
    truncated: Boolean(pageWindow.truncated || (!windowId && pageWindow.pageCount > 1)),
    queryRevision,
    windowId,
    page: safePage,
    pageSize: safePageSize,
    pageCount,
    hasMore: Boolean(windowId) && pageWindow.hasMore,
    items: selected,
    // Evidence stays within the retained three-page window, never its tail.
    // Public serialization strips this private ranking.
    evidenceCandidates: rankedPrefix,
    fanout: {
      subqueryCount: Array.isArray(fanout.subqueries) ? fanout.subqueries.length : 0,
      mergedCandidates: fanoutCandidates.length,
    },
    facets: mergedFacets({}, ranked),
    appliedFilters,
    updatedAt: new Date().toISOString(),
  };
  const plan = currentListingEvidencePlan(reviewedRankedPrefix, retainedPlanQuery, selected, appliedFilters.sort);
  retainOverviewPlan(listing, retainedPlanQuery, plan, appliedFilters.sort);
  const dependencies = retainedCorpusDependencies(rankedPrefix, local, fanout);
  if (windowId && listing.queryRevision) {
    const retainedWindow = {
      windowId,
      queryRevision: listing.queryRevision,
      pageSize: safePageSize,
      total,
      corpusWindow: dependencies.window,
      corpusItems: dependencies.items,
      corpusStatus: local.status,
      totalRelation,
      rankedPrefix,
      listing,
    };
    const storedWindow = retrievalListingWindows.setWindow({
      query: windowQuery,
      filters: appliedFilters,
      revision: listing.queryRevision,
      includeContent: true,
    }, retainedWindow, { expectedGeneration: retrievalWindowGeneration, expiresAt: dependencies.expiresAt });
    if (!storedWindow || !bindRetainedListing(listing, retainedWindow)) {
      listing.windowId = null;
      listing.pageCount = Math.min(1, pageWindow.pageCount);
      listing.hasMore = false;
      listing.truncated = true;
    }
  }
  return listing;
}


