import { randomUUID } from "node:crypto";
import { sourceResourceKey, sourceWitnessKey } from "./source-identity.mjs";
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
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import { officialServiceCatalogueDocuments } from "./search_catalogue.mjs";
import { forestEvidenceIntent } from "./search_query_terms.mjs";
import {
  createListingWindowCache,
  getBoundListingWindow,
  LISTING_WINDOW_CANDIDATE_LIMIT,
  pageListingWindow,
} from "./listing_window.mjs";
import { deduplicateResults } from "./retrieval_deduplication.mjs";
import { rankPublicSearchCandidates, rankAndDeduplicate } from "./retrieval_ranking.mjs";
import { currentListingEvidencePlan, retainOverviewPlan } from "./retrieval_evidence.mjs";
import { resultMatchesFilters, mergedFacets, officialDocument, shouldUseLiveDiscovery, parseBoundedSearchInteger } from "./retrieval_listing.mjs";

const retrievalListingWindows = createListingWindowCache();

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
  const safePage = Math.min(parseBoundedSearchInteger(page, 1, 500), 2);
  const safePageSize = parseBoundedSearchInteger(pageSize, 12, 50);
  const offset = (safePage - 1) * safePageSize;
  const canonicalInput = canonicalizePublicSearchQuery(query);
  const acceptedQuery = canonicalInput.ok ? canonicalInput.query : "";
  const assessment = assessSearchQuery(query);
  const privatePersonLookup = canonicalInput.ok
    && (containsPrivatePersonLookup(query) || containsPrivatePersonLookup(acceptedQuery));
  const personalPreamble = canonicalInput.ok
    && (volunteeredNoticePersonalPreamble(query) || volunteeredNoticePersonalPreamble(acceptedQuery));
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
  const prefixLocalLimit = 50;
  const retrievalWindowGeneration = retrievalListingWindows.generation();
  const localRequest = searchCorpus(retrievalQuery, {
    page: 1, pageSize: prefixLocalLimit, includeContent: true,
    preferSnapshot: false, filters: appliedFilters, returnRankedWindow: true, signal, deadlineAt,
  });
  if (safePage === 2) {
    const local = await localRequest.catch(() => null);
    throwIfRetrievalClosed(signal, deadlineAt);
    const queryRevision = rankedWindowRevision(local, candidateQuery, retrievalWindowGeneration);
    const cached = getBoundListingWindow(retrievalListingWindows, {
      query: windowQuery,
      filters: appliedFilters,
      includeContent: true,
      windowId: requestedWindowId,
    });
    const corpusValid = cached && (cached.corpusWindow
      ? local && local.status !== "degraded"
        && await validateRetainedCorpusWindow(cached.corpusWindow, appliedFilters, {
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
        corpusStatus: local?.status || "unavailable",
        retainedStatus: cached?.corpusStatus || "missing",
        retainedCorpus: Boolean(cached?.corpusWindow),
        corpusValid: Boolean(corpusValid),
        generationChanged: retrievalListingWindows.generation() !== retrievalWindowGeneration,
      }));
      return expiredListingWindow({
        page: safePage,
        pageSize: safePageSize,
        filters: appliedFilters,
        queryRevision,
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
      evidenceCandidates: cached.rankedPrefix.slice(0, 50),
      appliedFilters,
    };
    retainOverviewPlan(
      listing,
      retainedPlanQuery,
      currentListingEvidencePlan(cached.listing, candidateQuery, cached.rankedPrefix, appliedFilters.sort),
      appliedFilters.sort,
    );
    return listing;
  }
  // One request ranks the same catalogue documents two or three times; share
  // one score cache so only the first pass pays for scoring.
  const scoreCache = new Map();
  const fanoutResult = process.env.AI_MODE_FANOUT_ENABLED === "false"
    ? Promise.resolve({ subqueries: [], documents: [], statuses: [] })
    : searchCorpusFanout(candidateQuery, { filters: appliedFilters, deadlineAt, signal })
      .catch(() => ({ subqueries: [], documents: [], statuses: [] }));
  const useLiveDiscovery = shouldUseLiveDiscovery(safePage);
  const visibleDirectory = () => officialServiceCatalogueDocuments()
    .filter((document) => resultMatchesFilters(document, appliedFilters));
  const reviewedOverview = useLiveDiscovery && forestEvidenceIntent(candidateQuery)?.kind === "forest-overview";
  let directory = reviewedOverview ? visibleDirectory() : [];
  const reviewedDirectory = reviewedOverview
    ? rankPublicSearchCandidates(candidateQuery, directory, { sort: appliedFilters.sort, intentDocuments: directory, scoreCache })
    : null;
  const reviewedPlan = currentListingEvidencePlan(reviewedDirectory, candidateQuery, reviewedDirectory || [], appliedFilters.sort);
  let reviewedRankedPrefix = null;
  if (reviewedPlan) {
    const [local, fanout] = await Promise.all([
      localRequest.catch(() => null),
      fanoutResult,
    ]);
    throwIfRetrievalClosed(signal, deadlineAt);
    const localCandidates = local?.rankedWindow || local?.items || [];
    const fanoutCandidates = Array.isArray(fanout.documents) ? fanout.documents : [];
    const reviewedCandidates = [...localCandidates, ...fanoutCandidates];
    const ranked = reviewedCandidates.length
      ? rankPublicSearchCandidates(candidateQuery, [...reviewedCandidates, ...directory], {
          sort: appliedFilters.sort,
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
  const fanoutCandidates = Array.isArray(fanout.documents) ? fanout.documents : [];
  const live = officialResults
    .filter((result) => result.status === "fulfilled")
    .flatMap((result) => result.value.documents || [])
    .map(officialDocument);
  const structured = structuredResult.status === "fulfilled" ? structuredResult.value : [];
  const filteredLive = live.filter((document) => resultMatchesFilters(document, appliedFilters));
  const filteredStructured = structured.filter((document) => resultMatchesFilters(document, appliedFilters));
  enqueueOfficialDiscoveryDocuments(filteredLive, { signal, clientKey });
  // acceptedQuery is homoglyph-folded: Cyrillic queries lose their script
  // here ('сортировка мусора' -> 'coptиpoвka муcopa'), so ranking must use
  // the raw query whose analysis merges the Russian keyword bridge.
  const localCandidates = local.rankedWindow || local.items || [];
  const rankedPrefix = (reviewedRankedPrefix || rankPublicSearchCandidates(candidateQuery, [...localCandidates, ...filteredStructured, ...filteredLive, ...directory, ...fanoutCandidates], {
    sort: appliedFilters.sort,
    intentDocuments: directory,
    scoreCache,
  })).slice(0, LISTING_WINDOW_CANDIDATE_LIMIT);
  const localUrls = new Set(localCandidates.map((document) => sourceWitnessKey(document)));
  // Facet counts are computed from the ranked set itself. Re-ranking the same
  // documents a second time only to count their sources, categories and years
  // doubled the blocking CPU of every search; the retained-plan path keeps its
  // own ranking because its prefix is a filtered subset.
  const facetExtras = (reviewedRankedPrefix
    ? rankAndDeduplicate(retrievalQuery, [...filteredStructured, ...filteredLive, ...directory, ...fanoutCandidates], { scoreCache })
    : rankedPrefix)
    .filter((document) => !localUrls.has(sourceWitnessKey(document)));
  let selected = rankedPrefix.slice(offset, offset + safePageSize);
  const missing = safePageSize - selected.length;
  if (missing > 0) {
    throwIfRetrievalClosed(signal, deadlineAt);
    const tailOffset = Math.max(0, offset - rankedPrefix.length);
    // The initial corpus call above is settled; this fallback runs on a
    // degraded path, so a corpus failure must degrade to the ranked prefix
    // instead of throwing the whole retrieval away.
    const tail = await searchCorpus(retrievalQuery, {
      page: 1,
      pageSize: missing,
      includeContent: true,
      preferSnapshot: false,
      filters: appliedFilters,
      resultOffset: tailOffset,
      excludeUrls: rankedPrefix.map((document) => sourceResourceKey(document.url)).filter(Boolean),
      signal,
      deadlineAt,
    }).catch(() => null);
    throwIfRetrievalClosed(signal, deadlineAt);
    selected = deduplicateResults([...selected, ...((tail && tail.items) || [])]).slice(0, safePageSize);
  }
  const total = Math.max(Number(local.total || 0), rankedPrefix.length);
  const totalRelation = local.totalRelation === "eq" && facetExtras.length === 0 ? "eq" : "gte";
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
    truncated: Boolean(local.truncated || pageWindow.truncated),
    queryRevision,
    windowId,
    page: safePage,
    pageSize: safePageSize,
    pageCount,
    hasMore: Boolean(windowId) && pageWindow.hasMore,
    items: selected,
    // The visible page is deliberately compact, but answer evidence may use
    // the same ranked prefix beyond it: the first page often contains
    // navigation cards, while the citable official page ranks just below.
    // Public serialization strips this field.
    evidenceCandidates: rankedPrefix.slice(0, 50),
    fanout: {
      subqueryCount: Array.isArray(fanout.subqueries) ? fanout.subqueries.length : 0,
      mergedCandidates: fanoutCandidates.length,
    },
    facets: mergedFacets(local.facets, facetExtras),
    appliedFilters,
    updatedAt: new Date().toISOString(),
  };
  const plan = currentListingEvidencePlan(reviewedRankedPrefix, retainedPlanQuery, selected, appliedFilters.sort);
  retainOverviewPlan(listing, retainedPlanQuery, plan, appliedFilters.sort);
  if (windowId && listing.queryRevision) {
    const storedWindow = retrievalListingWindows.setWindow({
      query: windowQuery,
      filters: appliedFilters,
      revision: listing.queryRevision,
      includeContent: true,
    }, {
      windowId,
      queryRevision: listing.queryRevision,
      total,
      corpusWindow: local._corpusWindow || null,
      corpusItems: local.rankedWindow || [],
      corpusStatus: local.status,
      totalRelation,
      rankedPrefix,
      listing,
    }, { expectedGeneration: retrievalWindowGeneration });
    if (!storedWindow) {
      listing.windowId = null;
      listing.pageCount = Math.min(1, pageWindow.pageCount);
      listing.hasMore = false;
      listing.truncated = true;
    }
  }
  return listing;
}


