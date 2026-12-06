import { currentForestLawSectionMatches, currentLawFellingTypeComparisonClaims, currentLawPurposeDescription, currentLawRegenerationClaims, forestLawVersionStamp } from "./law-texts.mjs";
import { asksOnlyForestAmount, withForestContextChart } from "./forest-series.mjs";
import { composeHarvestShareResponse } from "./harvest-share.mjs";
import { composeProtectedNoticeFollowUp, protectedLandGuidance } from "./protected_notice_followup.mjs";
import { composeForestMapFollowUp } from "./forest_map_followup.mjs";
import { naturalRegenerationGuidance, shelterwoodRegenerationQuestion } from "./forest_regeneration.mjs";
import { exactSourceDurationFallback } from "./exact_source_duration_fallback.mjs";
import { exactSourceRelationFallback } from "./exact_source_relation_fallback.mjs";
import { practicalForestryGuidance } from "./practical_forestry_guidance.mjs";
import { independentQuestionEvidence } from "./independent_question_evidence.mjs";
import { withLandUseShareChart } from "./land-use-share.mjs";
import { readSearchCache, recordSearch } from "./database.mjs";
import { answerCadastreQuestion } from "./cadastre.mjs";
import { composeClimateDailyMeanResponse } from "./climate.mjs";
import {
  hydrateOfficialDocuments,
} from "./integrations.mjs";
import { selectInventoryReadings } from "./inventory_reading.mjs";
import { selectNumericInclusionReading } from "./numeric_inclusion_reading.mjs";
import { selectCountedComponentReading } from "./counted_component_reading.mjs";
import { measurementPeriodMatches } from "./measurement_period.mjs";
import { numberOccurrences } from "./numeric_occurrences.mjs";
import { canStartGroundedAnswer, generateGroundedAnswer } from "./llm.mjs";
import { answersAskedEstonianPlace, assertAnswerAddressesQuery, coordinatedImpactFacets, isCausalModalQuestion, validateGroundedAnswer } from "./llm_answer_validation.mjs";
import { buildEvidencePack, evidencePackMatchesSources, externalModelEvidencePack, selectGeneralReadingSources, selectOpenExplanationEvidence, selectOrdinaryOpenEvidence, selectReviewedDescriptionEvidence } from "./evidence-pack.mjs";
import { allowsGeneralModelReading, allowsGeneralReading, citedPropositionCoverage, openAnswerProvidesOnlyCausalAttribution, openAnswerRelationMatches, openAnswerShowsRequestedRelation, openQuestionAlignmentForSources } from "./open_question_alignment.mjs";
import { retainedImpactMissingFacets, selectRetainedImpactReading } from "./retained_impact_reading.mjs";
import { QUOTE_LEAD, QUOTE_PARTIAL_NOTE, decideAnchoredQuotes, quoteLaneAllowsQuery, quotePackIsCurrent, selectAnchoredQuotes } from "./quote_anchored_partial.mjs";
import { hasUnresolvedCausalLead, selectSourceQuote, sourceCoversQuestionNegation } from "./source_quote_lane.mjs";
import { answersForestRegisterWfsProcedure, composeForestRegisterWfsProcedure, hasForestRegisterWfsProcedureEvidence, isForestRegisterAccessIntent } from "./forest_access.mjs";
import { deliveredOutcome } from "./delivered-outcome.mjs";
import { publicSourceWitnessKey, sameSourceResource, sourceEvidenceBinding, sourceWitnessKey } from "./source-identity.mjs";
import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { composeEelisEmajogiPublicWatercourseResponse, composeEelisNaturaSiteResponse } from "./eelis.mjs";
import {
  composeStatisticsHazardousWasteResponse,
  composeStatisticsTotalWasteRecoveryResponse,
  composeStatisticsWastewaterBht7Response,
  composeStatisticsWaterAbstractionResponse,
} from "./statistics.mjs";
import {
  composeCurrentWeatherObservationResponse,
  composeForestHarvestBalanceAnswer,
  composeForestSeriesResponse,
  composeLatestPublishedHydrologyResponse,
  composeMunicipalWasteRecyclingResponse,
  composeMetsandusteatmikResponse,
  composeNationalWeatherForecastResponse,
  composeSmiIncrementResponse,
  isCurrentWeatherObservationQuery,
} from "./indicators.mjs";
import {
  isContextAnchoredFollowUp,
  isContinuationFollowUp,
  isSafeEllipticalFollowUp,
} from "./retrieval_context.mjs";
import {
  evidenceDocumentsFromListing,
  resultMatchesFilters,
  stablePublicResultId,
} from "./retrieval_listing.mjs";
import {
  currentListingEvidencePlan,
  selectSmiDefinitionEvidence,
} from "./retrieval_evidence.mjs";
import {
  rankPublicSearchCandidates,
  selectAnswerEvidence,
} from "./retrieval_ranking.mjs";
import { resultPublishedAt } from "./retrieval_deduplication.mjs";
import { prepareRankedSearchResults } from "./retrieval.mjs";
import { answerEvidenceNamesQuestionSubject, answersAskedConcept, asksNoticeFilingProcedure, extractAnswersQuery, givesAskedAmount, isNonAnswerText, namesAskedAgeClass, namesAskedClearcut, namesDefinitionTerm, noticeAnswerWithoutNoticeIntent, rawLawLeadAnswersQuery, statesAskedTime, withoutUnrelatedNoticePassages } from "./answer_coverage.mjs";
import { canonicalizePublicSearchQuery } from "./search_query_canonicalization.mjs";
import { noticeFilingCandidate, volunteeredNoticePersonalPreamble } from "./notice_query.mjs";
import { hasVolunteeredOwnerAdvicePreamble, minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import {
  assessSearchQuery,
  isForestRelatedQuery,
} from "./search_query_assessment.mjs";
import {
  composeNoAnswerResponse,
  NO_ANSWER_EYEBROW,
  NO_ANSWER_INTRO,
  composeOfficialServiceNavigationResponse,
  composeAmbiguousDomainGuidanceResponse,
  composeScopeResponse,
  composeSearchResponse,
  composeTopicDataOverviewResponse,
  composeWasteFacilitiesNavigationResponse,
} from "./search_response.mjs";
import {
  directPortalOverviewSource,
  directPortalReportSource,
  forestryIntentServiceDocumentIds,
} from "./search_selectors.mjs";
import {
  FOREST_VOCABULARY_PATTERN,
  forestEvidenceIntent,
  hasRecognizedForestVocabulary,
  isAllEnvironmentSearchEnabled,
  isInflectedForestDomainWord,
  normalize,
  queryTerms,
  textHasQueryRoot,
} from "./search_query_terms.mjs";
import { answersAskedDuration, asksForDuration, asksForImpact, asksForPreciseQuantity, assessEvidence, hasCompleteSentenceEnding, multiSourceSynthesisDocuments, passageDisclaimsEvidence, plainPurposeComparisonSubjects, rankedSetCoversSubject, splitTextPassages, splitTextSentences } from "./search_evidence.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, SOURCE_EVIDENCE_COPY_CHARS, sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { configuredAnswerBudgetMs } from "./request-budget.mjs";
import { analyzeQueryIntent, isNoticeReviewDurationQuestion, supportsIntentConcept } from "./query_intent.mjs";
import { buildIntentAnswer } from "./answer_templates.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { asksForFellingComparisonPurpose, comparisonSubjectCoverage, comparisonSubjects, plainFellingTypeComparisonSubjects } from "./comparison_query.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { readSearchAnswerCache, createSearchAnswerCacheRevision, prepareSearchAnswerCacheResponse, writeSearchAnswerCache } from "./search_cache_stage.mjs";
import { searchUsageTelemetry } from "./search_usage_projection.mjs";
import {
  answerClaimsHaveVisibleWitnesses,
  answerEvidenceDocuments,
  attachEvidenceExcerpts,
  cardAnswersQueryWords,
  comparisonAnswersQuery,
  claimHasVisibleWitness,
  composeForestDataSourcesFallback,
  composeForestDepletionFallback,
  composeGenericForestOverviewFallback,
  composeOfficialForestryEvidenceFallback,
  composeSourceClaimPairs,
  currentLawComparisonEvidencePlan,
  directEvidenceExtract,
  finalizeVisibleAnswerWitnesses,
  modelStartingDraft,
  rebindAnswerCitationsToVisibleWitnesses,
  repeatsOffTargetLead,
  reviewedExtractAddressesQuery,
  sourceCitation,
  withNoticeScopeCaveat,
  withoutOffTargetFallback,
} from "./search_answer_evidence.mjs";
import {
  ANSWER_SOURCE_EXPIRY,
  ANSWER_SOURCE_PROOF,
  attemptCheckCode,
  publicationCopyExpiry,
  publicResponse,
} from "./search_public_response.mjs";
import {
  cachedSourcesBelongToListing,
  draftMatchesListingAndFilters,
  draftSourcesBelongToListing,
  searchListingRevision,
} from "./search_listing_stage.mjs";

const CONCEPT_INTENTS = new Set(["definition", "criteria"]);
const TEMPLATE_INTENTS = new Set(["definition", "criteria", "conditions", "procedure"]);
const PERMISSION_ONLY_DEFINITION = /(?:^|[^\p{L}])(?:lubat\p{L}*|tohib|võib|võivad|võin|võid|võime|võite|võiks\p{L}*|tingimus\p{L}*)(?=$|[^\p{L}])/iu;


function hasDefaultSearchFilters(filters = {}) {
  const category = typeof filters.category === "string" ? filters.category.trim() : "";
  const year = filters.year === undefined || filters.year === null || String(filters.year).trim() === "";
  return String(filters.source || "all") === "all"
    && !category
    && year
    && String(filters.sort || "relevance") === "relevance";
}
function isPermissionFocusedLawCandidate(source, intent) {
  return CONCEPT_INTENTS.has(intent)
    && Boolean(source?._focusedLawTerm)
    && PERMISSION_ONLY_DEFINITION.test(String(source._lawDefinition || ""));
}

const FANOUT_SUBQUERY_MAX = 24;
const FANOUT_CANDIDATE_MAX = 10_000;

function boundedFanoutCount(value, maximum) {
  return Number.isInteger(value) && value >= 0 && value <= maximum ? value : 0;
}

// Retrieval exposes only counts. Persistence keeps a bounded copy and never
// receives subquery text.
function fanoutCountsFromListing(searchResults) {
  const fanout = searchResults?.fanout && typeof searchResults.fanout === "object"
    && !Array.isArray(searchResults.fanout) ? searchResults.fanout : {};
  return {
    subqueryCount: boundedFanoutCount(fanout.subqueryCount, FANOUT_SUBQUERY_MAX),
    mergedCandidates: boundedFanoutCount(fanout.mergedCandidates, FANOUT_CANDIDATE_MAX),
    missingSubquestions: 0,
  };
}

// Increment whenever the public response/citation contract changes so rows
// written under an older policy cannot be served without regeneration.
export const SEARCH_RESPONSE_REVISION = "answer-v127-grounded-reading";

// Cards that only quote a source passage, as opposed to a structured figure or
// a reviewed law card. Only these are withdrawn after an intent rejection.
const SOURCE_EXTRACT_EYEBROWS = new Set(["Allikapõhine kokkuvõte", "Allikapõhine vastus", "Allika viidatud väljavõte"]);
// Check codes that say the answer did not answer what was asked, as opposed to
// citation, wording or grounding failures.
const INTENT_REJECTION = /does-not-(?:answer-the-requested-intent|give-the-amount|give-the-hectares|speak-about-the-place)|says-its-sources-do-not-answer|^asked-concept-missing$|^definition-lead-missing$/u;
const QUERY_BOUND_ADAPTER_RETRIEVALS = new Set([
  "official-structured-climate-daily",
  "official-structured-eelis-natura",
  "official-structured-eelis-wfs",
  "official-structured-forecast-xml",
  "official-structured-hydrology-postgrest",
  "official-structured-statistics-pxweb",
  "official-structured-weather-xml",
  "official-tableau-csv",
]);

function conventionalEvidenceDocumentsFromListing(listing, query = "") {
  // Typed adapter rows are valid only for the exact query that their composer
  // revalidates. If that composer declines the row, do not recycle it as
  // ordinary lexical evidence for a neighboring legal, temporal or geographic
  // question. Forestry's multi-source structured comparison has its own
  // retrieval class and remains available to its dedicated planner below.
  const conventionalListing = {
    ...(listing || {}),
    items: (listing?.evidenceCandidates || listing?.items || [])
      .filter((document) => !QUERY_BOUND_ADAPTER_RETRIEVALS.has(document.retrieval)),
  };
  return evidenceDocumentsFromListing(conventionalListing, { query });
}

function rankPortalDocuments(query, documents, options = {}) {
  return rankPublicSearchCandidates(query, documents, { ...options, intentDocuments: documents }).map((document) => ({
    ...document,
    score: document._ranking?.score || 0,
  }));
}


export function reassociateHydratedDocuments(candidates = [], hydratedDocuments = []) {
  const hydratedByUrl = new Map(hydratedDocuments
    .map((document) => [sourceWitnessKey(document), document])
    .filter(([key]) => key));
  return candidates.map((document) => {
    const key = sourceWitnessKey(document);
    return (key && hydratedByUrl.get(key)) || document;
  });
}



function remainingBudget(deadlineAt, reserveMs = 0) {
  return Math.max(0, deadlineAt - Date.now() - reserveMs);
}

function throwIfRequestAborted(signal) {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The operation was aborted", "AbortError");
}

export function isSearchCacheEnabled(value = process.env.SEARCH_CACHE_ENABLED) {
  return String(value ?? "true").toLocaleLowerCase("et") !== "false";
}

export function requestCanStillPersist({ signal, deadlineAt, now = Date.now() } = {}) {
  return !signal?.aborted && (!Number.isFinite(deadlineAt) || now < deadlineAt);
}

export function retainSearchPersistence(operation, onBackgroundCleanup) {
  const cleanup = Promise.resolve(operation).catch(() => undefined);
  if (typeof onBackgroundCleanup === "function") {
    try {
      // Registration is synchronous: the HTTP owner retains its search slot
      // before this operation can return a response. The response itself does
      // not wait for optional telemetry/cache persistence.
      onBackgroundCleanup(cleanup);
      return Promise.resolve();
    } catch {
      // A caller without a working lease must wait for the bounded operation;
      // optional database work is never allowed to become detached.
    }
  }
  return cleanup;
}

export function shouldGenerateGroundedAnswer(draft) {
  const { evidence, sources } = draft || {};
  if (!sources?.length || evidence?.answerable !== true) return false;
  if (evidence.kind === "reviewed-practical-guidance") return evidence.practicalModelCompletion === true;
  return evidence.intentTemplate !== true
    && ["ranked-search-results", "reviewed-official-source", "broad-grounded-answer"].includes(evidence.kind);
}

function reviewedRelatedQuestions(reviewed = [], limit = 6) {
  const seen = new Set();
  return reviewed
    .map((value) => String(value || "").replace(/\s+/gu, " ").trim())
    .filter((value) => {
      const key = value.toLocaleLowerCase("et").replace(/[^0-9a-zõäöüšž]+/giu, " ").trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 6, 6)));
}
// Each facet must have a supported, bounded meaning before a missing source
// can be reported as a partial answer. Unknown qualifiers never become an
// excuse to answer only the familiar part of the original request.
function compoundTemplatePlan(query) {
  const questions = splitIndependentQuestions(query);
  if (!questions || assessSearchQuery(query).kind !== "answerable") return null;
  const clauses = questions.map((question) => {
    const templateQuery = question.replace(/(?<!\p{L})selleks(?!\p{L})/giu, "").replace(/\s+/gu, " ").trim();
    const analysis = analyzeQueryIntent(templateQuery);
    const subjects = plainPurposeComparisonSubjects(templateQuery);
    if (subjects.length === 2) return { question, query: templateQuery, analysis, subject: "comparison", subjects };
    if (["definition", "criteria"].includes(analysis.intent)
      && ["clearcut", "forest"].includes(analysis.topic)
      && supportsIntentConcept(analysis)) {
      const subject = analysis.topic === "forest" && analysis.terms.includes("metsamaa")
        ? "metsamaa"
        : analysis.topic;
      return { question, query: templateQuery, analysis, subject };
    }
    if (analysis.topic === "forest_notice" && analysis.intent === "procedure"
      && /^kuidas\b/iu.test(templateQuery)
      && analysis.terms.includes("metsateatis") && analysis.terms.includes("esitamine")
      && analysis.terms.every((term) => ["metsateatis", "esitamine", "ma", "mina"].includes(term))) {
      return { question, query: templateQuery, analysis, subject: "forest_notice" };
    }
    if (analysis.topic === "forest_notice" && analysis.intent === "conditions" && /^kas\b/iu.test(templateQuery)) {
      return { question, query: templateQuery, analysis, subject: "notice_requirement" };
    }
    return null;
  });
  if (clauses.some((clause) => !clause) || clauses[0].subject === clauses[1].subject) return null;
  const requirement = clauses.find((clause) => clause.subject === "notice_requirement");
  if (requirement) {
    const compared = clauses.find((clause) => clause.subject === "comparison");
    if (!compared) return null;
    const both = /(?<!\p{L})m[õo]lem\p{L}*(?!\p{L})(?:\s+(?:jaoks|puhul|juhul))?/iu;
    const explicit = [0, 0];
    let noticeQuery = requirement.query;
    if (both.test(noticeQuery)) {
      noticeQuery = noticeQuery.replace(both, "");
    } else {
      noticeQuery = noticeQuery.replace(/\p{L}+/gu, (word) => {
        const matches = compared.subjects.map((subject, index) => textHasQueryRoot(word, subject) ? index : -1)
          .filter((index) => index >= 0);
        if (matches.length !== 1) return word;
        explicit[matches[0]] += 1;
        return "";
      });
      if (!explicit.every((count) => count === 1)) return null;
      noticeQuery = noticeQuery.replace(/(?<!\p{L})(?:ja|ning)(?!\p{L})/iu, "");
    }
    noticeQuery = noticeQuery.replace(/\s+/gu, " ").trim();
    if (!/(?<!\p{L})(?:vaja\p{L}*|kohustus\p{L}*|n[õo]utav\p{L}*|tuleb|peab)(?!\p{L})/iu.test(noticeQuery)
      || /(?<!\p{L})(?:ja|ning|v[õo]i\p{L}*|tohi\p{L}*|luba\p{L}*)(?!\p{L})/iu.test(noticeQuery)) return null;
    const analysis = analyzeQueryIntent(noticeQuery);
    const allowed = new Set(["metsateatis", "esitamine", "vajalik", "kohustuslik", "nõutav", "tuleb", "peab"]);
    if (analysis.topic !== "forest_notice" || analysis.intent !== "conditions"
      || !analysis.terms.includes("metsateatis")
      || analysis.terms.some((term) => !allowed.has(term))) return null;
    requirement.query = noticeQuery;
    requirement.analysis = analysis;
  }
  return { query, clauses };
}

function readablePurpose(description) {
  const [opening, item] = description.witnessSpans || [];
  const lighting = String(item || "").match(/^(.*?)\s+\(valgustusraie\)$/iu);
  if (opening === "Hooldusraiet tehakse" && lighting) return `Valgustusraiet tehakse ${lighting[1]}.`;
  const thinning = String(item || "").match(/^(.*?)\s+ning\s+lähitulevikus väljalangevate puude puidu kasutamise võimaldamiseks\s+\((harvendusraie)\)$/iu);
  if (opening !== "Hooldusraiet tehakse" || !thinning) return description.text;
  const subject = thinning[2].charAt(0).toLocaleUpperCase("et") + thinning[2].slice(1);
  return `${subject}t tehakse ${thinning[1]}.`;
}

function buildClauseTemplate(clause, sources) {
  if (clause.subject === "comparison") {
    const descriptions = clause.subjects.map((subject) => currentLawPurposeDescription(subject, sources));
    if (descriptions.some((description) => !description)) return null;
    const claims = descriptions.map((description) => {
      const source = sources.find((item) => item.id === description.sourceId && item.url === description.sourceUrl);
      return source?.citation ? { text: readablePurpose(description), citation: source.citation } : null;
    });
    if (claims.some((claim) => !claim)) return null;
    return {
      eyebrow: "Allikapõhine vastus",
      title: "Raieviiside eesmärk",
      intro: claims[0].text,
      introCitations: [claims[0].citation],
      parts: [{ title: "", text: claims[1].text, citations: [claims[1].citation] }],
      note: "",
      format: "general",
    };
  }
  return buildIntentAnswer({
    query: clause.query,
    intent: clause.analysis.intent,
    topic: clause.analysis.topic,
    sources,
  });
}

function singleTemplateAllowed(query) {
  return !splitIndependentQuestions(query)
    || (isNoticeReviewDurationQuestion(query) && asksNoticeFilingProcedure(query));
}

// A retrieval plan can omit a source required by a reviewed template. Admit
// only listing candidates actually cited by one of the independently planned asks.
function selectIntentTemplateDocuments(query, classification, documents = [], compoundPlan = compoundTemplatePlan(query)) {
  const previewSources = documents.map((source, index) => ({ ...source, citation: index + 1 }));
  const previews = compoundPlan
    ? compoundPlan.clauses.map((clause) => buildClauseTemplate(clause, previewSources)).filter(Boolean)
    : TEMPLATE_INTENTS.has(classification?.intent) && singleTemplateAllowed(query)
      ? [buildIntentAnswer({
        query,
        intent: classification.intent,
        topic: classification.topic,
        sources: previewSources,
      })].filter(Boolean)
      : [];
  const citations = new Set(previews.flatMap((preview) => [
    ...(Array.isArray(preview.introCitations) ? preview.introCitations : []),
    ...(Array.isArray(preview.parts) ? preview.parts.flatMap((part) => part?.citations || []) : []),
  ]).filter((citation) => Number.isInteger(citation) && citation > 0));
  return documents.filter((_, index) => citations.has(index + 1));
}

function lawDescriptionWitness(description, source) {
  if (!source) return null;
  const copy = projectSourceCopy(source, { purpose: "evidence", limit: SOURCE_EVIDENCE_BODY_CHARS });
  if (!copy.permitted || !copy.fields.content) return null;
  const compact = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const windows = splitTextPassages(sanitizeLlmEvidenceText(copy.fields.content)).map(compact);
  const spans = (description.witnessSpans || splitTextPassages(description.minimumText))
    .map((span) => compact(sanitizeLlmEvidenceText(span)));
  const passages = spans.map((span) => span && windows.find((window) => window.includes(span)));
  if (!spans.length || passages.some((passage) => !passage)) return null;
  return { documentId: source.id, ...sourceEvidenceBinding(source), passages: [...new Set(passages)] };
}

// Reserve the permitted source windows for both purposes, even when they
// occupy different parts of the same long statutory section. Other sources,
// including the notice rule, still share the normal pack and copy limits.
function compoundEvidencePlan(plan, sources) {
  const comparison = plan?.clauses.find((clause) => clause.subject === "comparison");
  if (!comparison) return null;
  const descriptions = comparison.subjects.map((subject) => currentLawPurposeDescription(subject, sources));
  if (descriptions.some((description) => !description)) return null;
  const roleWitnesses = {};
  for (const [index, description] of descriptions.entries()) {
    const source = sources.find((item) => item.id === description.sourceId && item.url === description.sourceUrl);
    const witness = lawDescriptionWitness(description, source);
    if (!witness) return null;
    roleWitnesses[`compound-purpose-${index + 1}`] = witness;
  }
  return { requiredRoles: Object.keys(roleWitnesses), roleWitnesses };
}

function finalizeCompoundTemplate(draft, plan, query, evidencePack) {
  const resolved = plan.clauses.map((clause) => {
    const template = buildClauseTemplate(clause, draft.sources);
    if (!template) return null;
    const candidate = finalizeVisibleAnswerWitnesses({
      ...draft,
      query: clause.query,
      answer: template,
      evidence: { ...draft.evidence, answerable: true, intentTemplate: true },
    }, clause.query, evidencePack);
    const actual = candidate.answer;
    const intactParts = actual.parts.length === template.parts.length
      && actual.parts.every((part, index) => {
        const expected = template.parts[index];
        return part.text === expected.text && part.role === expected.role && part.step === expected.step
          && part.citations.length > 0
          && part.citations.every((citation) => expected.citations.includes(citation));
      });
    if (actual.eyebrow === NO_ANSWER_EYEBROW || actual.intro !== template.intro
      || !actual.introCitations?.length || !intactParts || !answerCardAnswersQuery(candidate, clause.query)) return null;
    return actual;
  });
  const comparisonIndex = plan.clauses.findIndex((clause) => clause.subject === "comparison");
  const noticeIndex = plan.clauses.findIndex((clause) => clause.subject === "notice_requirement");
  if (comparisonIndex >= 0 && noticeIndex >= 0 && resolved[comparisonIndex] && resolved[noticeIndex]) {
    const notice = resolved[noticeIndex];
    const comparison = resolved[comparisonIndex];
    const noticeCitations = notice.introCitations;
    const purposeCitations = [comparison.introCitations, ...comparison.parts.map((part) => part.citations)].flat();
    const conclusion = "Metsateatis esitatakse üldjuhul mõlema raie kohta.";
    const candidate = finalizeVisibleAnswerWitnesses({
      ...draft,
      query: plan.clauses[noticeIndex].query,
      answer: { ...notice, intro: conclusion, introCitations: [...new Set([...noticeCitations, ...purposeCitations])] },
      evidence: { ...draft.evidence, answerable: true, intentTemplate: true },
    }, plan.clauses[noticeIndex].query, evidencePack);
    if (candidate.answer.intro === conclusion
      && noticeCitations.some((citation) => candidate.answer.introCitations.includes(citation))
      && purposeCitations.some((citation) => candidate.answer.introCitations.includes(citation))
      && candidate.answer.parts.length === notice.parts.length
      && answerCardAnswersQuery(candidate, plan.clauses[noticeIndex].query)) {
      resolved[noticeIndex] = candidate.answer;
    }
  }
  const supported = resolved.map((answer, index) => answer ? { answer, index } : null).filter(Boolean);
  if (!supported.length) {
    return {
      ...draft,
      answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
      clarification: null,
      evidence: { ...draft.evidence, answerable: false },
    };
  }
  const first = supported[0].answer;
  const next = supported[1]?.answer;
  const answer = next ? {
    ...first,
    eyebrow: "Allikapõhine vastus",
    title: draft.answer.title,
    parts: [
      ...first.parts,
      { title: next.title, text: next.intro, citations: next.introCitations, role: "context" },
      ...next.parts,
    ],
    note: [first, next].find((item) => item.format === "procedure")?.note || first.note || next.note,
    format: "compound",
  } : first;
  const missing = resolved.findIndex((item) => !item);
  const clarification = missing < 0
    ? null
    : `Leitud allikad ei kata küsimuse osa „${plan.clauses[missing].question.replace(/[?!.]+$/u, "")}”.`;
  const combined = finalizeVisibleAnswerWitnesses({
    ...draft,
    query: plan.clauses.find((clause) => clause.subject === "notice_requirement")?.query || draft.query,
    answer,
    clarification,
    evidence: { ...draft.evidence, answerable: true, answerIntent: "compound", intentTemplate: true, compoundIntent: true },
  }, query, evidencePack);
  combined.query = draft.query;
  // The combined card must retain every independently validated claim.
  if (combined.answer.intro !== answer.intro || combined.answer.parts.length !== answer.parts.length
    || !answerClaimsHaveVisibleWitnesses(combined)) {
    return {
      ...combined,
      answer: { ...combined.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
      clarification: null,
      evidence: { ...combined.evidence, answerable: false, intentTemplate: false, compoundIntent: false },
    };
  }
  delete combined.evidence.offTargetIntro;
  return rememberValidatedCompoundAnswer(combined, query);
}

function rememberValidatedCompoundAnswer(result, query, claimQuestions) {
  result.evidence.compoundValidation = {
    query,
    answer: JSON.stringify(result.answer),
    clarification: result.clarification,
    ...(claimQuestions ? { claimQuestions } : {}),
  };
  return result;
}

function checkedCompoundAnswer(draft, query) {
  const validation = draft.evidence?.compoundValidation;
  return validation?.query === query
    && validation.answer === JSON.stringify(draft.answer)
    && validation.clarification === draft.clarification
    && answerClaimsHaveVisibleWitnesses(draft) ? validation : null;
}

function composeIndependentQuestionAnswer(draft, query, evidencePack) {
  const selected = independentQuestionEvidence(query, draft, evidencePack);
  if (!selected?.claims.length) return null;
  const existingPassages = [draft.answer?.intro, ...(draft.answer?.parts || []).map((part) => part.text)]
    .filter(Boolean).flatMap(splitTextPassages);
  const existingComplete = draft.answer?.eyebrow !== NO_ANSWER_EYEBROW
    && answerClaimsHaveVisibleWitnesses(draft)
    && selected.clauses.every((clause) => existingPassages.some((passage) => {
      if (!extractAnswersQuery(clause, passage)) return false;
      try {
        return assertAnswerAddressesQuery(passage, clause);
      } catch {
        return false;
      }
    }));
  if (existingComplete) return null;
  const evidence = { ...draft.evidence };
  delete evidence.offTargetIntro;
  const [lead, ...parts] = selected.claims;
  const candidate = attachEvidenceExcerpts({
    ...draft,
    answer: {
      ...draft.answer,
      eyebrow: selected.missing.length ? "Osaline vastus" : "Allikapõhine vastus",
      intro: lead.text,
      introCitations: [lead.citation],
      parts: parts.map((claim) => ({ title: "", text: claim.text, citations: [claim.citation] })),
      note: "",
      format: "compound",
    },
    clarification: selected.missing.length
      ? `Leitud allikad ei vasta küsimuse osale ${selected.missing.map((number) => `nr ${number} („${selected.clauses[number - 1].replace(/[?!.]+$/u, "")}”)`).join(" ja ")}.`
      : null,
    evidence: { ...evidence, answerable: true, compoundIntent: true },
  }, query, evidencePack);
  return answerClaimsHaveVisibleWitnesses(candidate) ? rememberValidatedCompoundAnswer(candidate, query) : null;
}

// Practical guidance consists only of independently admitted, current source
// spans. Each claim retains its own role witness; a missing or clipped witness
// leaves that part unanswered rather than borrowing another source's text.
function composePracticalGuidance(query, retrievalQuery, documents, guidance, total, { allowModel }) {
  if (!guidance?.claims?.length) return null;
  const sourceFor = (claim) => documents.find((source) => source.id === claim.sourceId && source.url === claim.sourceUrl);
  const sources = [...new Set(guidance.claims.map(sourceFor).filter(Boolean))];
  if (!sources.length) return null;
  const draft = composeSearchResponse(query, sources, {
    answerable: false,
    evidenceKind: "reviewed-practical-guidance",
    total,
  });
  const draftSource = (claim) => draft.sources.find((source) => source.id === claim.sourceId && source.url === claim.sourceUrl);
  const witnesses = Object.fromEntries(guidance.claims.flatMap((claim) => {
    const witness = lawDescriptionWitness(claim, draftSource(claim));
    return witness ? [[claim.kind, witness]] : [];
  }));
  let pack = buildEvidencePack({
    sources: draft.sources,
    query: retrievalQuery,
    plan: { requiredRoles: Object.keys(witnesses), roleWitnesses: witnesses, requiredOnly: true },
  });
  if (!pack.complete && Object.keys(pack.roleWitnesses).length) {
    pack = buildEvidencePack({
      sources: draft.sources,
      query: retrievalQuery,
      plan: { requiredRoles: Object.keys(pack.roleWitnesses), roleWitnesses: pack.roleWitnesses, requiredOnly: true },
    });
  }
  if (!evidencePackMatchesSources(pack, draft.sources)) return null;
  const claims = guidance.claims.flatMap((claim) => {
    const source = draftSource(claim);
    const witness = pack.roleWitnesses[claim.kind];
    return source && witness && claimHasVisibleWitness(claim.text, witness.passages, claim.text, retrievalQuery)
      ? [{ ...claim, citations: [source.citation] }] : [];
  });
  if (!claims.length) return null;
  const missing = [...new Set([
    ...(guidance.missing || []),
    ...(claims.length < guidance.claims.length ? ["osa allika teabest ei ole kontrollitava väljavõttega kaetud"] : []),
  ])];
  // Advice is not a source quotation. Keep it separate from factual claims and
  // show it only while every named, independently witnessed fact remains present.
  const suggestions = (Array.isArray(guidance.suggestions) ? guidance.suggestions : [])
    .flatMap((suggestion) => {
      const kinds = Array.isArray(suggestion?.claimKinds) ? suggestion.claimKinds : [suggestion?.claimKind];
      if (!kinds.length || kinds.some((kind) => typeof kind !== "string" || !kind)
        || new Set(kinds).size !== kinds.length) return [];
      const matched = kinds.map((kind) => claims.find((item) => item.kind === kind));
      if (matched.some((claim) => !claim)) return [];
      const claimWitnesses = matched.map((claim) => ({ claimText: claim.text, citation: claim.citations[0] }));
      const text = String(suggestion?.text || "").trim();
      return text ? [{ text, ...claimWitnesses[0], ...(claimWitnesses.length > 1 ? { claimWitnesses } : {}) }] : [];
    })
    .slice(0, 3);
  const note = suggestions.map((suggestion) => suggestion.text).join(" ");
  const [intro, ...parts] = claims;
  const result = attachEvidenceExcerpts({
    ...draft,
    answer: {
      eyebrow: missing.length ? "Osaline vastus" : "Allikapõhine vastus",
      title: draft.answer.title,
      intro: intro.text,
      introCitations: intro.citations,
      parts: parts.map(({ text, citations }) => ({ title: "", text, citations })),
      note,
      format: "compound",
    },
    clarification: missing.length ? `Leitud allikad ei kata: ${missing.join(", ")}.` : null,
    evidence: { ...draft.evidence, answerable: true, intentTemplate: true, compoundIntent: true, sourceEvidencePack: pack, practicalSuggestions: suggestions },
  }, retrievalQuery, pack);
  if (!answerClaimsHaveVisibleWitnesses(result)) return null;
  const baseline = rememberValidatedCompoundAnswer(result, retrievalQuery);
  if (!allowModel || !missing.length) return baseline;
  const missingFacets = missing.map((label) => guidance.missingFacets?.find((facet) => facet.label === label) || { label });
  const includesLaw = citesRawLawSection(baseline);

  // Keep the original citations and the narrow visible excerpts for fallback.
  // Only the model pack gains optional passages from the already ranked set.
  const sourcesForModel = [...baseline.sources];
  const seen = new Set(sourcesForModel.map(sourceWitnessKey));
  for (const source of documents) {
    if (sourcesForModel.length >= 10) break;
    if (source.sourceTier !== "official" || source._lawSection) continue;
    const key = sourceWitnessKey(source);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    sourcesForModel.push({ ...source, citation: sourcesForModel.length + 1 });
  }
  const expandedPack = buildEvidencePack({
    sources: sourcesForModel,
    query: retrievalQuery,
    plan: { requiredRoles: Object.keys(pack.roleWitnesses), roleWitnesses: pack.roleWitnesses },
  });
  if (!evidencePackMatchesSources(expandedPack, sourcesForModel)) return baseline;
  const originalPassages = new Set(pack.entries.flatMap(({ content }) => splitTextPassages(content).map(normalize)));
  const addressesQuestion = (text) => {
    try {
      return assertAnswerAddressesQuery(text, retrievalQuery);
    } catch {
      return false;
    }
  };
  const baselineText = answerCardText(baseline);
  const baselineAddressesQuestion = addressesQuestion(baselineText);
  const hasComplement = expandedPack.entries.some(({ citation, content }) => (
    !sourcesForModel[citation - 1]?._lawSection && splitTextPassages(content).some((passage) => (
      !originalPassages.has(normalize(passage)) && !passageDisclaimsEvidence(passage)
      && (missingFacets.some((facet) => practicalFacetCovered(passage, facet))
        || (!includesLaw && (addressesQuestion(passage) || (!baselineAddressesQuestion && addressesQuestion(`${baselineText} ${passage}`)))))
    ))
  ));
  if (!hasComplement) return baseline;
  return {
    ...baseline,
    sources: sourcesForModel,
    evidence: {
      ...baseline.evidence,
      practicalModelCompletion: true,
      sourceEvidencePack: expandedPack,
      missingFacets,
    },
  };
}

const NEGATED_ACTION_WORDS = new Set(["ei", "pole", "mitte", "ara"]);

function practicalFacetCovered(statement, { requiredGroups, actionWords }) {
  if (!requiredGroups?.length || !requiredGroups.every((group) => group.some((root) => textHasQueryRoot(statement, root)))) return false;
  if (!actionWords) return true;
  // The missing-data clause may be negative ("andmeid ei ole"). The action
  // itself has to be positive ("telli"), not just a ban or lack of obligation.
  return statement.split(/[,;:]/u).some((part) => {
    const words = normalize(part).split(" ");
    return words.some((word) => actionWords.includes(word)) && !words.some((word) => NEGATED_ACTION_WORDS.has(word));
  });
}

function practicalGuidanceContribution(missingFacets, acceptedFields, deterministic, query) {
  // Only the model fields whose own cited claims survived publication are
  // passed in. A different sentence or citation can restate the verified
  // baseline; compare to the narrow public witnesses, not the enlarged pack.
  const baselineWitnesses = deterministic.sources.map((source) => source.evidenceExcerpt).filter(Boolean);
  const statements = acceptedFields.flatMap(({ text }) => splitTextPassages(text))
    .filter((statement) => !passageDisclaimsEvidence(statement)
      && (missingFacets.some((facet) => practicalFacetCovered(statement, facet))
        || !baselineWitnesses.some((witness) => claimHasVisibleWitness(statement, witness, statement, query, 0.75))));
  if (!statements.length) return null;
  const missing = missingFacets.filter((facet) => !statements.some((statement) => practicalFacetCovered(statement, facet)));
  return { clarification: missing.length ? `Leitud allikad ei kata: ${missing.map(({ label }) => label).join(", ")}.` : null };
}

export function retainWitnessedSuggestions(draft, query) {
  const suggestions = draft?.evidence?.practicalSuggestions;
  if (!Array.isArray(suggestions) || !suggestions.length) return draft;
  const original = suggestions.map((suggestion) => suggestion.text).join(" ");
  const answer = draft.answer || {};
  const fields = [
    { text: answer.intro, citations: answer.introCitations || [] },
    ...(answer.parts || []),
  ];
  const now = Date.now();
  const kept = suggestions.filter((suggestion) => {
    const witnesses = suggestion.claimWitnesses === undefined ? [suggestion] : suggestion.claimWitnesses;
    return Array.isArray(witnesses) && witnesses.length > 0 && witnesses.every((witness) => {
      const sources = (draft.sources || []).filter((item) => item.citation === witness.citation);
      const source = sources.length === 1 ? sources[0] : null;
      return fields.some((field) => field.text === witness.claimText && field.citations?.includes(witness.citation))
        && source && sourceCanSupportPublicCitation(source, { now }).eligible
        && (suggestion.claimWitnesses === undefined || !source._lawSection || currentForestLawSectionMatches(source, { now }))
        && claimHasVisibleWitness(witness.claimText, [source.evidenceExcerpt || ""], witness.claimText, query);
    });
  }).map((suggestion) => suggestion.text).join(" ");
  if (kept === original) return draft;
  const note = String(answer.note || "");
  // A later projection can truncate the note. If the original advice is no
  // longer intact, do not leave a fragment after one of its witnesses fails.
  return { ...draft, answer: { ...answer, note: note.includes(original) ? note.replace(original, kept).trim() : "" } };
}

function fellingComparisonGap(subjects, supportedKinds, asksPurpose) {
  const missing = [];
  const includes = (type) => subjects.includes(type);
  const shown = (kind) => supportedKinds.has(kind);
  if (includes("lageraie") && !shown("renewal-family")) {
    if (includes("uuendusraie")) missing.push("lageraie ja uuendusraie seost");
    else if (!shown("clearcut-activity")) missing.push("lageraiet");
  }
  if ((asksPurpose || (includes("uuendusraie") && includes("harvendusraie"))) && !shown("renewal-purpose")) {
    missing.push(includes("uuendusraie") || shown("renewal-family") ? "uuendusraie eesmärki" : "lageraie eesmärki");
  }
  if (includes("valgustusraie") && (!shown("lighting-family") || !shown("lighting-purpose"))) {
    missing.push(shown("lighting-family") ? "valgustusraie eesmärki"
      : shown("lighting-purpose") ? "valgustusraie liigitust" : "valgustusraiet");
  }
  if (includes("valgustusraie") && includes("harvendusraie") && !shown("maintenance-boundary")) {
    missing.push("puistu keskmise rinnasdiameetri piire");
  }
  if (includes("harvendusraie") && (!shown("thinning-family") || !shown("thinning-purpose"))) {
    missing.push(shown("thinning-family") ? "harvendusraie eesmärki"
      : shown("thinning-purpose") ? "harvendusraie liigitust" : "harvendusraiet");
  }
  if (!missing.length) return null;
  const detail = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} ega ${missing.at(-1)}`;
  return `Leitud allikad ei selgita ${detail}.`;
}

// Keep a separately framed practical question distinct from the legal
// comparison. Narrative context is not itself an unanswered question.
function contextualFellingComparison(query) {
  const sentences = String(query || "").trim().split(/(?<=[!?])\s+|(?<!\d\.)(?<=\.)\s+/u).filter(Boolean);
  if (sentences.length > 4) return null;
  const parts = splitIndependentQuestions(query) || sentences.flatMap((sentence) => {
    const boundary = /\s+(?:ja|ning)\s+(?=(?:(?:kui\s+(?:palju|suur|kaua|mitu|pikalt))|kumb\p{L}*|milline|millist|mida|miks|kuidas|kus|kust|millal|mis|kas)\b)/iu.exec(sentence);
    return boundary
      ? [sentence.slice(0, boundary.index).trim(), sentence.slice(boundary.index + boundary[0].length).trim()]
      : [sentence];
  });
  const comparisons = parts.map((part, index) => ({ index, subjects: plainFellingTypeComparisonSubjects(part) }))
    .filter(({ subjects }) => subjects.length >= 2);
  if (comparisons.length !== 1) return null;
  const { index, subjects } = comparisons[0];
  const otherQuestions = parts.map((question, partIndex) => ({ question, index: partIndex }))
    .filter(({ question, index: partIndex }) => partIndex !== index
      && (/^(?:(?:kui\s+(?:palju|suur|kaua|mitu|pikalt))|kumb\p{L}*|milline|millist|mida|miks|kuidas|kus|kust|millal|mis|kas)\b/iu.test(question) || /\?/u.test(question)));
  if (otherQuestions.length > 1) return null;
  return parts.length > 1 ? {
    subjects,
    primary: parts[index],
    secondary: otherQuestions[0]?.question || "",
    background: parts.filter((_, partIndex) => partIndex !== index && partIndex !== otherQuestions[0]?.index),
    secondaryFirst: otherQuestions.length > 0 && otherQuestions[0].index < index,
  } : null;
}

function isFellingSuitabilityQuestion(question) {
  const text = normalize(question);
  return /\b(?:kumb\w*|milline|millist)\b/u.test(text)
    && (/\b(?:sob\w*|valida|valiks\w*|eelist\w*|kasut\w*)\b/u.test(text)
      || (/\bkaib\b/u.test(text) && /\bhoold\w*\b/u.test(text) && /\b(?:mets|puistu)\w*\b/u.test(text)));
}

function measuredStandDiameter(query) {
  const matches = [...String(query || "").matchAll(/(?:^|[.!?]\s+)(?:noore\s+)?(?:puistu\s+)?keskmine\s+rinnasdiameeter\s*(?:on|:|=)\s*(\d{1,3}(?:[,.]\d{1,2})?)\s*(?:cm|sentimeetrit)(?!\p{L})/giu)];
  if (matches.length !== 1) return null;
  const value = Number(matches[0][1].replace(",", "."));
  return Number.isFinite(value) && value > 0 ? { value, text: matches[0][1] } : null;
}

function fellingApplicability(query, contextual, claims, supportedKinds) {
  const secondary = normalize(contextual?.secondary || "");
  if (!isFellingSuitabilityQuestion(secondary)
    || /\b(?:kaitseal\w*|hoiuala\w*|sihtkaitse\w*|piirang\w*|loodusreservaat\w*|lubat\w*|tohib|urask\w*|metsapoleng\w*)\b/u.test(normalize(query))
    || !["maintenance-boundary", "lighting-purpose", "thinning-purpose"].every((kind) => supportedKinds.has(kind))) return null;
  const boundary = claims.find((claim) => claim.kind === "maintenance-boundary")?.text || "";
  const limits = /valgustusraie\b[^;]*\bkuni\s+(\d{1,3})-sentimeetrilise[^;]*;\s*harvendusraie\b[^;]*\b(\d{1,3})-sentimeetrilise\s+ja\s+suurema/iu.exec(boundary);
  if (!limits) return null;
  const lighting = Number(limits[1]);
  const thinning = Number(limits[2]);
  const diameter = measuredStandDiameter(query);

  // Match a stated objective (or a clear lack of light) against the purposes
  // already witnessed for both practices. Stand age or species cannot select one.
  const background = contextual.background.map(normalize);
  const objectives = background.filter((text) => /\b(?:eesmark\w*|eesmaerg\w*|soovin|sooviksin|tahan|tahaksin)\b/u.test(text));
  if (/\b(?:et|parandamiseks|vahendamiseks|muutmiseks|reguleerimiseks|kujundamiseks)\b/u.test(secondary)) objectives.push(secondary);
  const goals = objectives.length ? objectives : background;
  let purposeClaim = null;
  if (!goals.some((text) => /\b(?:ei|pole|mitte|ega|voi|kas|kui)\b/u.test(text))) {
    const wantsLight = goals.some((text) =>
      /\b(?:varjut(?:ab|avad)|varju jaa(?:b|vad|ma|nud)|jaa(?:b|vad|ma|nud)(?: \w+){0,3} varju)\b/u.test(text)
      || (objectives.length && (/\b(?:rohkem|enam) valgust\b/u.test(text)
        || (/\bvalgus(?:tingimus|olu)\w*\b/u.test(text) && /\bparanda\w*\b/u.test(text)))));
    const wantsDensity = objectives.some((text) => /\btihedus\w*\b/u.test(text)
      && /\b(?:vahenda\w*|reguleeri\w*|muut\w*)\b/u.test(text));
    if (wantsLight !== wantsDensity) {
      const witnessed = wantsLight
        ? /\b(?:valgus ja toitetingimus\w*|valgus(?:tingimus|olu)\w*) parandamiseks\b/u
        : /\btihedus\w*(?: ja koosseis\w*)? reguleerimiseks\b/u;
      const [match, other] = claims.filter(({ kind, text }) =>
        (kind === "lighting-purpose" || kind === "thinning-purpose") && witnessed.test(normalize(text)));
      const isLighting = match?.kind === "lighting-purpose";
      if (match && !other && (!diameter || (isLighting ? diameter.value <= lighting : diameter.value >= thinning))) {
        const type = isLighting ? "valgustusraie" : "harvendusraie";
        const objective = wantsLight ? "parandada puude valgustingimusi" : "reguleerida puistu tihedust";
        purposeClaim = { ...match, text: `Kui eesmärk on ${objective}, vastab sellele eesmärgile ${type}. ${match.text}` };
      }
    }
  }

  const caveat = "Võrdle ka raie eesmärki ja muid tingimusi; see ei kinnita konkreetse raie lubatavust.";
  if (diameter) {
    const matchesLighting = diameter.value <= lighting;
    const matchesThinning = diameter.value >= thinning;
    if (matchesLighting && matchesThinning) {
      return { purposeClaim, clarification: `Kui puistu keskmine rinnasdiameeter on ${diameter.text} cm, on see mõlema raieliigi kirjelduse piiril. ${caveat}` };
    }
    if (matchesLighting !== matchesThinning) {
      const type = matchesLighting ? "valgustusraie" : "harvendusraie";
      return { purposeClaim, clarification: `Kui puistu keskmine rinnasdiameeter on ${diameter.text} cm, jääb see ${type} kirjeldatud suurusvahemikku. ${caveat}` };
    }
  }
  const overlap = lighting === thinning ? ` Täpselt ${lighting} cm on mõlema kirjelduse piir.` : "";
  return {
    purposeClaim,
    clarification: `Konkreetse puistu sobivuse hindamiseks mõõda puistu keskmist rinnasdiameetrit ja võrdle raie eesmärki. Valgustusraie kirjeldus on kuni ${lighting} cm; harvendusraie kirjeldus on alates ${thinning} cm.${overlap} ${caveat}`,
  };
}

function composeFellingTypeComparison(query, retrievalQuery, subjects, listing, { contextual = null } = {}) {
  const asksPurpose = asksForFellingComparisonPurpose(query);
  // The classification and each purpose must come from the same sources
  // that the listing handed to the reader, not the hidden candidate pool.
  const documents = evidenceDocumentsFromListing({ items: (listing.items || [])
    .filter((source) => source?._lawSection && resultMatchesFilters(source, listing.appliedFilters)) });
  const descriptions = currentLawFellingTypeComparisonClaims(subjects, documents);
  const sources = [...new Set(descriptions.map(({ sourceId, sourceUrl }) =>
    documents.find((source) => source.id === sourceId && source.url === sourceUrl)).filter(Boolean))];
  const secondary = contextual?.secondary || "";
  const suitability = isFellingSuitabilityQuestion(secondary);
  const componentGap = secondary
    ? `Leitud võrdlus ei kata küsimuse osa „${secondary.replace(/[?!.]+$/u, "")}”.`
    : "";
  const draft = composeSearchResponse(query, sources, {
    answerable: false,
    clarification: [fellingComparisonGap(subjects, new Set(), asksPurpose), componentGap].filter(Boolean).join(" ") || null,
    evidenceKind: "felling-type-comparison",
    total: Number(listing.total || 0),
  });
  if (secondary) {
    draft.evidence.missingFacets = suitability
      ? [{ label: "sobiv raieviis", requiredGroups: [["rinnasdiameeter", "diameeter"], ["valgustusraie"], ["harvendusraie"], ["eesmark"]] }]
      : ["järgmine küsimus"];
  }
  const sourceFor = (description) => draft.sources.find((source) =>
    source.id === description.sourceId && source.url === description.sourceUrl);
  const roleWitnesses = {};
  for (const description of descriptions) {
    const witness = lawDescriptionWitness(description, sourceFor(description));
    if (witness) roleWitnesses[description.kind] = witness;
  }
  const buildPack = (witnesses) => buildEvidencePack({
    sources: draft.sources,
    query: retrievalQuery,
    plan: { requiredRoles: Object.keys(witnesses), roleWitnesses: witnesses, requiredOnly: true },
  });
  let pack = buildPack(roleWitnesses);
  // If a reserved passage did not fit or could not be published, rebuild
  // with only the surviving roles; missing support never erases a sound side.
  if (!pack.complete && Object.keys(pack.roleWitnesses).length) pack = buildPack(pack.roleWitnesses);
  draft.evidence.sourceEvidencePack = pack;
  if (!evidencePackMatchesSources(pack, draft.sources)) return draft;

  const claims = descriptions.flatMap((description) => {
    const source = sourceFor(description);
    const witness = pack.roleWitnesses[description.kind];
    const text = readablePurpose(description);
    return source && witness && claimHasVisibleWitness(text, witness.passages, text, query)
      ? [{ kind: description.kind, text, citations: [source.citation] }]
      : [];
  });
  if (!claims.length) return draft;
  const supportedKinds = new Set(claims.map(({ kind }) => kind));
  const applicability = secondary && fellingApplicability(query, contextual, claims, supportedKinds);
  const contextGap = secondary
    ? applicability?.clarification
      || (suitability && !/\b(?:kaitseal\w*|hoiuala\w*|sihtkaitse\w*|piirang\w*|lubat\w*|tohib)\b/u.test(normalize(query))
        ? "Konkreetse puistu sobivust ei saa ainult nende mõistete võrdluse põhjal otsustada."
        : componentGap)
    : "";
  const comparisonGap = fellingComparisonGap(subjects, supportedKinds, asksPurpose);
  const displayedClaims = supportedKinds.has("maintenance-boundary")
    ? claims.filter(({ kind }) => kind !== "lighting-family" && kind !== "thinning-family")
    : claims;
  const purpose = applicability?.purposeClaim;
  if (purpose && claimHasVisibleWitness(purpose.text, pack.roleWitnesses[purpose.kind].passages, purpose.text, query)) {
    displayedClaims[displayedClaims.findIndex((claim) => claim.kind === purpose.kind)] = purpose;
  }
  const [intro, ...parts] = displayedClaims;
  const result = attachEvidenceExcerpts({
    ...draft,
    answer: {
      eyebrow: comparisonGap || contextGap ? "Osaline vastus" : "Allikapõhine vastus",
      title: draft.answer.title,
      intro: intro.text,
      introCitations: intro.citations,
      parts: parts.map(({ text, citations }) => ({ title: "", text, citations })),
      note: "",
      format: "compound",
    },
    clarification: [comparisonGap, contextGap].filter(Boolean).join(" ") || null,
    evidence: { ...draft.evidence, answerable: true, intentTemplate: true, compoundIntent: !secondary, fellingComparisonGap: comparisonGap },
  }, retrievalQuery, pack);
  if (!answerClaimsHaveVisibleWitnesses(result)) return draft;
  // The unresolved clause's period does not qualify separately cited figures.
  const claimQuestions = secondary ? displayedClaims.map(() => contextual.primary) : undefined;
  return rememberValidatedCompoundAnswer(result, retrievalQuery, claimQuestions);
}

// An independently framed question can use the normal deterministic evidence
// route, but only against the same visible listing and without fetching more
// material. Keep the already witnessed comparison if the other answer fails.
async function completeFellingComparison(baseline, contextual, retrievalQuery, listing, options) {
  const question = contextual?.secondary;
  const originalPack = baseline.evidence?.sourceEvidencePack;
  if (!question || baseline.evidence?.answerable !== true || !originalPack?.complete
    || /\b(?:kumb\w*|molem\w*|nende|neil|neid|selle|seda|need)\b/u.test(normalize(question))
    || assessSearchQuery(question).kind !== "answerable") return baseline;
  const visible = listing.items || [];
  const independent = await createPortalDraft(question, {
    ...options,
    deadlineAt: Date.now(),
    retrievalQuery: question,
    searchResults: { ...listing, items: visible, evidenceCandidates: visible },
  });
  if (independent.evidence?.answerable !== true || independent.clarification
    || !independent.answer?.intro || independent.answer.eyebrow === NO_ANSWER_EYEBROW
    || !draftMatchesListingAndFilters(independent, listing, listing.appliedFilters || {})
    || !answerCardAnswersQuery(independent, question) || !answerClaimsHaveVisibleWitnesses(independent)
    || !givesAskedAmount(question, answerCardText(independent))
    || !namesAskedAgeClass(question, answerCardText(independent))) return baseline;
  try {
    if (!assertAnswerAddressesQuery(answerCardText(independent), question)) return baseline;
  } catch {
    return baseline;
  }

  const cited = new Set([
    ...(independent.answer.introCitations || []),
    ...(independent.answer.parts || []).flatMap((part) => part.citations || []),
  ]);
  if (!cited.size) return baseline;
  const sources = [...baseline.sources];
  const citations = new Map();
  const roleWitnesses = { ...originalPack.roleWitnesses };
  for (const citation of cited) {
    const source = independent.sources.find((item) => item.citation === citation);
    const key = source && sourceWitnessKey(source);
    const witness = source && lawDescriptionWitness({ minimumText: source.evidenceExcerpt }, source);
    if (!key || !witness) return baseline;
    let target = sources.find((item) => sourceWitnessKey(item) === key);
    if (target && sourceEvidenceBinding(target).snapshotHash !== sourceEvidenceBinding(source).snapshotHash) return baseline;
    if (!target) {
      if (sources.length >= 10) return baseline;
      target = { ...source, citation: sources.length + 1 };
      sources.push(target);
    }
    citations.set(citation, target.citation);
    roleWitnesses[`independent-question-${citation}`] = witness;
  }
  const pack = buildEvidencePack({
    sources,
    query: retrievalQuery,
    plan: { requiredRoles: Object.keys(roleWitnesses), roleWitnesses, requiredOnly: true },
  });
  if (!pack.complete || !evidencePackMatchesSources(pack, sources)) return baseline;
  const mapCitations = (values) => (values || []).map((citation) => citations.get(citation)).filter(Boolean);
  const extraParts = (independent.answer.parts || []).map((part) => ({ ...part, citations: mapCitations(part.citations) }));
  const extraIntro = {
    title: "",
    text: independent.answer.intro,
    citations: mapCitations(independent.answer.introCitations),
  };
  const comparisonIntro = { title: "", text: baseline.answer.intro, citations: baseline.answer.introCitations };
  const comparisonGap = baseline.evidence.fellingComparisonGap;
  const answer = contextual.secondaryFirst ? {
    ...baseline.answer,
    intro: extraIntro.text,
    introCitations: extraIntro.citations,
    parts: [...extraParts, comparisonIntro, ...(baseline.answer.parts || [])],
  } : {
    ...baseline.answer,
    parts: [...(baseline.answer.parts || []), extraIntro, ...extraParts],
  };
  answer.eyebrow = comparisonGap ? "Osaline vastus" : "Allikapõhine vastus";
  answer.note = [baseline.answer.note, independent.answer.note].filter(Boolean).join(" ");
  const result = attachEvidenceExcerpts({
    ...baseline,
    sources,
    answer,
    clarification: comparisonGap || null,
    evidence: { ...baseline.evidence, sourceEvidencePack: pack, missingFacets: [], compoundIntent: true },
  }, retrievalQuery, pack);
  if (!answerClaimsHaveVisibleWitnesses(result)) return baseline;
  const comparisonQuestions = baseline.evidence.compoundValidation.claimQuestions;
  const extraQuestions = [question, ...extraParts.map(() => question)];
  const claimQuestions = contextual.secondaryFirst
    ? [...extraQuestions, ...comparisonQuestions]
    : [...comparisonQuestions, ...extraQuestions];
  return rememberValidatedCompoundAnswer(result, retrievalQuery, claimQuestions);
}

function composeRegenerationLawFallback(query, retrievalQuery, listing, { now = Date.now() } = {}) {
  const scope = shelterwoodRegenerationQuestion(retrievalQuery);
  if (!scope) return null;
  const documents = evidenceDocumentsFromListing({ items: (listing?.items || [])
    .filter((source) => source?._lawSection && resultMatchesFilters(source, listing.appliedFilters)) }, { now });
  const descriptions = currentLawRegenerationClaims(documents, { now })
    .filter((claim) => claim.kind === "regeneration-condition"
      || (scope.nextStage && claim.kind === "regeneration-interval")
      || (scope.ecology && claim.kind === "regeneration-purpose"));
  if (!descriptions.length || (!scope.nextStage && !descriptions.some((claim) => claim.kind === "regeneration-condition"))) return null;
  const sources = [...new Set(descriptions.map(({ sourceId, sourceUrl }) =>
    documents.find((source) => source.id === sourceId && source.url === sourceUrl)).filter(Boolean))];
  const draft = composeSearchResponse(query, sources, {
    answerable: false, evidenceKind: "law-regeneration", total: Number(listing?.total || 0),
  });
  const roleWitnesses = {};
  const claims = descriptions.flatMap((description) => {
    const source = draft.sources.find((item) => item.id === description.sourceId && item.url === description.sourceUrl);
    const witness = lawDescriptionWitness(description, source);
    if (!source || !witness || !claimHasVisibleWitness(description.text, witness.passages, description.text, retrievalQuery)) return [];
    roleWitnesses[description.kind] = witness;
    return [{ ...description, citation: source.citation }];
  });
  if (!claims.length || (!scope.nextStage && !claims.some((claim) => claim.kind === "regeneration-condition"))) return null;
  const pack = buildEvidencePack({
    sources: draft.sources,
    query: retrievalQuery,
    plan: { requiredRoles: Object.keys(roleWitnesses), roleWitnesses, requiredOnly: true },
  });
  if (!pack.complete || !evidencePackMatchesSources(pack, draft.sources)) return null;
  const intervalAvailable = claims.some((claim) => claim.kind === "regeneration-interval");
  const conditionAvailable = claims.some((claim) => claim.kind === "regeneration-condition");
  const notes = [];
  if (scope.nextStage && !intervalAvailable) notes.push("Nõutav ajavahemik ei selgu nähtavast väljavõttest.");
  if (scope.nextStage && !conditionAvailable) notes.push("See on üks tingimus. Muud vajalikud tingimused ei selgu nähtavast väljavõttest.");
  if (scope.ecology) notes.push("Need sätted ei ütle, kui kiiresti või edukalt mets uueneb.");
  const [intro, ...parts] = claims;
  const answer = {
    eyebrow: !scope.ecology && intervalAvailable && conditionAvailable ? "Allikapõhine vastus" : "Osaline vastus",
    title: draft.answer.title,
    intro: intro.text,
    introCitations: [intro.citation],
    parts: parts.map((claim) => ({ title: "", text: claim.text, citations: [claim.citation] })),
    note: notes.join(" "),
    format: "compound",
  };
  const result = attachEvidenceExcerpts({
    ...draft, answer, clarification: null,
    evidence: { ...draft.evidence, answerable: true, intentTemplate: true, compoundIntent: true, sourceEvidencePack: pack },
  }, retrievalQuery, pack);
  return answerClaimsHaveVisibleWitnesses(result) ? rememberValidatedCompoundAnswer(result, retrievalQuery) : null;
}


// A model may use a current visible passage that independently passes the
// question coverage checks, even when the stricter extract selector misses it.
// Admission never publishes the passage or skips model claim validation.
function descriptiveModelCandidate(query, documents) {
  const terms = queryTerms(query);
  if (asksForPreciseQuantity(query) || asksForDuration(query)
    || splitIndependentQuestions(query) || comparisonSubjects(query).length
    || queryNeedsFreshness(query) || /\b(?:19|20)\d{2}\b/u.test(normalize(query))
    || (!isCausalModalQuestion(query) && /\b(?:tohib|tohi|voib|voivad|lubat\w*|keelat\w*)\b/u.test(normalize(query)))) return null;
  if (!terms.some((term) => term.length >= 5 && !["andmed", "keskkond", "seire", "mets"].includes(term))) return null;
  return documents.find((document) => document?.sourceTier === "official"
    && document.evidencePolicy !== "route-only" && document._answerEvidenceEligible !== false
    && !document._lawSection && !document._focusedLawTerm && !document._focusedLawTopic
    && !/riigiteataja\.ee/iu.test(String(document.url || ""))
    && [document.summary, document.content].filter(Boolean).flatMap(splitTextPassages).some((passage) => {
      if (passage.length < 35 || passageDisclaimsEvidence(passage)) return false;
      try {
        return assertAnswerAddressesQuery(passage, query);
      } catch {
        return false;
      }
    })) || null;
}

function composeOrdinaryOpenReading(query, reading, total, preceding = []) {
  if (!reading) return null;
  const draft = composeSearchResponse(query, [...preceding, reading.document], {
    answerable: true, evidenceKind: reading.reviewedDescription ? "reviewed-open-description" : "broad-grounded-answer", total,
    ...(reading.impactReading ? { quality: { answerIntent: "multi-source-synthesis" } } : {}),
  });
  const source = draft.sources.at(-1);
  const pack = buildEvidencePack({
    query,
    sources: draft.sources,
    plan: {
      kind: reading.reviewedDescription ? "reviewed-open-description" : "ordinary-open-reading",
      requiredRoles: reading.reviewedDescription ? ["subject", "open-passage"] : ["open-passage"],
      requiredOnly: true,
      roleWitnesses: {
        ...(reading.reviewedDescription ? { subject: { documentId: source.id, ...sourceEvidenceBinding(source), passages: [reading.subject] } } : {}),
        "open-passage": {
          documentId: source.id,
          ...sourceEvidenceBinding(source),
          passages: reading.passages,
        },
      },
    },
  });
  if (!evidencePackMatchesSources(pack, draft.sources)) return null;
  draft.evidence.sourceEvidencePack = pack;
  if (reading.impactReading) draft.evidence.generalPassageReading = true;
  const noAnswer = {
    ...draft,
    answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO },
  };
  if (!reading.exact) return attachEvidenceExcerpts(noAnswer, query, pack);
  // Checked directed operands establish relevance without repeating every
  // question word. Still require the exact permitted, visible passage below.
  // A quote lane reading is relevant by the model's relation judgement, which
  // replaces the question root test here and nowhere else.
  if (!reading.scopedPartial && !reading.impactReading && !reading.quoteAnchored) {
    try {
      assertAnswerAddressesQuery(reading.text, reading.coverageQuery);
    } catch {
      return attachEvidenceExcerpts(noAnswer, query, pack);
    }
  }
  const missingFacets = reading.missingFacets || [];
  const missingFactors = reading.factorReading ? missingFacets.filter((index) => index !== reading.conditionIndex) : [];
  const missingNote = reading.factorReading ? [
    missingFactors.length ? `Leitud lõik ei selgita ${missingFactors.length === 1 ? "teguri" : "tegurite"} ${missingFactors.map((index) => `nr ${index}`).join(" ja ")} mõju.` : "",
    missingFacets.includes(reading.conditionIndex) ? "Leitud lõik ei kinnita, et kirjeldatud mõju kehtib küsitud tingimustes." : "",
  ].filter(Boolean).join(" ") : missingFacets.length
    ? `Vastuseta jäi küsimuse ${missingFacets.length === 1 ? "osa" : "osad"} ${missingFacets.map((index) => `nr ${index}`).join(", ")}.`
    : "";
  const witnessed = finalizeVisibleAnswerWitnesses({
    ...draft,
    answer: {
      ...draft.answer,
      eyebrow: reading.scopedPartial || reading.quoteAnchored || missingFacets.length ? "Osaline vastus" : "Allikapõhine vastus",
      intro: reading.text,
      introCitations: [source.citation],
      note: reading.reviewedDescription ? (reading.contextLimited
        ? "Euroopa juhend kirjeldab üldist teemat ega kinnita eraldi küsitud olukorda."
        : "Väljavõte on Euroopa vabatahtlikust juhendist.")
        : reading.quoteAnchored ? [QUOTE_PARTIAL_NOTE, missingNote].filter(Boolean).join(" ")
        : reading.scopedPartial ? "Üldine lähenemine vabatahtlikust juhendist. Väljavõte ei määra konkreetse ala kaitsevõtteid." : missingNote,
    },
  }, query, pack);
  if (witnessed.answer.intro !== reading.text || (!reading.quoteAnchored && !answerCardAnswersQuery(witnessed, query))
    || !answerClaimsHaveVisibleWitnesses(witnessed)) return attachEvidenceExcerpts(noAnswer, query, pack);
  witnessed.evidence.openReadingCoverageQuery = reading.coverageQuery;
  if (reading.impactReading) witnessed.evidence.openImpactRetained = true;
  if (missingFacets.length) witnessed.evidence.openImpactMissingFacets = missingFacets;
  if (reading.quoteAnchored) witnessed.evidence.quoteAnchoredPartial = true;
  return witnessed;
}

function composeInventoryReading(query, retained, total) {
  const readings = selectInventoryReadings(query, retained);
  if (!readings.length) return null;
  const kind = "scoped-inventory-reading";
  const draft = composeSearchResponse(query, readings.map(({ document }) => document), { answerable: true, evidenceKind: kind, total });
  const pack = buildEvidencePack({
    sources: draft.sources,
    query,
    plan: {
      kind,
      requiredOnly: true,
      requiredRoles: readings.map(({ role }) => role),
      roleWitnesses: Object.fromEntries(readings.map(({ role, text }, index) => {
        const source = draft.sources[index];
        return [role, { documentId: source.id, ...sourceEvidenceBinding(source), passages: [text] }];
      })),
    },
  });
  if (!evidencePackMatchesSources(pack, draft.sources) || pack.entries.length !== readings.length) return null;
  // Two general witnesses do not establish an effect for a particular species
  // or site. Keep the scope of the ecological reading even with both roles.
  const partial = readings.some((reading) => reading.partial);
  draft.answer = {
    ...draft.answer,
    eyebrow: partial ? "Osaline vastus" : "Allikapõhine vastus",
    intro: readings[0].text,
    introCitations: [1],
    parts: readings.slice(1).map(({ text }, index) => ({ title: "", text, citations: [index + 2] })),
    note: !partial ? "" : readings[0].role === "inventory-definition"
      ? "See määratlus ei selgita ökoloogilist mõju."
      : "Juhend kirjeldab metsakihtide üldist rolli. Allikad ei näita, kuidas muutub kindla liigi elupaik või mis juhtub konkreetsel metsaalal.",
  };
  draft.evidence = { ...draft.evidence, intentTemplate: true, sourceEvidencePack: pack };
  const checked = finalizeVisibleAnswerWitnesses(draft, query, pack);
  return checkedInventoryReading(checked, query) ? checked : null;
}

function checkedInventoryReading(draft, query) {
  if (draft.evidence?.kind !== "scoped-inventory-reading") return false;
  const pack = draft.evidence.sourceEvidencePack;
  if (!evidencePackMatchesSources(pack, draft.sources)) return false;
  const readings = selectInventoryReadings(query, draft.sources);
  const claims = [
    { text: draft.answer?.intro, citations: draft.answer?.introCitations },
    ...(draft.answer?.parts || []),
  ];
  return readings.length > 0 && readings.length === claims.length
    && readings.every(({ role, document, text }, index) => {
      const witness = pack.roleWitnesses[role];
      return witness?.witnessKey === sourceWitnessKey(document) && witness.passages.length === 1
        && witness.passages[0] === text && claims[index].text === text
        && claims[index].citations?.length === 1 && claims[index].citations[0] === document.citation;
    }) && answerClaimsHaveVisibleWitnesses(draft);
}

function retainedOrdinaryEvidence(listing) {
  const pageSize = Number.isInteger(listing?.pageSize) && listing.pageSize > 0 ? listing.pageSize : 12;
  return (listing?.evidenceCandidates || listing?.items || [])
    .slice(0, Math.min(36, pageSize * 3))
    .filter((source) => !QUERY_BOUND_ADAPTER_RETRIEVALS.has(source.retrieval)
      && source.retrieval !== "official-federated-search"
      && resultMatchesFilters(source, listing?.appliedFilters || {}));
}

const generalReadingMenus = new WeakMap();

function composeGeneralPassageReading(query, retained, total) {
  let prepareMenu;
  const sources = selectGeneralReadingSources(query, retained, {
    onPrepare: (prepare) => { prepareMenu = prepare; },
  });
  if (!sources.length) return null;
  const draft = composeSearchResponse(query, sources, {
    answerable: true, evidenceKind: "broad-grounded-answer", total,
  });
  const pack = buildEvidencePack({ sources: draft.sources, query, plan: { kind: "general-passage-reading" } });
  if (!pack.complete || pack.entries.length !== draft.sources.length || !evidencePackMatchesSources(pack, draft.sources)) return null;
  if (prepareMenu) generalReadingMenus.set(pack, prepareMenu);
  draft.answer = { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [] };
  draft.evidence = { ...draft.evidence, generalPassageReading: true, generalReadingMenu: true, sourceEvidencePack: pack };
  return draft;
}

// A question whose forest compound the vocabulary does not recognise may still
// be a plain definition or description request. It opens the ordinary route
// only when a retained, permitted source passage names every query root, so a
// passage that covers part of the question cannot carry the rest.
function retainedReadingCoversEveryRoot(query, retained) {
  if (!allowsGeneralModelReading(query)) return false;
  const roots = queryTerms(query);
  if (!roots.length) return false;
  const reading = composeGeneralPassageReading(query, retained, 0);
  return Boolean(reading?.evidence.sourceEvidencePack.entries.some(({ content }) => (
    roots.every((root) => textHasQueryRoot(content, root))
  )));
}

// The larger menu exists only for this one provider attempt. The original
// draft remains the timeout, stream and deterministic fallback snapshot.
function generalReadingProviderMenu(query, draft) {
  const anchors = draft.sources || [];
  const selected = generalReadingMenus.get(draft.evidence.sourceEvidencePack)?.() || [];
  if (!anchors.length || anchors.some((source, index) => (
    sourceWitnessKey(source) !== sourceWitnessKey(selected[index])
  ))) return null;
  const extras = selected.slice(anchors.length);
  if (!extras.length) return null;
  const buildMenu = (sources) => {
    const candidatePack = buildEvidencePack({
      sources, query, plan: { kind: "general-passage-reading", wide: true },
    });
    const external = externalModelEvidencePack(candidatePack, sources);
    return candidatePack.complete && external && external.entries.length === sources.length
      && external.entries.every((entry) => entry.content)
      && evidencePackMatchesSources(external, sources) ? external : null;
  };
  let sources = [...anchors, ...extras.map((source, index) => ({
    ...source, citation: anchors.length + index + 1,
  }))];
  let pack = buildMenu(sources);
  if (!pack) {
    sources = anchors;
    for (const source of extras) {
      const candidateSources = [...sources, { ...source, citation: sources.length + 1 }];
      const candidatePack = buildMenu(candidateSources);
      if (!candidatePack) continue;
      sources = candidateSources;
      pack = candidatePack;
    }
  }
  if (!pack || sources === anchors) return null;
  return {
    draft: { ...draft, sources, evidence: { ...draft.evidence, sourceEvidencePack: pack } },
    pack,
  };
}

// Keep the admitted ordinary reader window intact so an adjacent qualification
// cannot be dropped. The proposition proof and ordinary validator must both
// accept the exact copied wording.
function recoverOrdinaryReading(query, modelDraft, baseline, pack, listing, filters, checkVisible) {
  if (!listing?.items?.length || !evidencePackMatchesSources(pack, baseline.sources)
    || externalModelEvidencePack(pack, baseline.sources) !== pack) return null;
  const visible = new Set(listing.items.map(publicSourceWitnessKey).filter(Boolean));
  for (const entry of pack.entries) {
    const source = baseline.sources.find((item) => item.citation === entry.citation);
    if (!source || !visible.has(publicSourceWitnessKey(source))
      || source.url !== entry.url || (source.locator || null) !== (entry.locator || null)) continue;
    const sentences = splitTextSentences(entry.content);
    const text = sentences.join(" ");
    // The existing ordinary reader selects at most four sentences and 700
    // characters. Keep that whole window, including any qualification.
    if (!sentences.length || sentences.length > 4 || text.length > 700
      || sentences.some((sentence) => !hasCompleteSentenceEnding(sentence))
      || text !== entry.content.trim()
      || !citedPropositionCoverage(query, [{ text, citations: [entry.citation] }], pack)) continue;
    // A standalone sentence that contributes no requested relationship cannot
    // be the lead of a source answer. Decline the entire window rather than
    // cutting it, since an otherwise redundant sentence may qualify it.
    if (sentences.length > 1 && sentences.some((_, omitted) => citedPropositionCoverage(query, [{
      text: sentences.filter((__, index) => index !== omitted).join(" "), citations: [entry.citation],
    }], pack))) continue;
    const validation = validateGroundedAnswer({
      intro: text, intro_citations: [entry.citation], parts: [],
    }, modelDraft, query, pack);
    if (validation.answer?.intro !== text || validation.answer.note
      || validation.answer.parts.length || validation.acceptedClaims.length !== 1
      || validation.answer.introCitations.length !== 1
      || validation.answer.introCitations[0] !== entry.citation) continue;
    const candidate = finalizeVisibleAnswerWitnesses({
      ...baseline,
      answer: { ...validation.answer, eyebrow: "Allikapõhine vastus" },
      clarification: null,
      evidence: { ...baseline.evidence, sourceEvidencePack: pack },
    }, query, pack);
    if (candidate.answer?.intro === text && candidate.answer.introCitations?.length === 1
      && candidate.answer.introCitations[0] === entry.citation
      && draftMatchesListingAndFilters(candidate, listing, filters) && !checkVisible(candidate)) return candidate;
  }
  return null;
}

// A labelled partial answer made only of source sentences that the model
// offered as quotes. The model's own wording is never displayed. The offered
// sentences must pass the deterministic quote checks against the very pack the
// provider saw, and the shown card must pass the same single source proof as
// any ordinary reading. The lexical question root test is replaced here by the
// model's relation judgement; no other check is waived.
function composeQuoteAnchoredPartial(query, proposals, menuSources, pack, listing, filters) {
  // The code is a fixed reason word for the attempt log, never text.
  if (!quoteLaneAllowsQuery(query)) return { draft: null, code: "intent-floor" };
  if (!proposals?.length) return { draft: null, code: "no-quotes" };
  if (!quotePackIsCurrent(pack, menuSources)) return { draft: null, code: "pack-stale" };
  const { selected, code } = decideAnchoredQuotes(proposals, pack, menuSources);
  if (!selected) return { draft: null, code };
  const document = menuSources.find((source) => source.citation === selected.citation);
  const text = `${QUOTE_LEAD} ${selected.text}`;
  const candidate = composeOrdinaryOpenReading(query, {
    document, exact: true, quoteAnchored: true, text, passages: selected.passages, coverageQuery: query,
  }, Number(listing?.total || 1));
  return candidate?.evidence?.quoteAnchoredPartial === true && candidate.answer.intro === text
    && candidate.answer.introCitations?.length === 1 && !candidate.answer.parts.length
    && draftMatchesListingAndFilters(candidate, listing, filters)
    ? { draft: candidate, code: "published" } : { draft: null, code: "visible-rejected" };
}

// One line per ordinary reader attempt: counts and fixed reason words only. It
// never carries the question, a source sentence, a quote or a model reply.
function logOrdinaryAttempt(fields) {
  console.warn(JSON.stringify({ event: "ordinary-attempt", ...fields }));
}

function composeNumericInclusionReading(query, retained, total) {
  const reading = selectNumericInclusionReading(query, retained)
    || selectCountedComponentReading(query, retained);
  if (!reading) return null;
  const draft = composeSearchResponse(query, [reading.document], {
    answerable: true, evidenceKind: "reviewed-official-source", total,
  });
  const source = draft.sources[0];
  const pack = buildEvidencePack({
    query, sources: draft.sources,
    plan: {
      kind: "numeric-inclusion-reading", requiredRoles: ["open-passage"], requiredOnly: true,
      roleWitnesses: { "open-passage": {
        documentId: source.id, ...sourceEvidenceBinding(source), passages: [reading.sentence],
      } },
    },
  });
  if (!pack.complete || !evidencePackMatchesSources(pack, draft.sources)) return null;
  const checked = finalizeVisibleAnswerWitnesses({
    ...draft,
    answer: {
      ...draft.answer, eyebrow: reading.classification ? "Allikapõhine vastus" : "Osaline vastus",
      intro: reading.text, introCitations: [source.citation], parts: [],
      note: reading.classification ? "" : "Allika väljavõte ei kinnita, kas küsitud rühm on arvu sees.",
    },
    evidence: { ...draft.evidence, intentTemplate: true, sourceEvidencePack: pack },
  }, query, pack);
  if (checked.answer.intro !== reading.text || !answerClaimsHaveVisibleWitnesses(checked)) return null;
  return rememberValidatedCompoundAnswer(checked, query);
}

/** Internal draft builder. Its source admission metadata remains private. */
export async function createPortalDraft(query, {
  deadlineAt,
  signal,
  retrievalQuery = query,
  searchResults,
  sort = searchResults?.appliedFilters?.sort || "relevance",
  clientKey = "unknown",
} = {}) {
  throwIfRequestAborted(signal);
  const rawRetrievalQuery = retrievalQuery;
  if (retrievalQuery === query) retrievalQuery = noticeFilingCandidate(query) || retrievalQuery;
  const listing = searchResults || await prepareRankedSearchResults(rawRetrievalQuery, {
    page: 1,
    pageSize: 12,
    deadlineAt,
    signal,
    clientKey,
    filters: { sort },
  });
  const templateQuery = noticeFilingCandidate(query) || query;
  const compoundPlan = compoundTemplatePlan(templateQuery);
  const fellingTypes = plainFellingTypeComparisonSubjects(templateQuery);
  const contextualComparison = fellingTypes.length ? null : contextualFellingComparison(templateQuery);
  const comparedFellingTypes = fellingTypes.length ? fellingTypes : contextualComparison?.subjects || [];
  if (!compoundPlan && comparedFellingTypes.length && assessSearchQuery(templateQuery).kind === "answerable") {
    const baseline = composeFellingTypeComparison(query, retrievalQuery, comparedFellingTypes, listing, {
      contextual: contextualComparison,
    });
    return completeFellingComparison(baseline, contextualComparison, retrievalQuery, listing, { signal, sort, clientKey });
  }
  const intentClassification = analyzeQueryIntent(templateQuery);
  const mayReadGeneral = !compoundPlan && query === retrievalQuery
    && !queryNeedsFreshness(query) && !asksForPreciseQuantity(query) && !asksForDuration(query)
    && assessSearchQuery(query).kind === "answerable";
  const mayReadOrdinary = mayReadGeneral && !splitIndependentQuestions(query);
  const candidates = conventionalEvidenceDocumentsFromListing(listing, retrievalQuery)
    .filter((document) => !isPermissionFocusedLawCandidate(document, intentClassification.intent));
  const statutoryGuidance = naturalRegenerationGuidance(retrievalQuery, candidates)
    || protectedLandGuidance(retrievalQuery, candidates);
  const practicalGuidance = statutoryGuidance || practicalForestryGuidance(retrievalQuery, candidates);
  const practicalAnswer = composePracticalGuidance(
    query, retrievalQuery, candidates, practicalGuidance, Number(listing.total || candidates.length),
    { allowModel: !statutoryGuidance },
  );
  if (practicalAnswer) return practicalAnswer;
  const retained = mayReadGeneral ? retainedOrdinaryEvidence(listing) : [];
  // Select the permission-bound passage from the retained listing first.
  // A narrower answer rank then cannot erase one answered facet of a question.
  const impactReading = mayReadOrdinary && retained.length
    ? composeOrdinaryOpenReading(query, selectRetainedImpactReading(query, retained), Number(listing.total || candidates.length))
    : null;
  let openReading = null;
  if (mayReadOrdinary && !forestEvidenceIntent(query)) {
    let remaining = retained;
    const preceding = [];
    for (let attempt = 0; attempt < 3 && remaining.length; attempt += 1) {
      const reading = selectOrdinaryOpenEvidence(query, remaining);
      if (!reading) break;
      const prior = preceding.filter((source) => source.id !== reading.document.id
        && sourceWitnessKey(source) !== sourceWitnessKey(reading.document));
      const candidate = composeOrdinaryOpenReading(query, reading, Number(listing.total || candidates.length), prior);
      if (candidate && !openReading) openReading = candidate;
      if (candidate && candidate.answer.eyebrow !== NO_ANSWER_EYEBROW) return candidate;
      preceding.push(reading.document);
      const witness = sourceWitnessKey(reading.document);
      remaining = remaining.filter((source) => sourceWitnessKey(source) !== witness);
    }
  }
  // Route-only federated cards stay visible as discovery results but cannot
  // become answer evidence. Hydrate only independently eligible sources so a
  // search never spends six page requests on cards discarded immediately.
  const rankingOptions = { sort, now: Date.now() };
  const retainedPlan = currentListingEvidencePlan(listing, retrievalQuery, candidates, sort);
  const focusedLawCandidate = candidates.find((document) => document._focusedLawTerm);
  const topicalLawCandidate = focusedLawCandidate ? null : candidates.find((document) => document._focusedLawTopic);
  const portalRanked = retainedPlan ? candidates : rankPortalDocuments(retrievalQuery, candidates, rankingOptions);
  // Keep the named rule section beside its reviewed lead instead of letting
  // ranking bury the only paragraph that answers the rule question.
  const topicalLawAt = Math.max(0, Math.min(1, portalRanked.indexOf(topicalLawCandidate)));
  const withoutTopicalLaw = topicalLawCandidate
    ? portalRanked.filter((document) => document.id !== topicalLawCandidate.id)
    : portalRanked;
  const ranked = focusedLawCandidate
    ? [focusedLawCandidate, ...portalRanked.filter((document) => document.id !== focusedLawCandidate.id)]
    : topicalLawCandidate
      ? [...withoutTopicalLaw.slice(0, topicalLawAt), topicalLawCandidate, ...withoutTopicalLaw.slice(topicalLawAt)]
      : portalRanked;
  const hydrationBudget = remainingBudget(deadlineAt, 7_000);
  const ordinaryCandidates = retainedPlan
    ? ranked.filter((source) => retainedPlan.supportingDocumentIds.includes(source.id))
    : ranked.slice(0, 10);
  const compoundCandidates = compoundPlan
    ? selectIntentTemplateDocuments(templateQuery, intentClassification, ranked, compoundPlan)
    : [];
  const candidateKeys = new Set();
  const answerCandidates = [...compoundCandidates, ...ordinaryCandidates].filter((source) => {
    const key = sourceWitnessKey(source) || source.id;
    if (!key || candidateKeys.has(key)) return false;
    candidateKeys.add(key);
    return true;
  }).slice(0, 10);
  const hydratedTop = retainedPlan ? answerCandidates : hydrationBudget >= 500
    ? await hydrateOfficialDocuments(answerCandidates.slice(0, 6), 6, {
      timeoutMs: Math.min(2_000, hydrationBudget),
      signal,
    })
    : answerCandidates.slice(0, 6);
  throwIfRequestAborted(signal);
  // IDs describe logical catalogue entries, not transport identity. A typed
  // dataset and its human landing page may deliberately have related IDs, and
  // a future malformed duplicate must never replace evidence from another URL.
  // Re-associate hydration only with the same canonical HTTPS resource.
  const hydrated = reassociateHydratedDocuments(answerCandidates, hydratedTop);
  const eligibleHydrated = evidenceDocumentsFromListing({ items: hydrated }, { query: retrievalQuery });
  const currentPlan = retainedPlan && currentListingEvidencePlan(listing, retrievalQuery, eligibleHydrated, sort);
  const reranked = currentPlan ? eligibleHydrated : rankPortalDocuments(retrievalQuery, eligibleHydrated, rankingOptions);
  const forestBalance = composeForestHarvestBalanceAnswer(retrievalQuery, reranked, query);
  const conventionalQuality = currentPlan ? {} : assessEvidence(retrievalQuery, reranked);
  const plannedEvidence = currentPlan || selectAnswerEvidence(retrievalQuery, reranked, { ...rankingOptions, preRanked: true });
  const directOverview = (() => {
    const source = directPortalOverviewSource(retrievalQuery) || directPortalReportSource(retrievalQuery);
    if (!source) return null;
    return reranked.find((document) => document.id === source.id
      || sameSourceResource(document.url, source.url)) || null;
  })();
  const mandateTerms = queryTerms(query);
  const mandateOrganizationQuery = /^mida\s+teeb\s+/u.test(normalize(query))
    && mandateTerms.length === 1
    && ["keskkonnaamet", "keskkonnaagentuur", "kliimaministeerium", "rmk"].includes(mandateTerms[0]);
  const plannedMandateOk = !mandateOrganizationQuery
    || (plannedEvidence?.passages || []).some((passage) => textHasQueryRoot(passage, mandateTerms[0])
      && /\b(?:teeb|tegevus\w*|ulesanne\w*|ülesanne\w*|haldab|korraldab|vastutab|pakub)\b/u.test(normalize(passage)));
  const focusedLawDocument = reranked.find((document) => document._focusedLawTerm || document._focusedLawTopic) || null;
  const quality = directOverview
    ? {
      ...conventionalQuality,
      strong: true,
      answerable: true,
      directDocumentId: directOverview.id,
      answerIntent: "portal-overview",
      supportingDocumentIds: [directOverview.id],
    }
    : plannedEvidence?.strong && plannedMandateOk
    ? {
      ...conventionalQuality,
      strong: true,
      answerable: true,
      directDocumentId: plannedEvidence.directDocumentId,
      answerIntent: plannedEvidence.kind,
      supportingDocumentIds: plannedEvidence.supportingDocumentIds,
    }
    : ["forest-area-method", "forest-overview"].includes(plannedEvidence?.kind) || plannedEvidence?.requiresStrictScopeEvidence
      ? {
        ...conventionalQuality,
        strong: false,
        directDocumentId: null,
        answerIntent: plannedEvidence.kind,
        supportingDocumentIds: [],
      }
    : focusedLawDocument
      ? {
        ...conventionalQuality,
        answerable: true,
        broad: true,
        directDocumentId: focusedLawDocument.id,
        broadDocumentId: focusedLawDocument.id,
      }
    : conventionalQuality;

  // A species comparison needs its own year and unit witness. A general
  // forestry overview cannot replace it when that source is unavailable.
  const missingSpeciesWitness = plannedEvidence?.kind === "pine-versus-spruce" && !plannedEvidence.strong;
  if (missingSpeciesWitness) {
    quality.strong = false;
    quality.answerable = false;
    quality.broad = false;
    quality.directDocumentId = null;
    quality.broadDocumentId = null;
    quality.supportingDocumentIds = [];
  }

  if (mandateOrganizationQuery && !plannedMandateOk) {
    quality.strong = false;
    quality.answerable = false;
    quality.directDocumentId = null;
    quality.supportingDocumentIds = [];
  }

  // A qualitative question with several on-topic official documents may be
  // answered by a cited synthesis even when no single passage answers it
  // alone. Quantity and year questions keep the strict single-passage path,
  // and a reviewed intent template or a focused law section still wins.
  const directAnswerDocument = quality.directDocumentId
    ? reranked.find((document) => document.id === quality.directDocumentId) || null
    : null;
  const lawOnlyAnswer = Boolean(directAnswerDocument?._lawSection
    || /riigiteataja\.ee/iu.test(String(directAnswerDocument?.url || "")));
  const synthesisDocuments = !forestBalance && !missingSpeciesWitness
    && (quality.answerable !== true || (lawOnlyAnswer && asksForImpact(retrievalQuery)))
    ? multiSourceSynthesisDocuments(retrievalQuery, reranked) || []
    : [];
  if (synthesisDocuments.length) {
    quality.strong = false;
    quality.answerable = true;
    quality.synthesis = true;
    quality.broad = true;
    quality.directDocumentId = synthesisDocuments[0].id;
    quality.broadDocumentId = synthesisDocuments[0].id;
    quality.supportingDocumentIds = synthesisDocuments.map((document) => document.id);
    quality.answerIntent = "multi-source-synthesis";
  }
  // Keep the existing strict plans authoritative. Unlike a descriptive
  // candidate, an open explanation already has an exact checked passage.
  // It can remain as a cited extract if model generation fails.
  const mayUseCausalPassage = isCausalModalQuestion(retrievalQuery)
    && plannedEvidence?.strong === false && plannedEvidence.requiresStrictScopeEvidence !== true
    && !plannedEvidence.missingEvidenceRequirements?.length;
  const mayUseOpenEvidence = !quality.answerable && (!plannedEvidence || mayUseCausalPassage)
    && !forestBalance && !compoundPlan && !missingSpeciesWitness;
  const explanation = mayUseOpenEvidence ? selectOpenExplanationEvidence(retrievalQuery, reranked) : null;
  const modelOnlyCandidate = explanation?.document
    || (mayUseOpenEvidence ? descriptiveModelCandidate(retrievalQuery, reranked) : null);
  if (modelOnlyCandidate) {
    quality.answerable = true;
    quality.modelOnly = !explanation;
    quality.directDocumentId = modelOnlyCandidate.id;
  }


  // Does the ranked set actually carry the question's subject? This decides
  // whether the answer may claim to have found "related official results" or
  // must report that no suitable official evidence exists at all. The visible
  // listing counts too: it is the set the user can open.
  const subjectCovered = Boolean(forestBalance)
    || quality.answerable
    || rankedSetCoversSubject(query, [
      ...reranked,
      ...conventionalEvidenceDocumentsFromListing(listing, retrievalQuery),
    ]);
  const intentTemplateDocuments = selectIntentTemplateDocuments(templateQuery, intentClassification, reranked, compoundPlan);
  const allPlannedAnswerDocuments = answerEvidenceDocuments(reranked, plannedEvidence, forestBalance);
  const compositeRequiredIds = plannedEvidence?.kind === "forest-area-method"
    && !plannedEvidence.strong
    ? new Set(forestryIntentServiceDocumentIds(retrievalQuery))
    : null;
  const plannedAnswerDocuments = plannedEvidence?.requiresStrictScopeEvidence && !plannedEvidence.strong
    ? []
    : compositeRequiredIds
    ? allPlannedAnswerDocuments.filter((document) => compositeRequiredIds.has(document?.id))
    : allPlannedAnswerDocuments;
  const compositeNavigationDocuments = plannedEvidence?.kind === "forest-area-method"
    && !plannedEvidence.strong
    ? (listing?.items || []).filter((document) => document?.id === "forest-overview").slice(0, 1)
    : [];
  const seenAnswerDocuments = new Set();
  const evidenceAnswerDocuments = synthesisDocuments.length
    ? synthesisDocuments : modelOnlyCandidate ? [modelOnlyCandidate] : plannedAnswerDocuments;
  const answerDocuments = (compoundPlan
    ? [...intentTemplateDocuments, ...compositeNavigationDocuments, ...evidenceAnswerDocuments]
    : [...compositeNavigationDocuments, ...evidenceAnswerDocuments, ...intentTemplateDocuments])
    .filter((document) => {
      const key = sourceWitnessKey(document) || document?.id;
      if (!key || seenAnswerDocuments.has(key)) return false;
      seenAnswerDocuments.add(key);
      return true;
    });
  const direct = quality.strong
    ? answerDocuments.find((document) => document.id === quality.directDocumentId)
    : null;
  const directCitation = direct
    ? answerDocuments.findIndex((document) => document.id === direct.id) + 1
    : 0;
  const draft = composeSearchResponse(query, answerDocuments, {
    answerable: Boolean(forestBalance) || quality.answerable,
    // "Seotud ametlikud tulemused" is a claim about the question's subject:
    // incidental matches on filler words never qualify (see
    // rankedSetCoversSubject).
    hasRelevantResults: subjectCovered,
    clarification: forestBalance || quality.answerable
      ? null
      : subjectCovered
        ? plannedEvidence?.reason === "national-area-method-evidence-required"
          ? "Leitud allikad ei kata korraga Eesti metsamaa pindala ja selle statistilist mõõtmismeetodit. Seetõttu ei esita ma osalist arvvastust; ava ametlik ülevaade või proovi uuesti."
          : "Leitud allikad ei kata küsimust piisavalt täpselt. Lisa konkreetne objekt, näitaja, piirkond või aasta."
        : undefined,
    evidenceKind: forestBalance
      ? "structured-forest-balance"
      : quality.strong
        ? "ranked-search-results"
        : quality.answerable ? "broad-grounded-answer" : "insufficient-evidence",
    limit: 10,
    quality,
    total: Number(listing.total || reranked.length),
  });
  const explanationCitation = explanation && draft.sources.find((source) => (
    sourceWitnessKey(source) === sourceWitnessKey(explanation.document)
  ))?.citation;
  const narrowExplanation = explanationCitation
    && openQuestionAlignmentForSources(retrievalQuery, [explanation.document])?.partialScope === true;
  if (explanationCitation) {
    draft.answer = {
      ...draft.answer,
      eyebrow: "Allikapõhine vastus",
      intro: explanation.passage,
      introCitations: [explanationCitation],
    };
  } else if (modelOnlyCandidate) {
    draft.answer = { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [] };
  }
  if (quality.broad && !forestBalance) {
    // A qualitative answer must still say something verifiable when the model
    // is unavailable. Use the most query-relevant passage from the same
    // document that passed the broad eligibility check.
    const broadDocument = answerDocuments.find((document) => document.id === quality.broadDocumentId);
    // A focused law section already holds only the sentences about the term.
    const extract = broadDocument?._focusedLawTerm
      ? broadDocument._lawDefinition || String(broadDocument.content).split(/(?<=[.;])\s/u)[0].replace(/^\(\d+[^)]*\)\s*/u, "")
      : broadDocument ? directEvidenceExtract(retrievalQuery, broadDocument, null, { requireSubject: true }) : "";
    const broadCitation = broadDocument
      ? answerDocuments.findIndex((document) => document.id === broadDocument.id) + 1
      : 0;
    if (extract && isNonAnswerText(extract)) {
      draft.answer = { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO };
      draft.clarification = null;
    } else if (extract && broadCitation > 0) {
      draft.answer = {
        eyebrow: "Allikapõhine vastus",
        title: draft.answer.title,
        intro: extract,
        introCitations: [broadCitation],
        parts: [],
        note: "",
      };
      draft.clarification = null;
      // The law's own definition, word for word, needs no rewording by the model.
      if (broadDocument?._lawDefinition) draft.evidence.lawDefinitionIntro = extract;
      // A broad lexical match can be off topic. A reviewed explanation may
      // instead prove the exact extracted sentence through its subject and
      // passage checks, including source permission and scope.
      else if (!broadDocument?._focusedLawTerm && !cardAnswersQueryWords(retrievalQuery, extract)
        && selectOpenExplanationEvidence(retrievalQuery, [broadDocument])?.passage !== extract) {
        draft.evidence.offTargetIntro = extract;
      }
    }
  }
  if (forestBalance) {
    draft.answer = forestBalance.answer;
    draft.related = forestBalance.related;
    if (forestBalance.chart) draft.chart = forestBalance.chart;
    draft.evidence.answerable = true;
  }
  if (plannedEvidence?.reason === "national-area-method-evidence-required") {
    draft.answer.eyebrow = "Mõõtmismeetodi tõend puudub";
    draft.answer.intro = "Leitud ametlikud allikad ei kata korraga nii Eesti metsamaa pindala kui ka seda, kuidas riiklik hinnang saadakse. Ma ei esita ainult üht poolt vastusest ega lisa kontrollimata metoodikat.";
    draft.answer.introCitations = [];
    draft.answer.parts = [];
  }
  const forestDataSourcesFallback = !forestBalance
    ? composeForestDataSourcesFallback(query, plannedEvidence, draft.sources, draft.answer)
    : null;
  const forestDepletionFallback = !forestBalance && !forestDataSourcesFallback
    ? composeForestDepletionFallback(query, plannedEvidence, draft.sources, draft.answer)
    : null;
  const genericForestOverviewFallback = !forestBalance && !forestDataSourcesFallback && !forestDepletionFallback
    ? composeGenericForestOverviewFallback(query, plannedEvidence, draft.sources, draft.answer)
    : null;
  const officialForestryFallback = !forestBalance && !forestDataSourcesFallback && !forestDepletionFallback && !genericForestOverviewFallback
    ? composeOfficialForestryEvidenceFallback(query, plannedEvidence, draft.sources, draft.answer)
    : null;
  const directExtract = !forestBalance && direct
    ? directEvidenceExtract(retrievalQuery, direct, plannedEvidence)
    : "";
  const directMissesQuery = Boolean(directExtract)
    && !extractAnswersQuery(retrievalQuery, directExtract)
    && !reviewedExtractAddressesQuery(retrievalQuery, directExtract, direct);
  // A passage that fails both question checks cannot become a raw answer,
  // even when its catalogue entry is reviewed. The model may still use it.
  const sourceClaimPairs = !forestBalance
    ? composeSourceClaimPairs(query, plannedEvidence, draft.sources)
    : null;
  if (plannedEvidence?.kind === "forest-fact-check") {
    // The source already provides the claim and its response. Preserve that
    // distinction deterministically instead of asking a model to restate an
    // allegation as a fact or silently remove the historical qualification.
    if (sourceClaimPairs) {
      draft.answer = sourceClaimPairs;
      draft.evidence.kind = "structured-source-fact-check";
    } else {
      draft.evidence.answerable = false;
    }
  } else if (forestDataSourcesFallback) {
    draft.answer = forestDataSourcesFallback;
    // The fallback is a terse rendering of raw visible evidence, not a new
    // source. Do not feed it back to Luna as if it were independently
    // reviewed evidence; Luna must ground any replacement in the sources.
    draft.evidence.syntheticFallback = "forest-data-sources";
  } else if (forestDepletionFallback) {
    draft.answer = forestDepletionFallback;
    draft.evidence.syntheticFallback = "forest-depletion";
  } else if (genericForestOverviewFallback) {
    draft.answer = genericForestOverviewFallback;
    draft.evidence.syntheticFallback = "forest-overview";
  } else if (officialForestryFallback) {
    draft.answer = officialForestryFallback;
    draft.evidence.syntheticFallback = "official-forestry-evidence";
    if (plannedEvidence.missingEvidenceRequirements?.includes("species-stock-values")) {
      draft.clarification = "Männikute ja kuusikute tagavara arvväärtusi ei saanud kasutatud allikaväljavõttest kontrollida.";
    }
    // Keep this marker aligned with final card validation. A narrower lexical
    // check can withdraw an answer the final gate already accepts.
    if (!answerCardAnswersQuery(draft, retrievalQuery)) {
      draft.evidence.offTargetIntro = officialForestryFallback.intro;
    }
  } else if (directMissesQuery && !plannedEvidence?.strong && !narrowExplanation) {
    // The model may still answer from these sources. Without it, say there is
    // no answer rather than presenting a passage that does not answer.
    draft.answer.eyebrow = NO_ANSWER_EYEBROW;
    draft.answer.intro = NO_ANSWER_INTRO;
    draft.answer.introCitations = [];
  } else if (directExtract && !narrowExplanation) {
    draft.answer.eyebrow = "Allikapõhine kokkuvõte";
    draft.answer.intro = directExtract;
    draft.answer.introCitations = [directCitation];
  }
  // A reviewed fallback can pass the final card check even when an earlier
  // lexical witness marked its lead as off target. Release that marker before
  // any blanking, because a blank card short circuits the same check.
  releaseAcceptedOffTargetIntro(draft, retrievalQuery);
  // Every route above can fill the card, so this rule check runs after all of
  // them. The model may still answer from the same sources.
  if (!answerCardAnswersQuery(draft, retrievalQuery)) {
    draft.answer = { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [] };
    draft.clarification = null;
  }
  const definitionRoots = queryTerms(retrievalQuery);
  let packPlan = modelOnlyCandidate ? null : plannedEvidence;
  if (draft.evidence.answerable && draft.sources.length === 1
    && definitionRoots.length && definitionRoots.every((root) => root === "smi")) {
    const source = draft.sources[0];
    const definition = selectSmiDefinitionEvidence(source);
    if (definition.satisfies) {
      // Select actual definition and scope passages once; a summary synonym
      // must not become a second definition in the single-source model pack.
      packPlan = {
        requiredRoles: ["definition"],
        roleWitnesses: { definition: {
          documentId: source.id, ...sourceEvidenceBinding(source), passages: definition.passages,
        } },
        requiredOnly: true,
      };
      draft.answer = {
        ...draft.answer,
        eyebrow: "Allikapõhine kokkuvõte",
        intro: definition.passages.slice(0, 2).join(" "),
        introCitations: [sourceCitation(source)],
        parts: [],
      };
    }
  }
  const intentNormalized = normalize(query);
  const firePreventionIntent = /(?:metsa)?poleng|tulekahju|tuleoht/u.test(intentNormalized)
    && /(?:hoida|valtida|ennetada|kaitsta|ennetus|torje)/u.test(intentNormalized);
  const fellingProcedureIntent = /eraldis/u.test(intentNormalized)
    && /(?:taotle|taotlus|taotlemine)/u.test(intentNormalized);
  const intentAnswer = normalize(draft.answer?.intro || "");
  const radonRiskIntent = /radoon/u.test(intentNormalized)
    && /(?:ohtlik|tervis|risk|piirnorm)/u.test(intentNormalized);
  const intentCovered = !firePreventionIntent && !fellingProcedureIntent && !radonRiskIntent
    || (firePreventionIntent && /(?:poleng|tulekahju|tuleoht)/u.test(intentAnswer))
    || (fellingProcedureIntent && /(?:eraldis|raie|metsateatis)/u.test(intentAnswer) && /taotl/u.test(intentAnswer))
    || (radonRiskIntent && /(?:tervis|ohtlik|risk|piirnorm|radoonioht)/u.test(intentAnswer)
      && !/(?:seminar|konverents|koolitus|toimub|korraldab|registreeru|külasta)/u.test(intentAnswer));
  if (!intentCovered) {
    draft.answer = {
      eyebrow: "Vajan täpsustust",
      title: draft.answer?.title || query,
      intro: "Leitud allikad ei kata küsimuse konkreetset tegevust piisavalt täpselt. Ma ei esita sama teema üldist statistikat vastusena.",
      introCitations: [],
      parts: [],
      note: "",
    };
    draft.clarification = "Täpsusta tegevust või objekti; praegused allikad kirjeldavad teist teemat.";
    draft.evidence.answerable = false;
  }
  const intentTemplateAnswer = !compoundPlan && singleTemplateAllowed(templateQuery) ? buildIntentAnswer({
    query: templateQuery,
    intent: intentClassification.intent,
    topic: intentClassification.topic,
    sources: draft.sources,
  }) : null;
  if (intentTemplateAnswer) {
    // A supported template replaces the answer that set this marker.
    delete draft.evidence.offTargetIntro;
    draft.answer = intentTemplateAnswer;
    draft.evidence = {
      ...draft.evidence,
      answerable: true,
      answerIntent: intentClassification.intent,
      intentTemplate: true,
    };
    draft.clarification = null;
  }
  // A copied explanation may use adjacent sentences only when the source
  // itself binds the subject or the reason. Keep a complete direct answer
  // first; replace only an off-target lead or its dangling source reference.
  const mayQuote = !compoundPlan && !draft.evidence?.intentTemplate
    && query === retrievalQuery && !plannedEvidence?.requiresStrictScopeEvidence
    && !plannedEvidence?.requiredRoles?.length && !plannedEvidence?.missingEvidenceRequirements?.length
    && !draft.clarification && !draft.answer?.parts?.length && !draft.answer?.note;
  const sourceQuote = mayQuote ? selectSourceQuote(query, draft.sources) : null;
  const quoteCompletesLead = sourceQuote
    && SOURCE_EXTRACT_EYEBROWS.has(draft.answer?.eyebrow)
    && draft.answer.intro === sourceQuote.current
    && draft.answer.introCitations?.length === 1
    && draft.answer.introCitations[0] === sourceQuote.citation;
  const quoteReplacesOffTarget = Boolean(draft.evidence?.offTargetIntro)
    && draft.evidence.offTargetIntro === draft.answer?.intro;
  if (sourceQuote && (draft.answer?.eyebrow === NO_ANSWER_EYEBROW || quoteCompletesLead || quoteReplacesOffTarget)) {
    const source = draft.sources.find((item) => item.citation === sourceQuote.citation);
    const quotePack = buildEvidencePack({
      sources: draft.sources,
      query: retrievalQuery,
      plan: {
        requiredRoles: ["source-quotation"],
        requiredOnly: true,
        roleWitnesses: {
          "source-quotation": {
            documentId: source.id,
            ...sourceEvidenceBinding(source),
            passages: [sourceQuote.previous, sourceQuote.current],
          },
        },
      },
    });
    if (quotePack.complete && evidencePackMatchesSources(quotePack, draft.sources)) {
      const quoteDraft = {
        ...draft,
        answer: {
          ...draft.answer,
          eyebrow: "Allikapõhine vastus",
          intro: sourceQuote.quote,
          introCitations: [sourceQuote.citation],
          parts: [],
        },
        evidence: { ...draft.evidence, answerable: true, intentTemplate: true, sourceEvidencePack: quotePack },
      };
      delete quoteDraft.evidence.offTargetIntro;
      const checked = finalizeVisibleAnswerWitnesses(quoteDraft, retrievalQuery, quotePack);
      if (checked.answer?.intro === sourceQuote.quote
        && checked.answer.introCitations?.length === 1
        && checked.answer.introCitations[0] === sourceQuote.citation
        && answerCardAnswersQuery(checked, retrievalQuery)
        && answerClaimsHaveVisibleWitnesses(checked)) return checked;
    }
  }
  // A standalone "therefore" is not a reason. If the matching source
  // context cannot be bound above, keep its link without publishing the
  // incomplete extract as an answer to a why-question.
  if (!compoundPlan && !draft.evidence?.intentTemplate
    && SOURCE_EXTRACT_EYEBROWS.has(draft.answer?.eyebrow)
    && hasUnresolvedCausalLead(query, draft.answer)) {
    draft.answer = { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" };
    draft.evidence.answerable = false;
    delete draft.evidence.offTargetIntro;
  }
  const evidencePack = buildEvidencePack({
    sources: draft.sources,
    query: retrievalQuery,
    plan: compoundPlan ? compoundEvidencePlan(compoundPlan, draft.sources) : currentLawComparisonEvidencePlan(draft) || packPlan,
  });
  draft.evidence.sourceEvidencePack = evidencePack;
  const finalized = compoundPlan
    ? finalizeCompoundTemplate(draft, compoundPlan, retrievalQuery, evidencePack)
    : draft.evidence?.answerable === true
      ? finalizeVisibleAnswerWitnesses(draft, retrievalQuery, evidencePack)
      : attachEvidenceExcerpts(draft, retrievalQuery, evidencePack);
  const registryWitness = evidencePack.roleWitnesses["forest-register-access"];
  const registryEntry = registryWitness && evidencePack.entries.find((entry) => (
    evidencePack.bindings[entry.citation]?.witnessKey === registryWitness.witnessKey
  ));
  if (!compoundPlan && evidencePack.complete && registryEntry
    && finalized.answer?.introCitations?.[0] === registryEntry.citation
    && hasForestRegisterWfsProcedureEvidence(registryEntry.content)) {
    const answer = composeForestRegisterWfsProcedure(finalized.answer);
    if (answer) {
      const procedure = finalizeVisibleAnswerWitnesses({ ...finalized, answer }, retrievalQuery, evidencePack);
      if (answerCardAnswersQuery(procedure, retrievalQuery)
        && answersForestRegisterWfsProcedure(procedure.answer)
        && answerClaimsHaveVisibleWitnesses(procedure)) {
        return { ...procedure, evidence: { ...procedure.evidence, forestRegisterWfsProcedure: true } };
      }
    }
  }
  const asksReviewDuration = isNoticeReviewDurationQuestion(retrievalQuery);
  const asksFilingAndDuration = asksReviewDuration && asksNoticeFilingProcedure(retrievalQuery);
  if (asksFilingAndDuration && finalized.evidence?.intentTemplate === true) {
    const steps = (finalized.answer?.parts || []).filter((part) => part.role === "step");
    if (finalized.answer?.eyebrow === NO_ANSWER_EYEBROW
      || steps.length !== 4
      || steps.some((part, index) => part.step !== index + 1)
      || !answerCardAnswersQuery(finalized, retrievalQuery)) {
      // The evidence pack can drop a claim whose visible witness was removed.
      // Do not lock or publish a partial procedure as the complete answer.
      finalized.answer = { ...finalized.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" };
      finalized.clarification = null;
      delete finalized.evidence.intentTemplate;
    }
  }
  // A verified official timing excerpt does not need another model pass.
  if (asksReviewDuration && !asksFilingAndDuration
      && finalized.evidence?.answerable === true
      && evidencePack.complete === true
      && finalized.answer?.intro
      && finalized.answer.eyebrow !== NO_ANSWER_EYEBROW
      && finalized.answer.introCitations?.length === 1
      && !finalized.answer.parts?.length
      && finalized.sources?.[finalized.answer.introCitations[0] - 1]?.id === "forest-notice-guidance"
      && !citesRawLawSection(finalized)
      && answerCardAnswersQuery(finalized, retrievalQuery)) {
    finalized.evidence.intentTemplate = true;
  }
  if (query === retrievalQuery && !compoundPlan && splitIndependentQuestions(retrievalQuery)
    && !forestBalance && !finalized.evidence?.syntheticFallback
    && !String(finalized.evidence?.kind || "").startsWith("structured-")
    && !finalized.evidence?.intentTemplate && !finalized.evidence?.compoundIntent
    && !(finalized.clarification && finalized.answer?.eyebrow !== NO_ANSWER_EYEBROW)) {
    const reviewedAnswer = plannedEvidence?.strong === true
      && finalized.answer?.eyebrow !== NO_ANSWER_EYEBROW
      && Boolean(finalized.answer?.introCitations?.length || finalized.answer?.parts?.some((part) => part.citations?.length))
      && answerClaimsHaveVisibleWitnesses(finalized);
    if (!reviewedAnswer) {
      const independent = composeIndependentQuestionAnswer(finalized, retrievalQuery, evidencePack);
      if (independent) return independent;
    }
  }
  const hasVisibleAnswer = finalized.answer?.eyebrow !== NO_ANSWER_EYEBROW
    && Boolean(finalized.answer?.introCitations?.length || finalized.answer?.parts?.some((part) => part.citations?.length))
    && !repeatsOffTargetLead(finalized, finalized.answer?.intro)
    && answerClaimsHaveVisibleWitnesses(finalized);
  const hasSubstantiveAnswer = hasVisibleAnswer && answerCardAnswersQuery(finalized, retrievalQuery);
  let hasVerifiedImpact = false;
  if (mayReadOrdinary && !forestBalance && !plannedEvidence?.requiresStrictScopeEvidence
    && !plannedEvidence?.requiredRoles?.length && !plannedEvidence?.requiredOnly
    && !plannedEvidence?.missingEvidenceRequirements?.length && !finalized.evidence?.intentTemplate
    && !String(finalized.evidence?.kind || "").startsWith("structured-") && statesAskedTime(query, "")) {
    const impact = coordinatedImpactFacets(query, { verbFirst: true });
    if (impact) {
      const covered = new Set();
      if (hasVisibleAnswer) {
        const fields = [finalized.answer?.intro, ...(finalized.answer?.parts || []).map((part) => part.text)].filter(Boolean);
        for (const field of fields) {
          const passages = splitTextPassages(field);
          for (let at = 0; at < passages.length; at += 1) {
            const preceding = at > 0 ? [passages[at - 1]] : [];
            const missing = retainedImpactMissingFacets(impact, passages[at], preceding);
            if (missing === null) continue;
            for (let index = 1; index <= impact.facets.length; index += 1) {
              if (!missing.includes(index)) covered.add(index);
            }
          }
        }
      }
      const labeledPartial = finalized.answer?.eyebrow === "Osaline vastus"
        && Boolean(finalized.answer?.note || finalized.clarification);
      hasVerifiedImpact = covered.size === impact.facets.length || (covered.size > 0 && labeledPartial);
      if (impactReading && impactReading.answer.eyebrow !== NO_ANSWER_EYEBROW) {
        const retainedMissing = impactReading.evidence?.openImpactMissingFacets || [];
        const retainsCurrent = [...covered].every((index) => !retainedMissing.includes(index));
        const retainedCount = impact.facets.length - retainedMissing.length;
        // Never exchange an answer for one that loses a proved facet.
        if (retainsCurrent && (covered.size === 0 || retainedCount > covered.size
          || (covered.size < impact.facets.length && !labeledPartial))) return impactReading;
      } else if (hasVisibleAnswer && covered.size === 0 && !plannedEvidence?.strong) {
        // A source can discuss both topics without establishing their
        // requested relation. Keep its admissible pack for model validation,
        // but do not publish that unrelated extract as a factual answer.
        return {
          ...finalized,
          answer: { ...finalized.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
          clarification: null,
        };
      }
    }
  }
  // A checked explicit explanation already proved its subject, relation and
  // source permission; the lexical impact check below only judges other cards.
  if (hasVisibleAnswer && !hasVerifiedImpact && mayReadOrdinary && asksForImpact(query) && !forestBalance
    && !checkedOpenExplanation(finalized, retrievalQuery)
    && !plannedEvidence?.requiresStrictScopeEvidence && !plannedEvidence?.requiredRoles?.length
    && !plannedEvidence?.requiredOnly && !plannedEvidence?.missingEvidenceRequirements?.length
    && !finalized.evidence?.intentTemplate && !String(finalized.evidence?.kind || "").startsWith("structured-")) {
    const text = answerCardText(finalized);
    // Test a terminal place qualifier separately, and keep the original
    // query for the regional caveat and all publication and model checks.
    const wider = hasSubstantiveAnswer && SOURCE_EXTRACT_EYEBROWS.has(finalized.answer.eyebrow)
      && !answersAskedEstonianPlace(query, text) && regionalImpactCoverageQuery(query);
    let answersImpact = false;
    try {
      answersImpact = assertAnswerAddressesQuery(text, wider || query)
        && (!wider || (openAnswerRelationMatches(wider, text) && openAnswerShowsRequestedRelation(wider, text)));
    } catch {
      // The visible passage did not establish the requested effect.
    }
    if (answersImpact && wider) return withoutOffTargetAnswer(finalized, query);
    if (!answersImpact) {
      // The top typed page can describe a method without answering an impact
      // question. Keep only the real retained evidence for a checked model
      // answer; never publish that method as the requested causal explanation.
      const general = composeGeneralPassageReading(query, retained, Number(listing.total || 0));
      if (general) return general;
      return {
        ...finalized,
        answer: { ...finalized.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
        clarification: null,
      };
    }
  }
  if (!hasSubstantiveAnswer && mayReadGeneral && intentCovered && !comparisonSubjects(query).length
    && !forestBalance && !plannedEvidence?.strong && !plannedEvidence?.requiresStrictScopeEvidence
    && !plannedEvidence?.requiredRoles?.length && !plannedEvidence?.requiredOnly
    && !plannedEvidence?.missingEvidenceRequirements?.length && !finalized.evidence?.intentTemplate
    && !String(finalized.evidence?.kind || "").startsWith("structured-") && statesAskedTime(query, "")) {
    if (mayReadOrdinary) {
      if (impactReading && impactReading.answer.eyebrow !== NO_ANSWER_EYEBROW) return impactReading;
      const description = selectReviewedDescriptionEvidence(query, retained);
      const described = description && composeOrdinaryOpenReading(query, description, Number(listing.total || 0));
      if (described && described.answer.eyebrow !== NO_ANSWER_EYEBROW) return described;
      const inventory = composeInventoryReading(query, retained, Number(listing.total || 0));
      if (inventory) return inventory;
    }
    const reading = composeGeneralPassageReading(query, retained, Number(listing.total || 0));
    if (reading) return reading;
  }
  if (openReading && finalized.answer?.eyebrow === NO_ANSWER_EYEBROW
    && (!shouldGenerateGroundedAnswer(finalized) || !finalized.evidence.sourceEvidencePack?.complete)) return openReading;
  if (!hasSubstantiveAnswer && query === retrievalQuery && !compoundPlan && !forestBalance
    && !plannedEvidence?.strong && !plannedEvidence?.requiresStrictScopeEvidence
    && !plannedEvidence?.requiredRoles?.length && !plannedEvidence?.requiredOnly
    && !plannedEvidence?.missingEvidenceRequirements?.length && !finalized.evidence?.intentTemplate
    && !String(finalized.evidence?.kind || "").startsWith("structured-")
    && !comparisonSubjects(query).length && assessSearchQuery(query).kind === "answerable") {
    const numeric = composeNumericInclusionReading(query, retainedOrdinaryEvidence(listing), Number(listing.total || 0));
    if (numeric) return numeric;
  }
  return finalized;
}

const SMI_FIGURE_PATTERN = /Eesti metsamaa pindala \d/u;

function answerCardText(draft) {
  return [draft.answer?.intro, ...(draft.answer?.parts || []).map((part) => part?.text)].filter(Boolean).join(" ");
}

function withCausalAttributionScope(response, query) {
  const answer = response.answer;
  if (!answer?.introCitations?.length || answer.eyebrow === NO_ANSWER_EYEBROW
    || !openAnswerProvidesOnlyCausalAttribution(query, answerCardText(response))) return response;
  return {
    ...response,
    answer: {
      ...answer,
      eyebrow: "Osaline vastus",
      note: [answer.note, "Vastus ei selgita, kuidas mõju tekib."].filter(Boolean).join(" "),
    },
  };
}

function checkedOpenExplanation(draft, query) {
  if (draft.answer?.introCitations?.length !== 1 || draft.answer?.parts?.length) return null;
  const source = draft.sources?.find((item) => item.citation === draft.answer.introCitations[0]);
  if (!source) return null;
  const alignment = openQuestionAlignmentForSources(query, [source]);
  if (alignment?.kind !== "explicit-explanation") return null;
  const selected = selectOpenExplanationEvidence(query, [source]);
  return selected?.passage === draft.answer.intro ? alignment : null;
}

function checkedNarrowExplanation(draft, query) {
  const alignment = checkedOpenExplanation(draft, query);
  return alignment?.partialScope ? alignment : null;
}

function checkedReviewedDescription(draft, query) {
  if (draft.evidence?.kind !== "reviewed-open-description" || draft.answer?.parts?.length) return false;
  const pack = draft.evidence.sourceEvidencePack;
  if (!evidencePackMatchesSources(pack, draft.sources)) return false;
  const subject = pack.roleWitnesses.subject;
  const passage = pack.roleWitnesses["open-passage"];
  if (!subject || !passage || subject.documentId !== passage.documentId) return false;
  const source = draft.sources.find((item) => item.id === subject.documentId);
  const reading = source && selectReviewedDescriptionEvidence(query, [source]);
  return Boolean(reading && draft.answer.intro === reading.text
    && draft.answer.introCitations?.length === 1 && draft.answer.introCitations[0] === source.citation
    && JSON.stringify(subject.passages) === JSON.stringify([reading.subject])
    && JSON.stringify(passage.passages) === JSON.stringify(reading.passages)
    && answerClaimsHaveVisibleWitnesses(draft));
}

// A cited report may mention one year while its number describes another.
// Check each quantitative claim against its cited, permission-bound passages,
// rather than treating a year anywhere in a document as the observation year.
function datedQuantityRequestYear(query) {
  const question = String(query || "").replace(/\bnatura\s+2000\b/giu, " ");
  const years = [...new Set(question.match(/\b(?:19|20)\d{2}\b/gu) || [])];
  return years.length === 1 && asksForPreciseQuantity(question.replace(/\b(?:19|20)\d{2}\b/gu, " "))
    ? years[0] : null;
}

function datedQuantityAnswerSupported(draft, query, requirePack = false) {
  const parts = draft.answer?.parts || [];
  const claimQuestions = draft.evidence?.compoundValidation?.claimQuestions?.length === parts.length + 1
    ? checkedCompoundAnswer(draft, query)?.claimQuestions : null;
  const defaultYear = claimQuestions ? null : datedQuantityRequestYear(query);
  if (!claimQuestions && !defaultYear) return true;
  const claims = [
    { text: draft.answer?.intro, citations: draft.answer?.introCitations },
    ...parts,
  ].flatMap(({ text, citations }, index) => {
    const claimQuery = claimQuestions?.[index] ?? query;
    const year = claimQuestions ? datedQuantityRequestYear(claimQuery) : defaultYear;
    return year && numberOccurrences(text).some((number) => !number.units.has("year"))
      ? [{ text, citations, year, claimQuery }] : [];
  });
  if (!claims.length) return true;
  const pack = draft.evidence?.sourceEvidencePack;
  if (!Array.isArray(pack?.entries)) return !requirePack;
  if (!evidencePackMatchesSources(pack, draft.sources)) return false;
  return claims.every(({ text, citations, year, claimQuery }) => {
    const cited = new Set((citations || []).map(Number).filter((citation) => Number.isInteger(citation) && citation > 0));
    const passages = pack.entries.filter((entry) => cited.has(entry.citation))
      .flatMap((entry) => splitTextPassages(entry.content))
      .filter((passage) => measurementPeriodMatches(passage, year));
    return passages.length > 0 && claimHasVisibleWitness(text, passages, text, claimQuery);
  });
}

function withoutUnsupportedDatedQuantity(draft, query) {
  if (datedQuantityAnswerSupported(draft, query, true)) return draft;
  return {
    ...draft,
    answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
    clarification: null,
  };
}


function answerCardAnswersQuery(draft, query, { deterministicEvidence = true } = {}) {
  if (!draft.answer?.intro || draft.answer.eyebrow === NO_ANSWER_EYEBROW) return true;
  if (!datedQuantityAnswerSupported(draft, query)) return false;
  if (deterministicEvidence && checkedCompoundAnswer(draft, query)) return true;
  if (deterministicEvidence && checkedReviewedDescription(draft, query)) return true;
  if (deterministicEvidence && checkedInventoryReading(draft, query)) return true;
  const intro = String(draft.answer.intro);
  const text = answerCardText(draft);
  if (!openAnswerRelationMatches(query, text)) return false;
  // A card must name the subject the question asks about. Content-word roots
  // from the question are matched against the card and its cited excerpts, so a
  // character-level neighbour ("metsandmed" against "metsaandide") cannot stand
  // in for the subject. A lane with a reviewed intent keeps its own structural
  // proof; an elliptical follow-up carries its subject from the earlier answer.
  const reviewedAnswerIntent = String(draft.evidence?.quality?.answerIntent || "");
  if (!reviewedAnswerIntent || reviewedAnswerIntent === "other") {
    if (!isSafeEllipticalFollowUp(query)) {
      const cited = new Set([
        ...(Array.isArray(draft.answer.introCitations) ? draft.answer.introCitations : []),
        ...(Array.isArray(draft.answer.parts) ? draft.answer.parts.flatMap((part) => (Array.isArray(part?.citations) ? part.citations : [])) : []),
      ]);
      const citedExcerpts = (Array.isArray(draft.sources) ? draft.sources : [])
        .filter((source) => cited.has(source?.citation))
        .map((source) => source?.evidenceExcerpt)
        .filter(Boolean)
        .join(" ");
      if (!answerEvidenceNamesQuestionSubject(query, `${text} ${citedExcerpts}`)) return false;
    }
  }
  const durationQuestion = deterministicEvidence && asksForDuration(query);
  if (durationQuestion && !answersAskedDuration(query, text)) return false;
  const eurostatLead = draft.evidence?.kind === "structured-forest-balance"
    && draft.answer.introCitations?.some((citation) => draft.sources?.[citation - 1]?.id === "forest-balance-eurostat");
  const comparisonEvidenceKind = deterministicEvidence
    ? eurostatLead
      ? "structured-forest-balance-net"
      : ["structured-forest-balance", "structured-source-fact-check"].includes(draft.evidence?.kind)
        ? draft.evidence.kind
        : String(draft.evidence?.quality?.answerIntent || "")
    : "";
  // Revalidate the original tuple and its exact visible statement, rather than
  // treating the evidence label as proof that a geographic comparison exists.
  const municipal = deterministicEvidence && draft.evidence?.kind === "structured-municipal-waste-recycling"
    ? composeMunicipalWasteRecyclingResponse(query, draft.sources, { now: Date.parse(draft.generatedAt) })
    : null;
  const municipalComparison = municipal
    && municipal.sources[0]._municipalWasteRecycling.euRate !== null
    && intro === municipal.answer.intro
    && draft.answer.introCitations?.length === 1
    && draft.answer.introCitations[0] === 1;
  // A copied source passage has no model check behind it, so it must at least
  // give the amount asked and speak of stand age when asked. The general
  // forest notice guide comes up for every clear-cut condition question; its
  // passage answers one only when it names the clear-cut.
  const sourceExtract = deterministicEvidence && (SOURCE_EXTRACT_EYEBROWS.has(draft.answer.eyebrow)
    || (draft.answer.eyebrow === "Osaline vastus" && draft.evidence?.narrowExplanation === true));
  const fromNoticeGuide = (draft.answer.introCitations || []).some((citation) => draft.sources?.[citation - 1]?.id === "forest-notice-guidance");
  if (sourceExtract && (!sourceCoversQuestionNegation(query, text)
    || !givesAskedAmount(query, text) || !namesAskedAgeClass(query, text)
    || (fromNoticeGuide && !namesAskedClearcut(query, text)))) return false;
  const broadDataNavigation = draft.answer.eyebrow === "Ametlik andmeteenus";
  const metsainfoHarvestMismatch = (draft.sources || []).some((source) => source?.id === "metsainfo-hetkeseis")
    && /raie|raiut/u.test(normalize(query)) && !/raie|raiut/u.test(normalize(text));
  if ((sourceExtract || broadDataNavigation) && metsainfoHarvestMismatch) return false;
  const definitionBodies = !deterministicEvidence && !namesDefinitionTerm(query, intro)
    ? draft.sources.filter((source) => draft.answer.introCitations?.includes(source.citation))
      .map((source) => source.evidenceExcerpt)
    : undefined;
  const narrow = sourceExtract ? checkedNarrowExplanation(draft, query) : null;
  return (answersAskedConcept(query, text, definitionBodies)
    || (narrow && answersAskedConcept(narrow.partialCoverageQuery, text, definitionBodies)))
    && namesDefinitionTerm(query, intro, definitionBodies, { deterministicEvidence })
    && rawLawLeadAnswersQuery(query, intro)
    && (municipalComparison || comparisonAnswersQuery(query, text, comparisonEvidenceKind));
}

export function releaseAcceptedOffTargetIntro(draft, query) {
  if (draft?.evidence?.offTargetIntro && answerCardAnswersQuery(draft, query)
    && (draft.evidence.syntheticFallback || cardAnswersQueryWords(query, answerCardText(draft)))) {
    delete draft.evidence.offTargetIntro;
  }
  return draft;
}

function regionalImpactCoverageQuery(query) {
  const text = query.normalize("NFKC").trim().replace(/\?$/u, "").trimEnd();
  const scope = classifyForestryGeographyScope(text);
  const place = scope.kind === "estonian-region" ? scope.matched
    : scope.kind === "reviewed-municipality" && scope.municipality.status === "exact" ? scope.municipality.matched
      : null;
  // Only strip a locative adjunct, never a place that could be an operand.
  if (!place || !/(?:maal|maakonnas|vallas|linnas)$/u.test(normalize(place))
    || !text.toLocaleLowerCase("et").endsWith(` ${place.toLocaleLowerCase("et")}`)) return null;
  const wider = text.slice(0, -place.length).trimEnd();
  return allowsGeneralReading(wider) ? wider : null;
}


function withoutOffTargetAnswer(draft, query) {
  if (!draft.answer?.intro || draft.answer.eyebrow === NO_ANSWER_EYEBROW) return draft;
  const isValidatedWeatherAnswer = draft.evidence?.kind === "structured-current-weather"
    && draft.evidence.answerable === true
    && draft.evidence.documentIds?.includes("current-weather-observations")
    && draft.sources?.some((source) => source?.id === "current-weather-observations");
  if (isValidatedWeatherAnswer) return draft;
  const statesSmiFigure = SMI_FIGURE_PATTERN.test(draft.answer.intro);
  // An area figure does not answer a question about the growing stock.
  const wrongSmiFigure = statesSmiFigure && /tagavara|üldvaru/iu.test(query) && !/tagavara|üldvaru|\bm3\b|m³|tihumeet/iu.test(answerCardText(draft));
  if (answerCardAnswersQuery(draft, query) && !wrongSmiFigure
    && (!statesSmiFigure || asksOnlyForestAmount(query))) {
    const narrow = checkedNarrowExplanation(draft, query);
    if (narrow && answerClaimsHaveVisibleWitnesses(draft)) {
      return {
        ...draft,
        answer: { ...draft.answer, eyebrow: "Osaline vastus" },
        clarification: "Allikas käsitleb lagupuitu, mitte kõiki surnud puid.",
        evidence: { ...draft.evidence, narrowExplanation: true },
      };
    }
    // A cited general source can still help, but it does not establish that
    // the same effect was observed in the county or municipality requested.
    if (SOURCE_EXTRACT_EYEBROWS.has(draft.answer.eyebrow)
      && !answersAskedEstonianPlace(query, answerCardText(draft))) {
      if (answerClaimsHaveVisibleWitnesses(draft)) {
        return {
          ...draft,
          answer: { ...draft.answer, eyebrow: "Osaline vastus" },
          clarification: [
            draft.clarification,
            "Allikas ei kinnita, kas see kehtib ka küsitud piirkonnas.",
          ].filter(Boolean).join(" "),
        };
      }
    } else {
      return draft;
    }
  }
  return {
    ...draft,
    answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
    clarification: null,
  };
}



// Raw statutory sections are shown through an admitted local intent template
// or an answer that exactly matches a verified definition passage. Model text
// that only cites a law section stays blank unless it passes the answer checks.
const LAW_SECTION_URL = /riigiteataja\.ee\/.*#para/u;

function citesRawLawSection(draft) {
  const answer = draft.answer || {};
  const cited = [...(answer.introCitations || []), ...(answer.parts || []).flatMap((part) => part?.citations || [])];
  return cited.some((citation) => LAW_SECTION_URL.test(draft.sources?.[Number(citation) - 1]?.url || ""));
}

function withoutRawLawSection(draft) {
  if (!draft.answer?.intro || !citesRawLawSection(draft)) return draft;
  if (draft.evidence?.intentTemplate === true) return draft;
  if (draft.evidence?.lawDefinitionIntro && draft.answer.intro === draft.evidence.lawDefinitionIntro) return draft;
  return {
    ...draft,
    answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [] },
    clarification: null,
  };
}


async function searchWithinBudget(cleanQuery, {
  startedAt,
  deadlineAt,
  signal,
  assessmentQuery = cleanQuery,
  retrievalQuery = cleanQuery,
  searchResults,
  filters = {},
  conversationContext = "",
  llmClientKey = "unknown",
  useCache = true,
  retainRequest,
  onDraft,
  onPrivateDraft,
  onModelStart,
  onModelUsage,
  onBackgroundCleanup,
  generateAnswer = generateGroundedAnswer,
  persistSearch = recordSearch,
  readCache = readSearchCache,
}) {
  throwIfRequestAborted(signal);
  const assessment = assessSearchQuery(assessmentQuery);
  // Out-of-scope and private-person requests are never cache keys, database
  // telemetry, or model/retrieval inputs. Keep this defensive boundary before
  // even a cache read so legacy rows cannot bypass the current classifier.
  if (assessment.kind === "out-of-scope") {
    return publicResponse(composeScopeResponse(cleanQuery, assessment), { now: startedAt });
  }
  const cacheFilters = {
    ...(searchResults?.appliedFilters || {}),
    ...(filters || {}),
  };
  const cacheEnabled = retainRequest && useCache && !String(conversationContext || "").trim()
    && !compoundTemplatePlan(cleanQuery)
    && isSearchCacheEnabled() && !isCurrentWeatherObservationQuery(cleanQuery);
  const cacheRevision = createSearchAnswerCacheRevision({
    responseRevision: SEARCH_RESPONSE_REVISION,
    lawRevision: forestLawVersionStamp(),
    listingRevision: searchListingRevision(searchResults),
    queryRevision: searchResults?.queryRevision,
    windowId: searchResults?.windowId,
    filters: cacheFilters,
  });
  const listingBackedCache = cacheEnabled && Boolean(searchResults?.items?.length);
  if (listingBackedCache) {
    const cached = await readSearchAnswerCache({
      query: cleanQuery,
      revision: cacheRevision,
      listing: searchResults,
      filters: cacheFilters,
      enabled: listingBackedCache,
      readCache,
      validate: cachedSourcesBelongToListing,
      signal,
      deadlineAt,
    });
    throwIfRequestAborted(signal);
    if (cached) {
      // Cache hits cross the public serializer with explicit zero new usage.
      return publicResponse(cached, { now: startedAt });
    }
  }

  let draft;
  const structuredIndicatorCandidate = composeCurrentWeatherObservationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeNationalWeatherForecastResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeLatestPublishedHydrologyResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeEelisEmajogiPublicWatercourseResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeEelisNaturaSiteResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeHarvestShareResponse(retrievalQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeMetsandusteatmikResponse(retrievalQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeSmiIncrementResponse(retrievalQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeForestSeriesResponse(retrievalQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeStatisticsWaterAbstractionResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeStatisticsHazardousWasteResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeStatisticsTotalWasteRecoveryResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeStatisticsWastewaterBht7Response(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeClimateDailyMeanResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeMunicipalWasteRecyclingResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeWasteFacilitiesNavigationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeProtectedNoticeFollowUp(cleanQuery, conversationContext, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeForestMapFollowUp(cleanQuery, conversationContext, searchResults?.evidenceCandidates || searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeTopicDataOverviewResponse(retrievalQuery, searchResults?.items, {
    total: searchResults?.total,
    publicQuery: cleanQuery,
  }) || composeOfficialServiceNavigationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeAmbiguousDomainGuidanceResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  });
  // A topic overview must not answer "what is X" over the law section defining X.
  const broadNavigationRejected = structuredIndicatorCandidate?.answer?.eyebrow === "Ametlik andmeteenus"
    && !answerCardAnswersQuery(structuredIndicatorCandidate, cleanQuery);
  const structuredIndicatorDraft = !searchResults?.items?.[0]?._focusedLawTerm
    && !broadNavigationRejected
    && draftMatchesListingAndFilters(structuredIndicatorCandidate, searchResults, filters)
    ? structuredIndicatorCandidate : null;
  if (structuredIndicatorDraft) {
    draft = structuredIndicatorDraft;
  } else if (assessment.kind !== "answerable") {
    draft = composeScopeResponse(cleanQuery, assessment);
    if (searchResults && !draftSourcesBelongToListing(draft, searchResults)) {
      const filteredDocuments = rankPortalDocuments(
        retrievalQuery,
        conventionalEvidenceDocumentsFromListing(searchResults, retrievalQuery),
        { sort: filters.sort, now: startedAt },
      );
      draft = composeSearchResponse(cleanQuery, filteredDocuments, {
        answerable: false,
        hasRelevantResults: Boolean(searchResults?.items?.length),
        clarification: hasDefaultSearchFilters(filters)
          ? "Selle küsimuse jaoks vajalikku reaalaja- või registriallikat ei leitud nähtavast tulemusehulgast. Täpsusta päringut või proovi uuesti."
          : "Valitud filtrid välistavad selle küsimuse jaoks vajaliku reaalaja- või registriallika. Lähtesta filter või vali sobiv ametlik sisutüüp.",
        evidenceKind: "filtered-scope-exclusion",
        limit: 6,
        total: Number(searchResults.total || filteredDocuments.length),
      });
    }
  } else {
    const cadastreCandidate = await answerCadastreQuestion(cleanQuery, { signal, deadlineAt });
    const cadastreDraft = draftMatchesListingAndFilters(cadastreCandidate, searchResults, filters)
      ? cadastreCandidate
      : null;
    draft = cadastreDraft || await createPortalDraft(cleanQuery, {
      deadlineAt,
      signal,
      retrievalQuery,
      searchResults,
      clientKey: llmClientKey,
      sort: filters.sort || "relevance",
    });
  }
  if (!draftMatchesListingAndFilters(draft, searchResults, filters)) {
    const filteredDocuments = rankPortalDocuments(
      retrievalQuery,
      conventionalEvidenceDocumentsFromListing(searchResults, retrievalQuery)
        .filter((document) => resultMatchesFilters(document, filters)),
      { sort: filters.sort, now: startedAt },
    );
    draft = composeSearchResponse(cleanQuery, filteredDocuments, {
      answerable: false,
      hasRelevantResults: Boolean(searchResults?.items?.length),
      clarification: "Valitud filtrid välistavad vastuse jaoks vajaliku tõendi või see puudub nähtavast tulemusehulgast. Lähtesta filter või täpsusta päringut.",
      evidenceKind: "filtered-source-exclusion",
      limit: 6,
      total: Number(searchResults?.total || filteredDocuments.length),
    });
  }
  throwIfRequestAborted(signal);
  // Every composer crosses the same one-pack boundary, including reviewed
  // navigation and typed adapters that do not use createPortalDraft.
  if (!draft.evidence?.sourceEvidencePack) {
    draft.evidence = {
      ...draft.evidence,
      sourceEvidencePack: buildEvidencePack({ sources: draft.sources, query: retrievalQuery }),
    };
    draft = draft.evidence.answerable === true
      ? finalizeVisibleAnswerWitnesses(draft, retrievalQuery, draft.evidence.sourceEvidencePack)
      : attachEvidenceExcerpts(draft, retrievalQuery, draft.evidence.sourceEvidencePack);
  }
  // A verified continuation answers the current question, not every word in
  // its inherited retrieval context. Its source pack and visible witnesses
  // must still pass before the narrower relevance check is used.
  const protectedContinuation = draft.evidence?.kind === "protected-notice-followup"
    && draft.sources?.some((source) => source.id === "forest-register-workflow");
  const mapContinuation = draft.evidence?.kind === "official-map-followup"
    && isContinuationFollowUp(cleanQuery);
  const relevanceQuery = (protectedContinuation || mapContinuation)
    && draft.evidence.sourceEvidencePack?.complete === true
    && answerClaimsHaveVisibleWitnesses(draft)
    ? cleanQuery : retrievalQuery;
  draft = withoutOffTargetAnswer(draft, relevanceQuery);
  draft.generatedAt = new Date().toISOString();
  let evidencePack = draft.evidence?.sourceEvidencePack;
  const canGenerate = shouldGenerateGroundedAnswer(draft) && evidencePack?.complete === true
    && !draft.evidence?.narrowExplanation
    && !(draft.evidence?.lawDefinitionIntro && draft.answer?.intro === draft.evidence.lawDefinitionIntro);
  const llmBudget = remainingBudget(deadlineAt, 300);
  const passesLawDraftGate = draft.evidence?.practicalModelCompletion === true || !citesRawLawSection(draft);
  if (canGenerate && llmBudget >= 500 && (typeof onDraft === "function" || typeof onPrivateDraft === "function") && passesLawDraftGate) {
    throwIfRequestAborted(signal);
    const streamedDraft = withForestContextChart(withLandUseShareChart(withoutOffTargetFallback(draft), retrievalQuery, searchResults?.items, { now: startedAt }), retrievalQuery, searchResults?.items, { now: startedAt });
    // A no-answer card is a starting point for the model, not a result the
    // reader can use yet. Publishing it as a draft makes the page announce
    // "Vastust ei leitud" while the grounded answer is still being written.
    // The final answer event still carries it if no better answer is accepted.
    const provisionalNoAnswer = streamedDraft.answer?.eyebrow === NO_ANSWER_EYEBROW;
    if (typeof onPrivateDraft === "function") onPrivateDraft(structuredClone(streamedDraft));
    if (typeof onDraft === "function" && !provisionalNoAnswer) {
      onDraft(withCausalAttributionScope(publicResponse(streamedDraft, { now: startedAt }), relevanceQuery));
    }
  }
  // Keep the accepted deterministic result detached from both the provider
  // input and any streamed consumer. A ready model answer must rebind its
  // visible citation witnesses before it can replace this snapshot.
  // The off-target card is still the model's starting card. A model answer
  // that only repeats it is the same wrong answer, so it is rejected.
  let deterministicDraft = withoutOffTargetFallback(structuredClone(draft));
  // Keep opaque source admission on our snapshot, never on provider copies.
  // Cloning a descriptor cannot recreate its private constructor binding.
  deterministicDraft.sources = deterministicDraft.sources.map((source, index) => ({
    ...source,
    ...(draft.sources[index]._visibleServiceWitness
      ? { _visibleServiceWitness: draft.sources[index]._visibleServiceWitness } : {}),
  }));
  deterministicDraft.evidence.sourceEvidencePack = evidencePack;
  // Never hand the model the full remaining budget: its attempt timers
  // would then run into the shared deadline, and the resulting abort
  // converts a ready cited draft into a timeout message. Keep a tail margin
  // for rebinding, serialization and transport so the deterministic draft
  // is always still deliverable; skip the attempt when even that margin
  // does not fit.
  const LLM_TAIL_MARGIN_MS = 1_500;
  const llmAttemptCeilingMs = llmBudget - LLM_TAIL_MARGIN_MS;
  const modelStarted = canGenerate
    && llmAttemptCeilingMs >= 500
    && passesLawDraftGate;
  const providerMenu = modelStarted && draft.evidence?.generalReadingMenu
    && (generateAnswer !== generateGroundedAnswer || canStartGroundedAnswer())
    ? generalReadingProviderMenu(retrievalQuery, draft) : null;
  const providerDraft = modelStarted ? modelStartingDraft(providerMenu?.draft || draft) : null;
  const providerEvidencePack = providerMenu?.pack || (modelStarted && draft.evidence?.generalPassageReading
    ? externalModelEvidencePack(evidencePack, providerDraft.sources) : evidencePack);
  if (modelStarted && typeof onModelStart === "function") onModelStart();
  let llmResult = modelStarted
    ? await generateAnswer(cleanQuery, providerDraft, {
      timeoutMs: llmAttemptCeilingMs,
      signal,
      retrievalQuery,
      clientKey: llmClientKey,
      evidencePack: providerEvidencePack,
      ...(draft.evidence?.generalPassageReading ? { singlePassageAttempt: true } : {}),
    })
    : { answer: null, acceptedClaims: [], attempt: {
      provider: "deterministic-current-evidence",
      status: shouldGenerateGroundedAnswer(draft) ? "degraded" : "not-applicable",
      reason: !shouldGenerateGroundedAnswer(draft) ? "not-applicable"
        : !evidencePack?.complete ? "evidence-insufficient" : "budget",
    } };
  if (modelStarted && typeof onModelUsage === "function") {
    onModelUsage(searchUsageTelemetry(llmResult, { modelStarted: true }));
  }
  throwIfRequestAborted(signal);

  let visibleCheck = "";
  let visibleRejected = false;
  const checkVisible = (candidate) => {
    if (!answerClaimsHaveVisibleWitnesses(candidate)) return "visible-witness-missing";
    if (!answerCardAnswersQuery(candidate, retrievalQuery, { deterministicEvidence: false })) return "asked-concept-missing";
    const text = answerCardText(candidate);
    if (noticeAnswerWithoutNoticeIntent(cleanQuery, text)) return "unrelated-notice-in-answer";
    if (!repeatsOffTargetLead(draft, text)) return "";
    if (draft.evidence.answerIntent === "multi-source-synthesis") {
      // A substantive statement about one subject is incomplete on its own.
      // It can remain once the rebound answer also covers the other subjects.
      const [lead] = splitTextPassages(draft.evidence.offTargetIntro);
      const partial = comparisonSubjectCoverage(retrievalQuery, [lead]);
      if (partial.missing.length && partial.missing.length < partial.subjects.length) {
        const statements = [candidate.answer.intro, ...candidate.answer.parts.map((part) => part.text)]
          .flatMap(splitTextPassages);
        if (!comparisonSubjectCoverage(retrievalQuery, statements).missing.length) return "";
      }
    }
    return "repeats-off-target-lead";
  };
  if (llmResult.answer) {
    const modelEvidencePack = providerMenu?.pack || evidencePack;
    let modelDraft = rebindAnswerCitationsToVisibleWitnesses(attachEvidenceExcerpts({
      ...structuredClone(deterministicDraft),
      sources: providerMenu ? providerMenu.draft.sources : deterministicDraft.sources,
      evidence: providerMenu
        ? { ...deterministicDraft.evidence, sourceEvidencePack: modelEvidencePack }
        : deterministicDraft.evidence,
      answer: structuredClone(llmResult.answer),
    }, retrievalQuery, modelEvidencePack));
    visibleCheck = checkVisible(modelDraft);
    // One cited source can carry a forest-notice filing sentence beside the
    // facts the reader asked for. Drop only that sentence and re-check what
    // remains before rejecting a ready answer.
    if (visibleCheck === "unrelated-notice-in-answer") {
      const repaired = withoutUnrelatedNoticePassages(cleanQuery, modelDraft);
      if (repaired !== modelDraft) {
        modelDraft = repaired;
        visibleCheck = checkVisible(modelDraft);
      }
    }
    if (!visibleCheck && deterministicDraft.evidence.forestRegisterWfsProcedure) {
      // Keep grounded model text and add only instructions it did not provide.
      // The completed card must cross the same visible evidence gate.
      const answer = composeForestRegisterWfsProcedure(modelDraft.answer, deterministicDraft.answer.introCitations);
      if (!answer) {
        visibleCheck = "forest-wfs-endpoint-missing";
      } else if (answer !== modelDraft.answer) {
        modelDraft = rebindAnswerCitationsToVisibleWitnesses(attachEvidenceExcerpts({
          ...modelDraft, answer,
        }, retrievalQuery, evidencePack));
        visibleCheck = checkVisible(modelDraft);
      }
    }
    visibleRejected = Boolean(visibleCheck);
    draft = visibleRejected ? withoutRawLawSection(deterministicDraft) : modelDraft;
    if (!visibleRejected && providerMenu) evidencePack = providerMenu.pack;
  } else {
    draft = withoutRawLawSection(deterministicDraft);
  }
  if (modelStarted && !deterministicDraft.evidence?.generalPassageReading
    && (!llmResult.answer || visibleRejected) && draft.answer?.eyebrow === NO_ANSWER_EYEBROW) {
    const candidate = exactSourceDurationFallback(retrievalQuery, deterministicDraft, evidencePack)
      || exactSourceRelationFallback(retrievalQuery, deterministicDraft, evidencePack);
    if (candidate && draftMatchesListingAndFilters(candidate, searchResults, filters)) {
      const checked = finalizeVisibleAnswerWitnesses(candidate, retrievalQuery, evidencePack);
      let answersQuestion = false;
      try {
        answersQuestion = assertAnswerAddressesQuery(answerCardText(checked), retrievalQuery);
      } catch {
        answersQuestion = false;
      }
      if (checked.answer?.intro === candidate.answer.intro && answersQuestion
        && answerCardAnswersQuery(checked, retrievalQuery) && answerClaimsHaveVisibleWitnesses(checked)) {
        draft = checked;
        deterministicDraft = checked;
        llmResult = {
          ...llmResult,
          answer: null,
          acceptedClaims: [],
          attempt: { ...llmResult.attempt, status: "degraded", reason: visibleRejected ? "visible-rejected" : llmResult.attempt?.reason || "local-rejected" },
        };
      }
    }
  }
  let recoveredReading = false;
  const completedOrdinaryAttempt = llmResult.attempt?.status === "degraded"
    && llmResult.attempt?.reason === "local-rejected" && !llmResult.answer;
  const dispatched = ["actual", "unknown"].includes(llmResult.usage_telemetry?.status)
    && Number.isSafeInteger(llmResult.usage_telemetry?.requests) && llmResult.usage_telemetry.requests > 0;
  if (modelStarted && dispatched && completedOrdinaryAttempt
    && deterministicDraft.evidence?.generalPassageReading === true
    && cleanQuery === retrievalQuery && draft.answer?.eyebrow === NO_ANSWER_EYEBROW
    && deterministicDraft.answer?.eyebrow === NO_ANSWER_EYEBROW) {
    const candidate = recoverOrdinaryReading(
      retrievalQuery, modelStartingDraft(deterministicDraft), deterministicDraft,
      externalModelEvidencePack(evidencePack, deterministicDraft.sources), searchResults, filters, checkVisible,
    );
    if (candidate) {
      draft = candidate;
      deterministicDraft = candidate;
      evidencePack = candidate.evidence.sourceEvidencePack;
      recoveredReading = true;
      llmResult = {
        ...llmResult,
        answer: null,
        acceptedClaims: [],
        attempt: { ...llmResult.attempt, status: "degraded", reason: "local-rejected" },
      };
    }
  }
  // The same single provider reply may carry source sentences it judged
  // relevant. They are shown only when no grounded answer was accepted and
  // every deterministic quote check holds, as a labelled partial answer.
  if (modelStarted && deterministicDraft.evidence?.generalPassageReading === true) {
    const grounded = llmResult.answer ? (visibleRejected ? "visible-rejected" : "accepted") : "none";
    let quoteLane = grounded === "accepted" ? "grounded-accepted" : "not-eligible";
    if (dispatched && !recoveredReading && grounded !== "accepted"
      && cleanQuery === retrievalQuery && draft.answer?.eyebrow === NO_ANSWER_EYEBROW
      && deterministicDraft.answer?.eyebrow === NO_ANSWER_EYEBROW) {
      const attemptMenu = providerMenu?.draft || deterministicDraft;
      const { draft: candidate, code } = composeQuoteAnchoredPartial(
        retrievalQuery, llmResult.quotes, attemptMenu.sources, providerEvidencePack, searchResults, filters,
      );
      quoteLane = code;
      if (candidate) {
        draft = candidate;
        deterministicDraft = candidate;
        evidencePack = candidate.evidence.sourceEvidencePack;
        llmResult = {
          ...llmResult,
          answer: null,
          acceptedClaims: [],
          attempt: { ...llmResult.attempt, status: "degraded", reason: "local-rejected" },
        };
      }
    } else if (recoveredReading) quoteLane = "recovered-reading";
    logOrdinaryAttempt({
      menuSize: providerEvidencePack?.entries?.length ?? 0,
      guideEntries: (providerEvidencePack?.entries || []).filter((entry) => entry.evidence_scope !== undefined).length,
      quotesReturned: llmResult.quotesReturned ?? 0,
      quotesUsable: llmResult.quotes?.length ?? 0,
      requests: llmResult.usage_telemetry?.requests ?? 0,
      grounded,
      quoteLane,
      attemptStatus: llmResult.attempt?.status ?? "none",
      attemptReason: llmResult.attempt?.reason ?? "none",
      check: attemptCheckCode(visibleCheck, llmResult.attempt) || "none",
    });
  }
  if (draft.answer?.eyebrow === NO_ANSWER_EYEBROW) {
    const regeneration = composeRegenerationLawFallback(cleanQuery, retrievalQuery, searchResults, { now: startedAt });
    if (regeneration && draftMatchesListingAndFilters(regeneration, searchResults, filters)) {
      draft = regeneration;
      deterministicDraft = regeneration;
      evidencePack = regeneration.evidence.sourceEvidencePack;
    }
  }
  if (noticeAnswerWithoutNoticeIntent(cleanQuery, answerCardText(draft))) {
    draft = { ...draft, answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" }, clarification: null };
  }
  // The model's answer was turned down because it did not answer the question
  // (no amount, wrong place, other intent). The source card shown instead must
  // then pass the same test itself: round 15 showed "Küll aga … RMK ei ole ühtki
  // vääriselupaika raiunud" for "kui palju on vääriselupaiku". A card that does
  // answer (a reviewed figure) stays; structured figure and law cards stay.
  if (SOURCE_EXTRACT_EYEBROWS.has(draft.answer?.eyebrow)
    && INTENT_REJECTION.test((!llmResult.answer || visibleRejected) ? attemptCheckCode(visibleCheck, llmResult.attempt) || "" : "")) {
    let cardAnswers;
    if (recoveredReading) {
      cardAnswers = evidencePackMatchesSources(evidencePack, draft.sources)
        && citedPropositionCoverage(retrievalQuery, [{
          text: draft.answer.intro, citations: draft.answer.introCitations,
        }], evidencePack)
        && !checkVisible(draft);
    } else if (isForestRegisterAccessIntent(forestEvidenceIntent(retrievalQuery)?.kind)) {
      cardAnswers = evidencePack?.complete === true
        && answerClaimsHaveVisibleWitnesses(draft)
        && answerCardAnswersQuery(draft, retrievalQuery);
    } else {
      cardAnswers = true;
      try {
        assertAnswerAddressesQuery([draft.answer.intro, ...(draft.answer.parts || []).map((part) => part.text)].join(" "),
          draft.evidence?.openReadingCoverageQuery || retrievalQuery);
      } catch {
        cardAnswers = false;
      }
    }
    if (!cardAnswers) {
      draft = { ...draft, answer: { ...draft.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" }, clarification: null };
    }
  }
  // Later local or model fallbacks must not bypass the same period check.
  draft = withoutUnsupportedDatedQuantity(draft, retrievalQuery);
  deterministicDraft = withoutUnsupportedDatedQuantity(deterministicDraft, retrievalQuery);
  draft.usage_telemetry = searchUsageTelemetry(llmResult, { modelStarted });
  // The caveat scopes an excerpt the card shows. A no-answer card shows none,
  // so it never gains the note, whether the blanking happened above or the
  // model itself returned the no-answer card.
  if (draft.answer?.eyebrow !== NO_ANSWER_EYEBROW) {
    const noticeCaveat = withNoticeScopeCaveat(draft.answer?.note, cleanQuery, draft.evidence?.answerIntent);
    if (noticeCaveat !== draft.answer?.note) draft.answer = { ...draft.answer, note: noticeCaveat };
  }
  // Related navigation is reviewed local product copy, never provider output.
  draft.related = reviewedRelatedQuestions(draft.related, 6);
  draft.generatedAt = new Date().toISOString();
  draft = withForestContextChart(withLandUseShareChart(draft, retrievalQuery, searchResults?.items, { now: startedAt }), retrievalQuery, searchResults?.items, { now: startedAt });
  draft = retainWitnessedSuggestions(draft, retrievalQuery);
  deterministicDraft = retainWitnessedSuggestions(deterministicDraft, retrievalQuery);
  const publishedResponse = publicResponse(draft, { now: startedAt });
  const deterministicResponse = publicResponse(deterministicDraft, { now: startedAt });
  const durationMs = Date.now() - startedAt;
  const evidenceKind = draft.evidence?.kind;
  const spatialDegraded = evidenceKind === "official-spatial-snapshot"
    && Object.values(draft.evidence?.states || {}).some((state) => state === "unavailable");
  const structuredStale = evidenceKind === "structured-forest-balance"
    && draft.sources.some((source) => source._stale === true);
  const cacheEligible = (
    evidenceKind === "safe-abstention"
    || evidenceKind === "needs-clarification"
    || evidenceKind === "official-live-routing"
    || evidenceKind === "structured-national-weather-forecast"
    || evidenceKind === "structured-source-fact-check"
    || (evidenceKind === "structured-forest-balance" && !structuredStale)
    || (evidenceKind === "official-spatial-snapshot" && !spatialDegraded)
  );
  const ttlMinutes = [
    "official-live-routing",
    "structured-national-weather-forecast",
    "structured-forest-balance",
  ].includes(evidenceKind) ? 5 : 20;
  const bindingsFor = (response, sourceDraft) => Object.fromEntries((response.sources || []).map((source) => {
    const originals = sourceDraft.sources.filter((candidate) => (
      stablePublicResultId(candidate) === source.id
      && candidate.url === source.url && candidate.locator === source.locator
      && Number.isInteger(candidate.citation) && candidate.citation > 0
    ));
    if (originals.length !== 1) return [source.citation, undefined];
    const original = originals[0];
    const binding = evidencePack?.bindings[original.citation];
    const retained = sourceEvidenceBinding(original);
    const packed = evidencePack?.entries.filter((entry) => entry.citation === original.citation);
    return [source.citation, binding && packed?.length === 1
      && retained.witnessKey !== null && retained.witnessKey === binding.witnessKey
      && retained.version === binding.version && retained.snapshotHash === binding.snapshotHash ? binding : undefined];
  }));
  const publishedBindings = bindingsFor(publishedResponse, draft);
  const deterministicBindings = bindingsFor(deterministicResponse, deterministicDraft);
  const missingFacets = deterministicDraft.evidence?.practicalModelCompletion
    ? deterministicDraft.evidence.missingFacets : null;
  const outcome = deliveredOutcome({
    publishedResponse, deterministicResponse, deterministicCacheValue: deterministicDraft, acceptedClaims: llmResult.acceptedClaims,
    attempt: visibleRejected && llmResult.attempt
      ? { ...llmResult.attempt, reason: "visible-rejected" } : llmResult.attempt,
    evidenceKind, cacheEligible, publishedBindings, deterministicBindings,
    preserveCheckedImpact: deterministicDraft.evidence?.openImpactRetained === true,
    // This pack contains only the checked source sentence, which did not prove
    // the listed facets. A model rewrite cannot turn that partial into a full answer.
    preserveCheckedPartial: Array.isArray(deterministicDraft.evidence?.openImpactMissingFacets)
      && deterministicDraft.evidence.openImpactMissingFacets.length > 0,
    resolvePartialContribution: missingFacets
      ? (fields) => practicalGuidanceContribution(missingFacets, fields, deterministicResponse, retrievalQuery)
      : undefined,
  });
  const scopedResponse = withCausalAttributionScope(outcome.response, relevanceQuery);
  // Status words only, never question or provider text: why the model did or
  // did not contribute is otherwise visible only inside the database. A local
  // rejection records the rejected sentence and the source sentence it was
  // public card carries the codes alone.
  const response = outcome.attempt
    ? {
      ...scopedResponse,
      answerAttempt: {
        status: outcome.attempt.status,
        reason: outcome.attempt.reason,
        ...(attemptCheckCode(visibleCheck, llmResult.attempt) ? { check: attemptCheckCode(visibleCheck, llmResult.attempt) } : {}),
      },
    }
    : scopedResponse;
  const acceptedModelAnswer = outcome.answerProvider !== "deterministic-current-evidence"
    && outcome.answerStatus === "ready"
    && !visibleRejected
    && Array.isArray(llmResult.acceptedClaims)
    && llmResult.acceptedClaims.length > 0;
  const cacheableResponse = listingBackedCache
    && Boolean(response.answer)
    && (outcome.cacheResponse || acceptedModelAnswer
      || (draft.evidence?.intentTemplate === true && draft.evidence?.practicalModelCompletion !== true));
  if (cacheableResponse && requestCanStillPersist({ signal, deadlineAt })) {
    const cacheResponse = prepareSearchAnswerCacheResponse(response, draft.sources, { now: Date.now() });
    if (cacheResponse) {
      const copyExpiry = publicationCopyExpiry(outcome.response);
      writeSearchAnswerCache({
        query: cleanQuery,
        revision: cacheRevision,
        response: cacheResponse,
        expiresAt: Math.min(
          Date.now() + ttlMinutes * 60_000,
          copyExpiry ?? Number.POSITIVE_INFINITY,
        ),
      });
    }
  }

  const fanoutCounts = fanoutCountsFromListing(searchResults);
  if (retainRequest && requestCanStillPersist({ signal, deadlineAt })) {
    await retainSearchPersistence(persistSearch({
      query: cleanQuery,
      response,
      cacheValue: deterministicDraft,
      cacheOutcome: outcome,
      revision: cacheRevision,
      answerProvider: outcome.answerProvider,
      answerStatus: outcome.answerStatus,
      attempt: outcome.attempt,
      ...(fanoutCounts.subqueryCount > 0 ? { fanout: fanoutCounts } : {}),
      documentIds: draft.evidence?.documentIds || [],
      durationMs,
      ttlMinutes,
      cacheResponse: listingBackedCache && outcome.cacheResponse,
      signal,
      deadlineAt,
    }), onBackgroundCleanup);
  }
  return response;
}

export function searchTimeoutFallback(cleanQuery, {
  assessmentQuery = cleanQuery,
  searchResults,
  filters = {},
  reason = "deadline",
  startedAt = Date.now(),
} = {}) {
  const assessment = assessSearchQuery(assessmentQuery);
  const structuredCandidate = composeCurrentWeatherObservationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeNationalWeatherForecastResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeLatestPublishedHydrologyResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeEelisEmajogiPublicWatercourseResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeEelisNaturaSiteResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeHarvestShareResponse(assessmentQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeMetsandusteatmikResponse(assessmentQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeSmiIncrementResponse(assessmentQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeForestSeriesResponse(assessmentQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeStatisticsWaterAbstractionResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeStatisticsHazardousWasteResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeStatisticsTotalWasteRecoveryResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeStatisticsWastewaterBht7Response(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeClimateDailyMeanResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeMunicipalWasteRecyclingResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
    now: startedAt,
  }) || composeWasteFacilitiesNavigationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeTopicDataOverviewResponse(assessmentQuery, searchResults?.items, {
    total: searchResults?.total,
    publicQuery: cleanQuery,
  }) || composeOfficialServiceNavigationResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  }) || composeAmbiguousDomainGuidanceResponse(cleanQuery, searchResults?.items, {
    total: searchResults?.total,
  });
  const structuredIndicator = draftMatchesListingAndFilters(
    structuredCandidate,
    searchResults,
    filters,
  ) ? structuredCandidate : null;
  if (structuredIndicator) return publicResponse(withoutOffTargetAnswer(structuredIndicator, cleanQuery), { now: startedAt });
  if (assessment.kind !== "answerable") {
    const scopeDraft = composeScopeResponse(cleanQuery, assessment);
    if (draftMatchesListingAndFilters(scopeDraft, searchResults, filters)) {
      return publicResponse(scopeDraft, { now: startedAt });
    }
    const visible = rankPortalDocuments(
      assessmentQuery,
      conventionalEvidenceDocumentsFromListing(searchResults, assessmentQuery)
        .filter((document) => resultMatchesFilters(document, filters)),
      { sort: filters.sort, now: startedAt },
    );
    return publicResponse(composeSearchResponse(cleanQuery, visible, {
      answerable: false,
      hasRelevantResults: Boolean(searchResults?.items?.length),
      clarification: "Valitud filtrid välistavad selle küsimuse jaoks vajaliku reaalaja- või registriallika või see puudub nähtavast tulemusehulgast. Lähtesta filter või täpsusta päringut.",
      evidenceKind: "filtered-scope-exclusion",
      limit: 6,
      total: Number(searchResults?.total || visible.length),
    }), { now: startedAt });
  }
  const sourceUnavailable = reason === "source-error";
  const capacityLimited = reason === "capacity";
  const ranked = searchResults?.items?.length
    ? rankPortalDocuments(
      assessmentQuery,
      conventionalEvidenceDocumentsFromListing(searchResults, assessmentQuery)
        .filter((document) => resultMatchesFilters(document, filters)),
      { sort: filters.sort, now: startedAt },
    )
    : [];
  const quality = assessEvidence(cleanQuery, ranked);
  const draft = composeSearchResponse(cleanQuery, ranked, {
    answerable: false,
    clarification: capacityLimited
      ? "Otsing teenindab praegu mitut päringut korraga. Proovi paari sekundi pärast uuesti."
      : sourceUnavailable
        ? "Osa värskeid allikaid ei vastanud. Proovi uuesti või lisa täpsem objekt, näitaja, piirkond või aasta."
        : "Värskete allikate laadimine võttis liiga kaua. Proovi uuesti või lisa täpsem objekt, näitaja, piirkond või aasta.",
    evidenceKind: capacityLimited
      ? "capacity-fallback"
      : sourceUnavailable ? "source-unavailable-fallback" : "deadline-fallback",
    limit: 6,
    quality,
  });
  // A timeout or an unavailable source must not leave the reader with an empty
  // answer card above the result list. When one already ranked official page
  // carries the answer as its own sentence, show that sentence with its
  // citation and say plainly that the model wording did not arrive. The result
  // list stays below the card either way.
  // A single sentence from one document only answers a single-value question.
  // A query about the present ("tänavu", "praegu", "viimati") needs a current
  // document, and a query that compares, aggregates or tracks change over time
  // needs the comparison itself, so both fall back to the honest timeout card
  // instead of lifting one unrelated observation into the answer slot.
  const freshnessSensitive = queryNeedsFreshness(cleanQuery);
  const multiObservationQuery = /(?:^|[^\p{L}])(?:v[oõ]rdl\w*|erinevu\w*|muutu\w*|trend\w*|keskmis\w*|ajalug\w*|areng\w*|summa\w*|k[oõ]rgem\w*|madalam\w*|suurem\w*|v[aä]iksem\w*|k[uü]mnend\w*|aastat(?:e|el|eil)\w*|aastan[ui]|aastas\w*|saadik\w*|alguse\w*|periood\w*|vahemik\w*|viimase\w*|viimast\w*|p[aä]rast\w*|t[äa]navu\w*|t[äa]na\w*|praegu\w*|praegus\w*|hetke\w*|j[äa]rgmis\w*|eelmis\w*|mullu\w*|m[öo]ödunud\w*|üleeelmis\w*|üleeel\w*|k[aä]esolev\w*|tuleval?\w*)\b/iu.test(cleanQuery);
  const requestedYear = new Date(startedAt).getFullYear();
  const extractDocument = !multiObservationQuery
    ? ranked.find((document) => {
      if (!sourceCanSupportPublicCitation(document, { now: startedAt }).eligible) return false;
      if (LAW_SECTION_URL.test(document.url || "")) return false;
      if (!freshnessSensitive) return true;
      const publishedAt = resultPublishedAt(document);
      return publishedAt !== null && new Date(publishedAt).getFullYear() >= requestedYear;
    })
    : null;
  // The visible witness is copied text, so it crosses the same publisher
  // decision as the model evidence. The document is projected for the evidence
  // purpose, the extract is chosen from that projected body, and the published
  // excerpt is that same text, so the fallback can never publish more than the
  // publisher allowed.
  const extractCopy = extractDocument
    ? projectSourceCopy(extractDocument, {
      purpose: "evidence",
      query: cleanQuery,
      limit: SOURCE_EVIDENCE_COPY_CHARS,
    })
    : null;
  const extractFields = extractCopy?.permitted ? extractCopy.fields : null;
  const extractText = extractFields
    ? String(extractFields.content ?? extractFields.summary ?? "")
    : "";
  const citedExtract = extractText
    ? directEvidenceExtract(
      cleanQuery,
      { ...extractDocument, summary: String(extractFields.summary ?? ""), content: extractText },
      null,
      { requireSubject: true },
    )
    : "";
  const citedExtractCitation = citedExtract
    ? sourceCitation(draft.sources.find((source) => source.id === extractDocument.id))
    : 0;
  if (citedExtract && citedExtractCitation) {
    draft.sources = draft.sources.map((source) => (source.id === extractDocument.id
      ? { ...source, evidenceExcerpt: extractText }
      : source));
    // The extract is the visible witness the reader can open; the citation is
    // kept only if that witness really contains it.
    if (claimHasVisibleWitness(citedExtract, extractText, citedExtract, cleanQuery)) {
      draft.answer.eyebrow = "Allika viidatud väljavõte";
      draft.answer.intro = citedExtract;
      draft.answer.introCitations = [citedExtractCitation];
      draft.answer.parts = [];
      draft.answer.aiUnavailable = true;
      draft.answer.note = `Allika enda sõnastus, mitte mudeli koondvastus.${capacityLimited ? " Otsing teenindas samal ajal mitut päringut." : sourceUnavailable ? " Osa värskeid allikaid ei vastanud." : ""}`;
      draft.answer.aiUnavailableExtract = true;
      const admittedExtract = withoutOffTargetAnswer(draft, cleanQuery);
      if (admittedExtract.answer?.eyebrow !== NO_ANSWER_EYEBROW) return publicResponse(admittedExtract, { now: startedAt });
    }
  }
  draft.answer.eyebrow = capacityLimited
    ? "Otsing on praegu koormatud"
    : sourceUnavailable ? "Osa allikaid ei vastanud" : "Otsing võttis liiga kaua";
  draft.answer.intro = capacityLimited
    ? "Otsing teenindab praegu mitut päringut korraga ning uut faktivastust ei koostatud. See ei tähenda, et otsitud andmeid ei ole."
    : sourceUnavailable
      ? "Osa värskeid allikaid ei vastanud ning uut faktivastust ei koostatud. See ei tähenda, et otsitud andmeid ei ole."
      : "Värskete allikate laadimine ei jõudnud vastuse ajapiiri sisse. See ei tähenda, et otsitud andmeid ei ole.";
  draft.answer.introCitations = [];
  draft.answer.parts = [];
  draft.answer.aiUnavailable = true;
  draft.answer.note = ranked.length
    ? capacityLimited
      ? "Proovi otsingut paari sekundi pärast uuesti."
      : sourceUnavailable
      ? "Juba leitud ametlikud allikad on kuvatud tulemuste loendis, kuid ajutise vea järel neist uut faktivastust ei koostatud. Proovi otsingut uuesti."
      : "Juba leitud ametlikud allikad on kuvatud tulemuste loendis, kuid neist ei koostatud ajapiiri järel uut faktivastust. Proovi otsingut uuesti."
    : capacityLimited
      ? "Proovi otsingut paari sekundi pärast uuesti."
      : "Proovi otsingut uuesti või lisa täpsem objekt, näitaja, piirkond või aasta.";
  return publicResponse(draft, { now: startedAt });
}

export function createDeadlineCleanupLease(finalize = () => undefined) {
  const pending = new Set();
  let finished = false;
  let finalized = false;
  const maybeFinalize = () => {
    if (finalized || !finished || pending.size) return;
    finalized = true;
    finalize();
  };
  const track = (operation) => {
    if (!operation) return Promise.resolve();
    const cleanup = Promise.resolve(operation).catch(() => undefined);
    pending.add(cleanup);
    cleanup.then(() => {
      pending.delete(cleanup);
      maybeFinalize();
    });
    return cleanup;
  };
  return {
    track,
    finish() {
      finished = true;
      maybeFinalize();
    },
    pendingCount() {
      return pending.size;
    },
  };
}

export async function settleWithinDeadline(
  operation,
  timeoutMs,
  fallback,
  controller = new AbortController(),
  { onBackgroundCleanup } = {},
) {
  let timer;
  let timedOut = false;
  const operationPromise = Promise.resolve(operation);
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException("The search deadline expired", "AbortError"));
      resolve(undefined);
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([operationPromise, timeout]);
    if (!timedOut) return result;
    const cleanup = operationPromise.then(() => undefined, () => undefined);
    // Return the bounded response immediately. HTTP owners pass this cleanup
    // promise to a lease which retains their admission slot until the losing
    // database/upstream operation has actually released its resources.
    // Optional telemetry must never break the bounded timeout response: a
    // synchronously throwing callback would otherwise bypass the fallback.
    if (typeof onBackgroundCleanup === "function") {
      try {
        onBackgroundCleanup(cleanup);
      } catch {
        // Fall through to the fallback response below.
      }
    }
    return typeof fallback === "function" ? fallback() : fallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Returns the finalized public envelope. Do not call publicResponse again:
 * public source projection removes the private admission metadata it validates.
 */
export async function searchEnvironmentLive(query, options = {}) {
  const startedAt = Number(options.startedAt) || Date.now();
  const queryInput = canonicalizePublicSearchQuery(query);
  if (queryInput.reason === "empty") return composeSearchResponse("", [], { limit: 3, total: 0 });
  const directAssessment = assessSearchQuery(query);
  if (!queryInput.ok) {
    return publicResponse(composeScopeResponse(queryInput.ok ? queryInput.query : "", directAssessment), { now: startedAt });
  }
  const originalCleanQuery = queryInput.query;
  const ownerNarrative = hasVolunteeredOwnerAdvicePreamble(originalCleanQuery);
  const cleanQuery = ownerNarrative ? minimizePublicProviderQuery(originalCleanQuery) : originalCleanQuery;
  if (!cleanQuery) {
    const response = directAssessment.kind === "out-of-scope"
      ? composeScopeResponse(originalCleanQuery, directAssessment)
      : composeNoAnswerResponse(originalCleanQuery);
    return publicResponse(response, { now: startedAt });
  }
  // Matching and privacy always use the security canonical form. Only the
  // caller's own public response may echo ordinary, bounded human spelling.
  const displayQuery = typeof query === "string" && !/[\p{C}]/u.test(query)
    ? query.normalize("NFC").replace(/\s+/gu, " ").trim()
    : "";
  let unverifiedNarrativeContext = false;
  const echoDisplayQuery = (response) => {
    const displayed = displayQuery && displayQuery.length <= queryInput.maximumLength
      && response?.query === cleanQuery ? { ...response, query: displayQuery } : response;
    const cited = displayed?.answer?.introCitations?.length
      || displayed?.answer?.parts?.some((part) => part.citations?.length);
    if (!unverifiedNarrativeContext || !cited) return displayed;
    return {
      ...displayed,
      answer: {
        ...displayed.answer,
        eyebrow: "Osaline vastus",
        note: [displayed.answer.note, "Allikas ei kinnita eraldi, kas vastus kehtib ka küsimuse taustas kirjeldatud olukorras."].filter(Boolean).join(" "),
      },
    };
  };
  const projectOwnerNarrative = (value) => hasVolunteeredOwnerAdvicePreamble(value)
    ? minimizePublicProviderQuery(value) : value;
  const assessmentInput = canonicalizePublicSearchQuery(projectOwnerNarrative(options.assessmentQuery ?? cleanQuery));
  const retrievalInput = canonicalizePublicSearchQuery(projectOwnerNarrative(options.retrievalQuery ?? cleanQuery));
  if (!assessmentInput.ok || !retrievalInput.ok) {
    const rejectedValue = !assessmentInput.ok ? options.assessmentQuery : options.retrievalQuery;
    return publicResponse(composeScopeResponse("", assessSearchQuery(rejectedValue)), { now: startedAt });
  }
  const contextualAssessment = assessSearchQuery(assessmentInput.query);
  if (!isAllEnvironmentSearchEnabled()
    && (directAssessment.kind !== "out-of-scope" || ["outside-environment-domain", "personal-data-lookup"].includes(directAssessment.reason))
    && !isForestRelatedQuery(cleanQuery)
    && !(options.allowSafeEllipticalFollowUp === true
      && isContinuationFollowUp(cleanQuery)
      && isForestRelatedQuery(assessmentInput.query))) {
    return echoDisplayQuery(publicResponse(composeNoAnswerResponse(cleanQuery), { now: startedAt }));
  }
  const validatedEllipticalFollowUp = options.allowSafeEllipticalFollowUp === true
    && directAssessment.kind === "out-of-scope"
    && (isSafeEllipticalFollowUp(cleanQuery)
      // A follow-up whose own tokens name no new subject inherits the accepted
      // root's scope: every added token must be neutral, acronym, or
      // root-derived (see isContextAnchoredFollowUp). Hard scope, privacy and
      // language refusals are unaffected.
      || isContextAnchoredFollowUp(cleanQuery, options.rootContext || options.conversationContext || ""))
    // A period-only follow-up on a dated indicator assesses as
    // "requested-time-series-required" in context; the structured series
    // adapter answers it first, and otherwise the clarification stands.
    && ["answerable", "needs-clarification"].includes(contextualAssessment.kind);
  if (directAssessment.kind === "out-of-scope" && !validatedEllipticalFollowUp) {
    return echoDisplayQuery(publicResponse(composeScopeResponse(cleanQuery, directAssessment), { now: startedAt }));
  }
  // A short inflection or an ambiguous compound can refer to an unrelated
  // topic. It may open this route only when a permitted retained passage
  // independently answers the whole question.
  const inferredForestScope = !hasRecognizedForestVocabulary(cleanQuery, false)
    && !forestEvidenceIntent(cleanQuery)
    && analyzeQueryIntent(cleanQuery).topic !== "clearcut"
    && (FOREST_VOCABULARY_PATTERN.test(normalize(cleanQuery)) || queryTerms(cleanQuery).some(isInflectedForestDomainWord));
  if (inferredForestScope && assessmentInput.query === cleanQuery && retrievalInput.query === cleanQuery) {
    const firstQuestionMark = cleanQuery.indexOf("?");
    if ((firstQuestionMark >= 0 && firstQuestionMark !== cleanQuery.length - 1)
      || splitIndependentQuestions(cleanQuery)) {
      return echoDisplayQuery(publicResponse(composeNoAnswerResponse(cleanQuery), { now: startedAt }));
    }
    if (ownerNarrative && originalCleanQuery !== cleanQuery) {
      const prefix = originalCleanQuery.endsWith(cleanQuery)
        ? originalCleanQuery.slice(0, -cleanQuery.length) : originalCleanQuery;
      const contextWords = new Set(normalize(prefix).split(" "));
      const carriesContext = ["mu", "minu", "meie", "oma", "enda", "sinu", "teie", "nende",
        "parast", "enne", "ajal", "puhul", "kui", "juhul", "tingimusel", "tottu"].some((word) => contextWords.has(word));
      if (carriesContext || !allowsGeneralModelReading(originalCleanQuery)) {
        return echoDisplayQuery(publicResponse(composeNoAnswerResponse(cleanQuery), { now: startedAt }));
      }
    }
    const retained = retainedOrdinaryEvidence(options.searchResults);
    const reading = selectOrdinaryOpenEvidence(cleanQuery, retained, { now: startedAt });
    // The ordinary protective reader checks the actor and affected subject
    // after the change verb. A method or exclusion before that verb has no
    // such proof, so this partial witness cannot establish the route.
    const uncheckedPrefix = reading?.scopedPartial && reading.unverifiedActionPrefix !== false;
    const opensRoute = reading?.exact ? !uncheckedPrefix : retainedReadingCoversEveryRoot(cleanQuery, retained);
    if (!opensRoute) {
      return echoDisplayQuery(publicResponse(composeNoAnswerResponse(cleanQuery), { now: startedAt }));
    }
    unverifiedNarrativeContext = ownerNarrative && originalCleanQuery !== cleanQuery;
  }
  const filingCandidate = noticeFilingCandidate(cleanQuery);
  const safeRetrievalQuery = retrievalInput.query === cleanQuery && filingCandidate ? filingCandidate : retrievalInput.query;
  const contextInput = canonicalizePublicSearchQuery(options.conversationContext || "", {
    maximumLength: 1_400,
  });
  const safeConversationContext = contextInput.ok ? projectOwnerNarrative(contextInput.query) : "";
  const canonicalFallbackOptions = {
    ...options,
    assessmentQuery: assessmentInput.query,
    retrievalQuery: safeRetrievalQuery,
    conversationContext: safeConversationContext,
  };
  let acceptedGroundedDraft = null;
  let admittedGroundedDraft = null;
  let modelAttemptStarted = false;
  let modelUsageTelemetry = null;
  // Cloning drops symbols. Carry the expiry and the opaque source admission
  // together; neither is serialized into the public job event.
  const carryCopyBound = (copy, original) => {
    for (const key of [ANSWER_SOURCE_EXPIRY, ANSWER_SOURCE_PROOF]) {
      if (!Object.hasOwn(original, key)) continue;
      Object.defineProperty(copy, key, {
        value: original[key],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return copy;
  };
  const captureGroundedDraft = (draft) => {
    // publicResponse intentionally shares nested answer objects with the
    // internal draft. Detach the accepted deterministic result before the
    // provider sees that draft, and give stream consumers their own copy too.
    // A timeout or provider failure can then never expose partially mutated
    // answer text without its original citations.
    acceptedGroundedDraft = carryCopyBound(structuredClone(draft), draft);
    if (typeof options.onDraft === "function") {
      options.onDraft(echoDisplayQuery(carryCopyBound(structuredClone(acceptedGroundedDraft), acceptedGroundedDraft)));
    }
  };
  const capturePrivateDraft = (draft) => {
    // The public snapshot above has already lost the private publisher
    // witness, so a replay after the wait could not ask whether the copied
    // text is still releasable. Keep the admitted draft for that replay and
    // project it when the fallback is actually written.
    admittedGroundedDraft = draft;
  };
  const bestAvailableFallback = (reason) => {
    const fallback = (admittedGroundedDraft
      ? publicResponse(admittedGroundedDraft, { now: Date.now() })
      : acceptedGroundedDraft)
      || searchTimeoutFallback(cleanQuery, { ...canonicalFallbackOptions, reason });
    return fallback
      ? {
        ...fallback,
        usage_telemetry: modelUsageTelemetry
          || searchUsageTelemetry(null, { modelStarted: modelAttemptStarted }),
      }
      : fallback;
  };

  // The answer clock is its own contract: the listing no longer shares this
  // window, so a slow retrieval cannot shorten the model phase and a long
  // answer is bounded by the coordinated answer budget, not by an old 60 s
  // clamp in this module.
  const configuredDeadlineMs = configuredAnswerBudgetMs();
  const absoluteDeadline = Number(options.deadlineAt) || startedAt + configuredDeadlineMs;
  if (absoluteDeadline <= Date.now()) {
    return echoDisplayQuery(searchTimeoutFallback(cleanQuery, canonicalFallbackOptions));
  }
  const deadlineMs = Math.max(1, Math.min(configuredDeadlineMs, absoluteDeadline - Date.now()));
  const controller = new AbortController();
  const signal = options.signal && typeof AbortSignal.any === "function"
    ? AbortSignal.any([controller.signal, options.signal])
    : controller.signal;
  const operation = searchWithinBudget(cleanQuery, {
    startedAt,
    deadlineAt: absoluteDeadline,
    signal,
    assessmentQuery: assessmentInput.query,
    retrievalQuery: safeRetrievalQuery,
    searchResults: options.searchResults,
    filters: options.filters || {},
    conversationContext: safeConversationContext,
    llmClientKey: options.llmClientKey || "unknown",
    useCache: options.useCache !== false,
    // The reply echoes the owner's wording. Keep it out of shared caches and history.
    retainRequest: !filingCandidate && !volunteeredNoticePersonalPreamble(originalCleanQuery) && !ownerNarrative,
    onDraft: captureGroundedDraft,
    onPrivateDraft: capturePrivateDraft,
    onModelStart: () => {
      modelAttemptStarted = true;
    },
    onModelUsage: (usage) => {
      modelUsageTelemetry = usage;
    },
    readCache: typeof options.readCache === "function" ? options.readCache : readSearchCache,
    onBackgroundCleanup: options.onBackgroundCleanup,
    generateAnswer: typeof options.generateAnswer === "function"
      ? options.generateAnswer
      : generateGroundedAnswer,
    persistSearch: typeof options.recordSearch === "function" ? options.recordSearch : recordSearch,
  }).catch((error) => {
    if (options.signal?.aborted) {
      throw options.signal.reason instanceof Error ? options.signal.reason : error;
    }
    return bestAvailableFallback("source-error");
  });
  return echoDisplayQuery(await settleWithinDeadline(
    operation,
    deadlineMs,
    () => bestAvailableFallback("deadline"),
    controller,
    { onBackgroundCleanup: options.onBackgroundCleanup },
  ));
}
