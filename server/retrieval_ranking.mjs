import { createHash } from "node:crypto";
import { currentForestLawDocuments, currentForestLawSectionMatches, currentLawFellingTypeComparisonClaims, currentLawPurposeDescription, currentLawRegenerationClaims, definesLawTerm, focusedLawSection, lawNumberSections, topicalLawSection } from "./law-texts.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { measurementPeriodMatches } from "./measurement_period.mjs";
import { comparisonSubjects, plainFellingTypeComparisonSubjects } from "./comparison_query.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { shelterwoodRegenerationQuestion } from "./forest_regeneration.mjs";
import { officialCitationUrlEligibility, publicSourceAllowed } from "./citation-policy.mjs";
import { sameSourceResource, sourceEvidenceBinding, sourceResourceKey, sourceWitnessKey } from "./source-identity.mjs";
import { isClimateDailyMeanQuery } from "./climate.mjs";
import { isEelisEmajogiPublicWatercourseQuery, isEelisNaturaSiteQuery } from "./eelis.mjs";
import { isForestHarvestBalanceQuery, isLatestPublishedHydrologyQuery } from "./indicators.mjs";
import { resolveForestSeriesIntent, validatedForestSeriesProjection } from "./forest-series.mjs";
import { EU_FOREST_GUIDANCE_SCOPE } from "./eu_forest_guide.mjs";
import { forestrySourcePreference } from "./forestry-source-policy.mjs";
import { forestRegisterAccessPassages, isForestRegisterAccessIntent } from "./forest_access.mjs";
import { harvestShareIntent, validatedHarvestShareProjection } from "./harvest-share.mjs";
import { inventoryTerminologyMatches, prepareInventoryTerminology } from "./inventory_terminology.mjs";
import { landUseShareIntent, validatedLandUseShareProjection, validatedSmiLandCategoryDocument } from "./land-use-share.mjs";
import { allowsGeneralModelReading, openQuestionAlignmentForSources, prepareOrdinaryOpenEvidence, prepareReviewedDescription, retainRankedExplanationPlan } from "./open_question_alignment.mjs";
import {
  analyzePublicSearchQuery,
  assessSearchQuery,
} from "./search_query_assessment.mjs";
import { containsPrivatePersonLookup } from "./search_query_privacy.mjs";
import {
  directDirectoryDocumentIds,
  forestryIntentServiceDocumentIds,
} from "./search_selectors.mjs";
import { ADDITIONAL_OFFICIAL_SERVICE_DOCUMENTS, FOREST_OVERVIEW_URL } from "./search_catalogue.mjs";
import { forestNavigationRequest } from "./search_navigation_policy.mjs";
import {
  isReviewedGenericProtectedAreaConsentQuery,
  isReviewedPublicOrganizationProtectedBuildingContactQuery,
} from "./search_privacy_public_exceptions.mjs";
import { compileNormalizedRootMatcher, FOREST_STAND_PATTERN, forestEvidenceIntent, normalize, queryTerms, textHasQueryRoot } from "./search_query_terms.mjs";
import { asksForImpact, asksForPreciseQuantity, currentLawComparisonDescriptions, normalizedScoreFields, plainPurposeComparisonSubjects, prepareDocumentScoring, splitTextPassages } from "./search_evidence.mjs";
import { guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { projectSourceCopy, sourceCanSupportPublicCitation, sourceCopyPermission, sourceSupportsRouteClass } from "./source-registry.mjs";
import { classifyForestryGeographyScope, isReviewedEstonianCountyIdentity, requestsUnsupportedForestAreaBreakdown, requestsUnsupportedForestAreaTimeSeries, requestsUnsupportedForestAreaUnit, statisticalReferenceDimensions } from "./municipalities.mjs";
import { isStatisticsHazardousWasteQuery, isStatisticsTotalWasteRecoveryQuery, isStatisticsWastewaterBht7Query, isStatisticsWaterAbstractionQuery } from "./statistics.mjs";
import { clean, finiteMetric, hasIndependentEvidenceCapability, resultPublishedAt, deduplicateResults } from "./retrieval_deduplication.mjs";
import { resultMatchesFilters } from "./retrieval_listing.mjs";
import { currentListingEvidencePlan, retainOverviewPlan, selectSmiDefinitionEvidence, FOREST_OVERVIEW_ROLES, measurementEdition, forestAreaOnlyEvidence, forestComparisonRolesEvidence, hasForestRegisterRole, smiNationalEvidence, overviewEvidenceForDocument, factCheckEvidence, requestedQueryYear, requestedPeriodQuery, measurementPassagesContainRequestedYear, containsEvidenceYear, compareForestryFacts, genericForestryEvidence, beetlePassageMatchesYear, intentEvidenceForDocument, forestBalanceClaimEvidence, uniquePassages } from "./retrieval_evidence.mjs";
const CADASTRE_PATTERN = /\b\d{5}:\d{3}:\d{4}\b/u;
const CADASTRE_SERVICE_IDS = new Set(["official-cadastre-wfs", "official-forest-register-wfs"]);
const NAVIGATION_PRIORITY_ROUTE_CLASSES = new Set([
  "official_live_weather",
  "official_live_air",
  "official_live_water",
  "official_data_or_api",
  "official_spatial_or_register",
  "official_guidance",
  "official_legal_context",
  "official_environmental_assessment",
]);
function freshnessIntent(normalizedQuery) {
  return /\b(?:praeg\w*|hetke\w*|tana|homme|homne|ulehomme|reaalajas|uusim\w*|viimati|värske\w*|tänavu|tulevik\w*|trend\w*|muutu\w*|20(?:2[5-9]|[3-9]\d))\b/iu.test(normalizedQuery);
}

function authorityScore(sourceTier) {
  if (sourceTier === "official") return 1.4;
  if (sourceTier === "reviewed") return 0.9;
  if (sourceTier === "supplementary") return 0.1;
  return 0;
}

// Gentle decay so a ~15-year-old document no longer beats equally lexical
// current sources on generic queries. Bounded well below a single title-tag
// hit (7), so a genuinely strong older source still wins the direct match.
function staleSourcePenalty(ageYears) {
  if (ageYears === null || !Number.isFinite(ageYears) || ageYears <= 10) return 0;
  return Math.min(6, (ageYears - 10) / 2.5);
}

const AUXILIARY_QUERY_ROOTS = new Set([
  "muutus", "tulevik", "noor", "vanus", "tallinn", "tartu", "parnu", "parnumaa", "narva", "ida", "virumaa",
  "viljandi", "rakvere", "voru", "kuressaare", "haapsalu", "johvi",
]);

// Use only an independently verified, complete current section. A topical
// match may return a shortened passage, so keep the original as the witness.
function currentTopicalLaw(query, documents, now = Date.now(), filters) {
  const eligible = documents.filter((document) => currentForestLawSectionMatches(document, { now })
    && resultMatchesFilters(document, filters)
    && sourceCanSupportPublicCitation(document, { now }).eligible
    && projectSourceCopy(document, { purpose: "evidence", now }).permitted);
  const topical = topicalLawSection(query, eligible);
  return topical ? eligible.find((document) => document.id === topical.id && document.url === topical.url) || null : null;
}

function prioritizeCurrentTopicalLaw(query, ranked, available, options = {}) {
  const topical = currentTopicalLaw(query, available, options.now, options.filters);
  if (!topical) return ranked;
  const reordered = [{ ...topical, _focusedLawTopic: true }, ...ranked.filter((document) => document.id !== topical.id)];
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}


// This is deliberately a semantic contract rather than a prewritten answer:
// an answer is eligible only when one current result itself contains the
// quantity or both forestry data sources needed by the user’s question.
export function selectAnswerEvidence(query, documents = [], rankingOptions = {}) {
  // Privacy is normally enforced before retrieval. Recheck it here so a
  // future caller cannot obtain claim-bearing evidence for a named person's
  // property or ownership association by invoking the planner directly.
  if (containsPrivatePersonLookup(query)) return null;
  if (currentTopicalLaw(query, documents, rankingOptions.now, rankingOptions.filters)) return null;
  const intent = forestEvidenceIntent(query);
  if (!intent) return null;
  if (intent.kind === "forest-fact-check") {
    const selected = (documents || [])
      .filter((document) => document && !document._ranking?.typedListingContext && sourceCanSupportPublicCitation(document).eligible)
      .map((document) => ({ document, factCheck: factCheckEvidence(document, query) }))
      .find((candidate) => candidate.factCheck);
    if (!selected) {
      // A fact-check question is not answered by a generic amount, area or
      // volume overview. Without a body assertion paired with the source's own
      // correction, the honest outcome is that this evidence is missing.
      return {
        kind: intent.kind,
        strong: false,
        requiresStrictScopeEvidence: true,
        evidenceGroups: [],
        directDocumentId: null,
        passages: [],
        supportingDocumentIds: [],
        passagesByDocument: {},
        requiredRoles: [],
        roleWitnesses: {},
        evidenceRoles: null,
        reason: "fact-check-pair-required",
        missingEvidenceRequirements: [],
      };
    }
    const { document, factCheck } = selected;
    return {
      kind: intent.kind,
      strong: true,
      directDocumentId: document.id,
      passages: [...factCheck.passages],
      supportingDocumentIds: [document.id],
      passagesByDocument: { [document.id]: [...factCheck.passages] },
      requiredRoles: ["claims"],
      roleWitnesses: {
        claims: {
          documentId: document.id,
          ...sourceEvidenceBinding(document),
          passages: [...factCheck.passages],
        },
      },
      requiredOnly: true,
      evidenceGroups: [],
      evidenceRoles: { claims: document.id },
      claimPairs: factCheck.pairs.map((pair) => ({
        index: pair.index,
        claim: pair.claim,
        corrections: [...pair.corrections],
      })),
      missingEvidenceRequirements: [],
    };
  }
  const hasBeetleSubject = queryTerms(query).some((root) => ["urask", "feromoon", "puunispuu"].includes(root));
  const beetleYears = hasBeetleSubject ? normalize(query).match(/(?<!\d)(?:19|20)\d{2}(?!\d)/gu) || [] : [];
  const beetleCountyCase = hasBeetleSubject && normalize(query).split(/\s+/u).some((word) =>
    /maa(?:le|lt|l|s|st|ga)$/u.test(word)
      && isReviewedEstonianCountyIdentity(word.replace(/(?:le|lt|st|ga|l|s)$/u, "")));
  const numericForestAreaIntent = ["forest-area", "forest-covered-area", "forest-area-method", "forest-overview"]
    .includes(intent.kind);
  const geographyScope = classifyForestryGeographyScope(query);
  const unsupportedAreaBreakdown = numericForestAreaIntent
    && requestsUnsupportedForestAreaBreakdown(query);
  const unsupportedAreaTimeSeries = numericForestAreaIntent
    && requestsUnsupportedForestAreaTimeSeries(requestedPeriodQuery(query));
  const unsupportedAreaUnit = numericForestAreaIntent
    && requestsUnsupportedForestAreaUnit(query);
  const queryBoundGeography = [
    "reviewed-municipality",
    "unknown-locality",
    "estonian-region",
    "foreign-or-other-region",
  ].includes(geographyScope.kind) || beetleCountyCase;
  // Defense in depth: routing should mark every local/regional request as
  // query-bound, but evidence selection independently recomputes geography.
  // Thus a future routing regression still cannot bind Estonia-wide SMI prose
  // to a county, municipality, foreign country or unresolved locality.
  if (intent.requiresQueryBoundObservation
    || queryBoundGeography
    || unsupportedAreaBreakdown
    || unsupportedAreaTimeSeries
    || unsupportedAreaUnit) {
    const unsupportedClaimScope = unsupportedAreaBreakdown
      || unsupportedAreaTimeSeries
      || unsupportedAreaUnit;
    const navigationDocumentIds = unsupportedClaimScope
      ? []
      : (documents || [])
        .filter((document) => intent.serviceDocumentIds.includes(document?.id))
        .map((document) => document.id);
    const municipalGeography = ["reviewed-municipality", "unknown-locality"].includes(geographyScope.kind)
      || intent.kind === "municipality-forest-area";
    return {
      kind: intent.kind,
      strong: false,
      requiresStrictScopeEvidence: hasBeetleSubject,
      evidenceGroups: intent.evidenceGroups.map((group) => [...group]),
      directDocumentId: null,
      passages: [],
      supportingDocumentIds: [],
      passagesByDocument: {},
      navigationDocumentIds: [...new Set(navigationDocumentIds)],
      evidenceRoles: null,
      reason: unsupportedAreaBreakdown
        ? "requested-breakdown-required"
        : unsupportedAreaTimeSeries
          ? "requested-time-series-required"
          : unsupportedAreaUnit
            ? "requested-unit-conversion-required"
        : municipalGeography
          ? "local-observation-required"
          : "regional-observation-required",
      missingEvidenceGroups: [],
      missingEvidenceRequirements: [unsupportedAreaBreakdown
        ? "query-bound-category-year-unit-value"
        : unsupportedAreaTimeSeries
          ? "query-bound-time-series-year-unit-value"
          : unsupportedAreaUnit
            ? "validated-unit-conversion"
        : municipalGeography
          ? "query-bound-locality-year-unit-value"
          : "query-bound-geography-year-unit-value"],
    };
  }
  const queryYear = requestedQueryYear(query);
  let partialSpeciesStockComparison = false;
  if (intent.kind === "pine-versus-spruce") {
    const text = normalize(String(query).normalize("NFKC"));
    const years = [...new Set(text.match(/\b(?:19|20)\d{2}\b/gu) || [])];
    const wantsHectares = /\bhektar\w*\b/u.test(text);
    const wantsArea = wantsHectares || /\bpindala\w*\b/u.test(text);
    const volumeMentioned = /\b(?:maht|mahu)\w*\b/u.test(text);
    const volumeAsArea = /\b(?:pindal|hektar)\w*\s+(?:maht|mahu)\w*\b|\b(?:maht|mahu)\w*\s+(?:pindal|hektar)\w*\b/u.test(text);
    const wantsStock = textHasQueryRoot(text, "tagavara")
      || /\b(?:puiduvar|metsavar|puidumah|kogumah|tihumeet|kuupmeet)\w*\b|\b(?:m3|tm)\b/u.test(text)
      || (volumeMentioned && (!volumeAsArea || textHasQueryRoot(text, "puidu") || textHasQueryRoot(text, "puit")));
    if (years.length > 1 || years.some((year) => year !== "2024" && year !== "2025")
      || (wantsHectares && years.includes("2025")) || (wantsStock && !wantsArea)) {
      return {
        kind: intent.kind,
        strong: false,
        requiresStrictScopeEvidence: true,
        directDocumentId: null,
        supportingDocumentIds: [],
        passages: [],
        passagesByDocument: {},
        evidenceGroups: intent.evidenceGroups.map((group) => [...group]),
        missingEvidenceGroups: [],
        missingEvidenceRequirements: ["query-bound-year-unit-value"],
        reason: "species-comparison-year-unit-evidence-required",
      };
    }
    partialSpeciesStockComparison = wantsStock && wantsArea;
  }
  const eligibleDocuments = (documents || []).filter((document) =>
    !document._ranking?.typedListingContext && sourceCanSupportPublicCitation(document).eligible);
  const edition = measurementEdition(query, eligibleDocuments, rankingOptions.now);
  const dimensions = statisticalReferenceDimensions(query);
  if (numericForestAreaIntent && dimensions && /\bsmi\b/iu.test(String(query))
    && (!edition || edition.year !== dimensions.editionYear || edition.dataYear !== dimensions.referenceYear)) {
    return {
      kind: intent.kind, strong: false, requiresStrictScopeEvidence: true,
      directDocumentId: null, supportingDocumentIds: [], passages: [], passagesByDocument: {},
      evidenceGroups: [], evidenceRoles: null,
      reason: "source-edition-evidence-required",
      missingEvidenceRequirements: ["verified-source-edition-reference-row"],
    };
  }
  const rankedDocuments = rankingOptions.preRanked === true && eligibleDocuments.every((document) => document._ranking)
    ? eligibleDocuments
    : rankSearchCandidates(query, eligibleDocuments, rankingOptions).filter((document) => !document._ranking.typedListingContext);
  if (intent.kind === "smi-definition") {
    const direct = rankedDocuments.find((document) => selectSmiDefinitionEvidence(document).satisfies);
    const passages = direct ? selectSmiDefinitionEvidence(direct).passages : [];
    return {
      kind: intent.kind, strong: Boolean(direct), evidenceGroups: [],
      requiredRoles: ["method"], requiredOnly: true,
      roleWitnesses: direct ? { method: { documentId: direct.id, ...sourceEvidenceBinding(direct), passages } } : {},
      directDocumentId: direct?.id || null, supportingDocumentIds: direct ? [direct.id] : [],
      passages, passagesByDocument: direct ? { [direct.id]: passages } : {},
      missingEvidenceRequirements: direct ? [] : ["method"],
    };
  }
  if (intent.kind === "forest-data-sources") {
    const candidates = rankedDocuments.map((document) => ({
      document, evidence: forestComparisonRolesEvidence(document),
    }));
    const definitions = {};
    const usedResources = new Set();
    const usedWitnesses = new Set();
    for (const role of ["comparison", "method", "registry"]) {
      const candidate = candidates.find(({ document, evidence }) => evidence.roleEvidence[role].satisfies
        && !usedResources.has(sourceResourceKey(document.url))
        && !usedWitnesses.has(sourceWitnessKey(document)));
      if (!candidate) continue;
      definitions[role] = { document: candidate.document, passages: candidate.evidence.roleEvidence[role].passages };
      usedResources.add(sourceResourceKey(candidate.document.url));
      usedWitnesses.add(sourceWitnessKey(candidate.document));
    }
    const comparison = definitions.comparison?.document;
    const requiredRoles = ["comparison", "method", "registry"];
    const roleWitnesses = Object.fromEntries(requiredRoles.filter((role) => definitions[role]).map((role) => {
      const { document, passages } = definitions[role];
      return [role, { documentId: document.id, ...sourceEvidenceBinding(document), passages }];
    }));
    const missingEvidenceRequirements = requiredRoles.filter((role) => !roleWitnesses[role]);
    const supportingDocumentIds = [...new Set(Object.values(roleWitnesses).map((witness) => witness.documentId))];
    return {
      kind: intent.kind, strong: missingEvidenceRequirements.length === 0, requiresStrictScopeEvidence: true,
      requiredRoles, roleWitnesses, missingEvidenceRequirements,
      directDocumentId: comparison?.id || null, supportingDocumentIds,
      passages: definitions.comparison?.passages || [],
      passagesByDocument: Object.fromEntries(supportingDocumentIds.map((id) => [id,
        uniquePassages(Object.values(roleWitnesses).filter((witness) => witness.documentId === id).flatMap((witness) => witness.passages), 10)])),
      evidenceRoles: Object.fromEntries(requiredRoles.map((role) => [role, roleWitnesses[role]?.documentId || null])),
    };
  }
  if (intent.kind === "forest-overview") {
    const candidates = rankedDocuments.filter((document) => hasIndependentEvidenceCapability(document)
      && sourceWitnessKey(document) !== null)
      .map((document) => ({ document, evidence: overviewEvidenceForDocument(document, edition) }));
    const roleWitnesses = {};
    for (const role of FOREST_OVERVIEW_ROLES) {
      const candidate = candidates.find((candidate) => candidate.evidence.roleEvidence[role].satisfies
        && (role !== "measurement" || edition !== null));
      if (!candidate) continue;
      roleWitnesses[role] = { documentId: candidate.document.id,
        ...sourceEvidenceBinding(candidate.document),
        passages: candidate.evidence.roleEvidence[role].passages };
    }
    const missingEvidenceRequirements = FOREST_OVERVIEW_ROLES.filter((role) => !roleWitnesses[role]);
    const supportingDocumentIds = [...new Set(Object.values(roleWitnesses).map((witness) => witness.documentId))];
    const passagesByDocument = Object.fromEntries(supportingDocumentIds.map((id) => [
      id, uniquePassages(Object.values(roleWitnesses).filter((witness) => witness.documentId === id)
        .flatMap((witness) => witness.passages), 10),
    ]));
    return { kind: intent.kind, strong: missingEvidenceRequirements.length === 0,
      requiredRoles: [...FOREST_OVERVIEW_ROLES], roleWitnesses, numericSourceRole: "measurement", edition,
      directDocumentId: roleWitnesses.measurement?.documentId || null,
      passages: roleWitnesses.measurement?.passages || [], supportingDocumentIds, passagesByDocument,
      evidenceGroups: [], evidenceRoles: null, missingEvidenceRequirements,
      reason: missingEvidenceRequirements.length ? "forest-overview-roles-required" : undefined };
  }
  if (intent.kind === "forest-area-method") {
    const requiredIds = new Set(intent.serviceDocumentIds || []);
    const candidates = rankedDocuments
      .filter((document) => requiredIds.has(document?.id))
      .map((document, index) => ({
        document,
        index,
        publishedAt: Number(document?._ranking?.publishedAt) || resultPublishedAt(document) || 0,
        area: forestAreaOnlyEvidence(document, queryYear || (edition ? String(edition.dataYear) : "")),
        method: smiNationalEvidence(document),
      }));
    const area = candidates
      .filter((candidate) => candidate.area.satisfies
        && measurementPassagesContainRequestedYear(candidate.area.passages, queryYear))
      .sort((left, right) => compareForestryFacts(left.document, right.document, rankingOptions.sort))[0] || null;
    const method = candidates
      .filter((candidate) => candidate.document.id !== area?.document?.id
        && candidate.method.satisfies)
      .sort((left, right) => compareForestryFacts(left.document, right.document, rankingOptions.sort))[0] || null;
    const strong = Boolean(area && method);
    const supportingDocumentIds = strong
      ? [area.document.id, method.document.id]
      : [];
    const missingEvidenceRequirements = [
      !area ? "national-area-year-unit-value" : null,
      !method ? "national-smi-measurement-method" : null,
    ].filter(Boolean);
    return {
      kind: intent.kind,
      strong,
      edition,
      requiredRoles: ["measurement", "method"],
      requiredOnly: true,
      roleWitnesses: {
        ...(area ? { measurement: { documentId: area.document.id, ...sourceEvidenceBinding(area.document), passages: area.area.passages } } : {}),
        ...(method ? { method: { documentId: method.document.id, ...sourceEvidenceBinding(method.document), passages: method.method.passages } } : {}),
      },
      numericSourceRole: "measurement",
      evidenceGroups: [],
      directDocumentId: strong ? area.document.id : null,
      passages: strong ? area.area.passages : [],
      supportingDocumentIds,
      passagesByDocument: strong ? {
        [area.document.id]: area.area.passages,
        [method.document.id]: method.method.passages,
      } : {},
      navigationDocumentIds: (documents || [])
        .filter((document) => document?.id === "forest-overview")
        .map((document) => document.id),
      evidenceRoles: strong ? {
        area: area.document.id,
        method: method.document.id,
      } : null,
      reason: strong ? undefined : "national-area-method-evidence-required",
      missingEvidenceRequirements,
    };
  }
  if (!["forest-area", "forest-covered-area", "forest-depletion", "forest-data-sources"].includes(intent.kind)) {
    const candidates = rankedDocuments
      .map((document, index) => ({ document, index, ...genericForestryEvidence(intent, document) }))
      .filter((candidate) => candidate.score > 0
        && (!candidate.document.dataYear || beetleYears.every((year) => year === String(candidate.document.dataYear)))
        && beetleYears.every((year) => candidate.passages.some((passage) => beetlePassageMatchesYear(passage, year))))
      .sort((left, right) => compareForestryFacts(left.document, right.document, rankingOptions.sort));
    const requiredGroupCount = intent.evidenceGroups?.length || 0;
    const uncovered = new Set(Array.from({ length: requiredGroupCount }, (_value, index) => index));
    const supporting = [];
    while (uncovered.size) {
      const next = candidates
        .filter((candidate) => !supporting.includes(candidate))
        .map((candidate) => ({
          candidate,
          adds: candidate.matchedGroupIndexes.filter((index) => uncovered.has(index)).length,
        }))
        .sort((left, right) => right.adds - left.adds
          || right.candidate.score - left.candidate.score
          || left.candidate.index - right.candidate.index)[0];
      if (!next?.adds) break;
      supporting.push(next.candidate);
      for (const index of next.candidate.matchedGroupIndexes) uncovered.delete(index);
    }
    const minimumSupportingDocuments = Math.max(1, Number(intent.minimumSupportingDocuments) || 1);
    for (const candidate of candidates) {
      if (supporting.length >= minimumSupportingDocuments) break;
      if (!supporting.includes(candidate)) supporting.push(candidate);
    }
    // "Kust näen oma maatüki puistuandmeid?" asks where the stand inventory
    // lives, so the register that holds it answers the question. The notice
    // procedure names the register and its parcel data in one sentence and the
    // register manual repeats the same vocabulary, so group coverage alone can
    // let a procedure page become the direct witness. For this intent the
    // reviewed register source leads instead: forestRegisterEvidence already
    // proves the document is the register itself (identity, contents and parcel
    // scope), not a page that only names it.
    const registerWitness = intent.kind === "property-forest-data"
      ? candidates.find((candidate) => candidate.matchedGroupIndexes.length
        && hasForestRegisterRole(candidate.document))
      : null;
    if (registerWitness) {
      const position = supporting.indexOf(registerWitness);
      if (position === -1) supporting.unshift(registerWitness);
      else if (position > 0) supporting.unshift(...supporting.splice(position, 1));
    }
    const direct = supporting[0] || candidates[0] || null;
    const registryAccess = isForestRegisterAccessIntent(intent.kind);
    const accessPassages = registryAccess && direct
      ? forestRegisterAccessPassages(direct.document, intent.kind)
      : null;
    const strong = !intent.requiresQueryBoundObservation
      && requiredGroupCount > 0
      && uncovered.size === 0
      && supporting.length >= minimumSupportingDocuments
      && (!registryAccess || Boolean(accessPassages));
    // Reserve only the register and map sections, never the nearby EELIS
    // example that may share their flattened corpus window.
    const registryAccessWitness = strong && registryAccess ? {
      requiredRoles: ["forest-register-access"],
      roleWitnesses: {
        "forest-register-access": {
          documentId: direct.document.id,
          ...sourceEvidenceBinding(direct.document),
          passages: accessPassages,
        },
      },
      requiredOnly: true,
    } : {};
    return {
      kind: intent.kind,
      strong,
      ...registryAccessWitness,
      ...(intent.kind === "protected-forest-share" && strong && supporting.length === 1 ? {
        requiredRoles: ["protection-measure-and-scope"],
        roleWitnesses: {
          "protection-measure-and-scope": {
            documentId: direct.document.id,
            ...sourceEvidenceBinding(direct.document),
            passages: direct.passages,
          },
        },
      } : {}),
      evidenceGroups: intent.evidenceGroups.map((group) => [...group]),
      requiresStrictScopeEvidence: ["protected-forest-share", "pine-versus-spruce"].includes(intent.kind) || beetleYears.length > 0,
      directDocumentId: direct?.document?.id || null,
      passages: registryAccess ? accessPassages || [] : direct?.passages || [],
      supportingDocumentIds: supporting.map((candidate) => candidate.document.id),
      passagesByDocument: Object.fromEntries(supporting.map((candidate) => [
        candidate.document.id,
        registryAccess ? accessPassages || [] : candidate.passages,
      ])),
      evidenceRoles: null,
      missingEvidenceGroups: [...uncovered],
      missingEvidenceRequirements: intent.requiresQueryBoundObservation
        ? ["query-bound-locality-year-unit"]
        : registryAccess && !accessPassages ? ["forest-register-access"]
        : partialSpeciesStockComparison ? ["species-stock-values"] : [],
    };
  }
  const candidates = rankedDocuments
    .map((document, index) => {
      const evidence = intentEvidenceForDocument(intent, document, edition, queryYear);
      return {
        document,
        index,
        publishedAt: Number(document?._ranking?.publishedAt) || resultPublishedAt(document) || 0,
        ...evidence,
        requestedYearClaimMatch: numericForestAreaIntent
          ? measurementPassagesContainRequestedYear(evidence.passages, queryYear)
            && document._ranking.factTuple[0] === 1
          : true,
      };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => compareForestryFacts(left.document, right.document, rankingOptions.sort));
  const depletionStatusId = intent.kind === "forest-depletion"
    ? candidates.find((candidate) => candidate.roles?.includes("status"))?.document?.id || null
    : null;
  const depletionAreaId = intent.kind === "forest-depletion"
    ? candidates.find((candidate) => candidate.roles?.includes("area"))?.document?.id || null
    : null;
  const depletionContextId = intent.kind === "forest-depletion"
    ? candidates.find((candidate) => candidate.roles?.includes("context")
      && ![depletionStatusId, depletionAreaId].includes(candidate.document.id))?.document?.id || null
    : null;
  const evidenceRoles = intent.kind === "forest-depletion" ? {
    status: depletionStatusId,
    area: depletionAreaId,
    context: depletionContextId,
  } : null;
  const direct = intent.kind === "forest-depletion"
    ? candidates.find((candidate) => candidate.document.id === evidenceRoles.status)
    : candidates.find((candidate) => candidate.satisfies
      && (!numericForestAreaIntent || candidate.requestedYearClaimMatch));
  const strong = intent.kind === "forest-depletion"
    ? Boolean(direct
      && evidenceRoles.area
      && evidenceRoles.context
      && new Set(Object.values(evidenceRoles).filter(Boolean)).size >= 2)
    : Boolean(direct);
  const supportingDocumentIds = intent.kind === "forest-depletion"
    ? [...new Set(Object.values(evidenceRoles).filter(Boolean))]
    : candidates
      .filter((candidate) => candidate.satisfies
        && (!numericForestAreaIntent || candidate.requestedYearClaimMatch))
      .slice(0, 3)
      .map((candidate) => candidate.document.id);
  return {
    kind: intent.kind,
    strong,
    edition: numericForestAreaIntent ? edition : null,
    directDocumentId: direct?.document?.id || null,
    passages: direct?.passages || [],
    supportingDocumentIds,
    passagesByDocument: Object.fromEntries(supportingDocumentIds.map((documentId) => [
      documentId,
      candidates.find((candidate) => candidate.document.id === documentId)?.passages || [],
    ])),
    evidenceRoles,
    reason: numericForestAreaIntent && queryYear && !direct
      ? "requested-year-evidence-required"
      : undefined,
    missingEvidenceRequirements: numericForestAreaIntent && queryYear && !direct
      ? ["query-bound-year-unit-value"]
      : [],
  };
}

function rootCoverage(field, terms) {
  if (!terms.length) return 0;
  let matches = 0;
  for (const term of terms) {
    if (term.matches(field)) matches += 1;
  }
  return matches / terms.length;
}

function hasSpecificProseSupport(text, terms) {
  let matched = 0;
  for (const term of terms) {
    if (term.core && term.specific && term.matches(text) && ++matched >= 2) return true;
  }
  return false;
}

function normalizedDocumentFields(document) {
  const fields = normalizedScoreFields(document, document.tags || document.topics || []);
  // Lexical scoring prefers tags when present, including an empty tags array.
  // Coverage has always considered both sources and can span their boundary.
  const topics = document.tags && document.topics?.length ? normalize(document.topics.join(" ")) : "";
  fields.coverageTags = fields.tags && topics ? `${fields.tags} ${topics}` : fields.tags || topics;
  return fields;
}

function appendNormalizedPassages(passages, value) {
  if (!value) return;
  for (const raw of splitTextPassages(value)) {
    const text = normalize(raw);
    if (text) passages.push(text);
  }
}
// A year in a title is not a measurement. A listing witness needs the
// requested subject, year and a measured value in the same permitted passage.
const DATED_MEASUREMENT = /\b\d+(?: \d+)? +(?:(?:tuhat|miljon\w*|miljard\w*|mln) +)?(?:ha\b|hektar\w*|tonn\w*|tihumeet\w*|kuupmeet\w*|m3\b|kilogram\w*|kg\b|protsen\w*|euro\w*)\b/u;
const DATED_MEASUREMENT_NAVIGATION = /\b(?:kust|kus|leia\w*|leidma|leidub|vaata\w*|ava\w*|otsi\w*|link\w*|veebileht\w*)\b/u;

function datedMeasurementPassage(text, request) {
  return request.yearPattern.test(text)
    && request.subjects.some((subject) => text.includes(subject))
    && DATED_MEASUREMENT.test(text);
}

function hasPermittedDatedMeasurement(document, request, passages, now) {
  if (!request || !passages.some((passage) => datedMeasurementPassage(passage, request))) return false;
  const copy = projectSourceCopy(document, { purpose: "evidence", strict: true, now });
  if (!copy.permitted) return false;
  return [copy.fields.summary, copy.fields.content, copy.fields.answer]
    .some((value) => value && splitTextPassages(value)
      .some((passage) => datedMeasurementPassage(normalize(passage), request)
        && measurementPeriodMatches(passage, request.year)));
}


function bestPassageCoverage(passages, terms) {
  if (!terms.length) return 0;
  let best = 0;
  for (const passage of passages) {
    best = Math.max(best, rootCoverage(passage, terms));
    if (best === 1) break;
  }
  return best;
}

function ageIntentScore(document, roots, now, passages, visiblePassageCount) {
  if (!roots.includes("mets") || !roots.some((root) => ["noor", "vanus"].includes(root))) return 0;
  const trendAsked = roots.includes("muutus") || roots.includes("kasv");
  const agePassages = [];
  const visibleAgePassages = [];
  for (let index = 0; index < passages.length; index += 1) {
    const passage = passages[index];
    if (!/mets/iu.test(passage) || !/(?:noor|vanus|vanuse|vanem)/iu.test(passage)) continue;
    agePassages.push(passage);
    if (index < visiblePassageCount) visibleAgePassages.push(passage);
  }
  if (!agePassages.length) return -10;
  if (!trendAsked) return visibleAgePassages.length ? 10 : 4;
  const qualifiesAsTrendEvidence = (passage) => {
    const trend = /\b(?:muut\w*|trend\w*|suuren\w*|vahen\w*|kahan\w*|lang(?:us|en|ema)\w*)\b/iu.test(passage);
    const statistical = /\b(?:osakaal\w*|pindala\w*|jaotus\w*|andm\w*|smi\w*|statist\w*|aasta(?:tel|kumn)\w*|struktuur\w*)\b/iu.test(passage);
    const directObservedChange = /\bnoor\w*\b/iu.test(passage)
      && /\b(?:suuren\w*|vahen\w*|kahan\w*|langen\w*)\b/iu.test(passage);
    return trend && (statistical || directObservedChange);
  };
  const visibleTrendEvidence = visibleAgePassages.find(qualifiesAsTrendEvidence);
  const trendEvidence = visibleTrendEvidence || agePassages.find(qualifiesAsTrendEvidence);
  if (!trendEvidence) return -14;
  const publishedAt = resultPublishedAt(document);
  const directYoungTrend = agePassages.some((passage) => /\bnoor\w*\b/iu.test(passage)
    && /\b(?:suuren\w*|vahen\w*|kahan\w*|langen\w*)\b/iu.test(passage));
  const ageYears = publishedAt !== null && publishedAt <= now
    ? (now - publishedAt) / (365.25 * 24 * 60 * 60 * 1000)
    : null;
  const recencyCeiling = directYoungTrend ? 14 : 10;
  const recency = ageYears === null ? 0 : Math.max(0, 1 - ageYears / 3) * recencyCeiling;
  return (directYoungTrend ? 24 : visibleTrendEvidence ? 16 : 8) + recency;
}

function liveServiceIntentScore(roots, document, analysis) {
  if (["veetase", "water level"].includes(analysis.normalized)
    && document.id === "current-hydrology-observations") return 60;
  if (analysis.candidateRouteClasses.includes("official_live_weather")
    && ["weather-forecast", "weather-warnings", "current-weather-observations"].includes(document.id)) {
    return 60;
  }
  if (analysis.candidateRouteClasses.includes("official_live_weather") && document.id === "kaia-service") {
    return 18;
  }
  if (analysis.candidateRouteClasses.includes("official_live_air") && document.id === "air-quality-live") {
    return 60;
  }
  if (analysis.candidateRouteClasses.includes("official_live_water")) {
    if (roots.includes("suplusvesi")) return document.id === "bathing-water-quality" ? 60 : 0;
    if (roots.includes("jaaolud")) {
      const combinedMarineObservation = roots.some((root) => ["temperatuur", "seire", "mootmine"].includes(root));
      if (combinedMarineObservation && document.id === "marine-observations") return 60;
      if (document.id === "marine-ice-map") return combinedMarineObservation ? 50 : 60;
      return 0;
    }
    if (roots.includes("meri") || roots.includes("laanemeri")) {
      return document.id === "marine-observations" ? 60 : 0;
    }
    if (roots.some((root) => ["vesi", "jogi", "jarv", "emajogi", "mootmine"].includes(root))) {
      return document.id === "current-hydrology-observations" ? 60 : 0;
    }
  }
  return 0;
}

function isElectricVehicleImpactIntent(roots) {
  return roots.includes("elektriauto")
    && roots.some((root) => ["keskkonnamoju", "jalajalg", "aku", "elutsukkel"].includes(root));
}

function isMiningWaterImpactIntent(roots) {
  return roots.includes("kaevandus")
    && roots.some((root) => ["keskkonnamoju", "mojutab"].includes(root))
    && roots.some((root) => ["vesi", "pohjavesi", "puurkaev", "joogivesi", "polevkivi"].includes(root));
}

// Keskkonnaagentuur published one article that pairs each circulating
// forestry allegation with its own correction. It is the only evidence shape
// that can answer "which claims about the forest are false": the pairs must be
// quoted from that page, never paraphrased, so the page itself has to enter the
// answer candidate set even when a broad question's wording ranks it below the
// generic statistics pages.
const REVIEWED_FOREST_FACT_CHECK_URLS = Object.freeze([
  "https://keskkonnaagentuur.ee/uudised/keskkonnaagentuur-lukkab-umber-metsastatistika-kohta-kaivad-valevaited",
  "https://keskkonnaportaal.ee/et/uudised/keskkonnaagentuur-lukkab-umber-metsastatistika-kohta-kaivad-valevaited",
]);

function isReviewedForestFactCheckSource(document) {
  return REVIEWED_FOREST_FACT_CHECK_URLS.some((url) => sameSourceResource(document?.url, url));
}

function isForestOverviewDocument(document) {
  return document?.id === "forest-overview"
    || sameSourceResource(document?.url, FOREST_OVERVIEW_URL);
}

function serviceQueryContext(query, roots, normalizedQuery) {
  const requestsHistoricalYear = /\b(?:19|20)\d{2}\b/u.test(normalizedQuery);
  return {
    reviewedProtectedAreaConsent: isReviewedGenericProtectedAreaConsentQuery(query)
      || isReviewedPublicOrganizationProtectedBuildingContactQuery(query),
    latestPublishedHydrology: isLatestPublishedHydrologyQuery(query),
    eelisEmajogiPublicWatercourse: isEelisEmajogiPublicWatercourseQuery(query),
    eelisNaturaSite: isEelisNaturaSiteQuery(query),
    statisticsWaterAbstraction: isStatisticsWaterAbstractionQuery(query),
    statisticsWastewaterBht7: isStatisticsWastewaterBht7Query(query),
    statisticsHazardousWaste: isStatisticsHazardousWasteQuery(query),
    statisticsTotalWasteRecovery: isStatisticsTotalWasteRecoveryQuery(query),
    climateDailyMean: isClimateDailyMeanQuery(query),
    requestsHistoricalYear,
    requestsHistoricalObservations: requestsHistoricalYear
      || /\b(?:ajalool\w*|varasem\w*|arhiiv\w*|vanad?|endisaeg\w*|eelmisel|mullu|moodunud)\b/u.test(normalizedQuery),
    requestsForestSpatialData: roots.includes("mets") && roots.includes("kaart") && roots.includes("ruumikiht"),
    namedForestRegisterOverview: roots.includes("metsaregister")
      && !roots.some((root) => [
        "smi", "kataster", "kinnistu", "metsateatis", "raie", "juurdekasv", "vordlus",
        "wms", "wfs", "geojson", "ruumikiht",
      ].includes(root)),
  };
}

function serviceIntentPriority(document, {
  roots, analysis, normalizedQuery, forestryIntent, balanceIntent, cadastreQuery, serviceContext,
}, liveScore) {
  const {
    reviewedProtectedAreaConsent, latestPublishedHydrology, eelisEmajogiPublicWatercourse, eelisNaturaSite,
    statisticsWaterAbstraction, statisticsWastewaterBht7, statisticsHazardousWaste, statisticsTotalWasteRecovery,
    climateDailyMean, requestsHistoricalYear, requestsHistoricalObservations, requestsForestSpatialData,
    namedForestRegisterOverview,
  } = serviceContext;
  if (reviewedProtectedAreaConsent) {
    if (document.id === "protected-area-construction") return 7;
    if (document.id === "protected-nature-guidance") return 3;
  }
  if (forestryIntent?.kind === "forest-fact-check") {
    if (isReviewedForestFactCheckSource(document)) return 7;
  }
  if (balanceIntent) {
    // The SMI 2025 workbook extract answers the same question from the primary
    // publisher, so it leads; Eurostat removals stay as the documented
    // fallback and the methodological qualifier.
    if (document.id === "forest-balance-smi2025") return 7;
    if (document.id === "forest-balance-eurostat") return 6;
    if (document.id === "forest-balance-eurostat-handbook") return 5.5;
    if (document.id === "forest-balance-kaur-methodology") return 5;
    if (document.id === "forest-balance-kaur-five-year") return 4;
  }
  if (latestPublishedHydrology) {
    if (document.id === "latest-published-hydrology") return 7;
    // The generic current-observation view is useful for genuinely live water
    // questions, but it must not displace the exact, timestamp-bound dataset.
    if (document.id === "current-hydrology-observations") return 0;
  }
  if (eelisEmajogiPublicWatercourse) {
    if (document.id === "eelis-emajogi-public-watercourse") return 7;
    if (document.id === "official-geoserver") return 5;
  }
  if (eelisNaturaSite) {
    if (document.id === "eelis-natura-site") return 7;
    if (["environment-register", "official-geoserver"].includes(document.id)) return 5;
  }
  if (statisticsWaterAbstraction) {
    if (document.id === "statistics-water-abstraction-2024") return 7;
    if (document.id === "statistics-pxweb") return 5;
    if (["current-hydrology-observations", "historical-hydrology-data"].includes(document.id)) return 0;
  }
  if (statisticsWastewaterBht7) {
    if (document.id === "statistics-wastewater-bht7-2024") return 7;
    if (document.id === "statistics-pxweb") return 5;
    if (["current-hydrology-observations", "historical-hydrology-data"].includes(document.id)) return 0;
  }
  if (statisticsHazardousWaste) {
    if (document.id === "statistics-hazardous-waste-2024") return 7;
    if (document.id === "statistics-pxweb") return 5;
    if (["waste-reporting-data", "municipal-waste-recycling-page"].includes(document.id)) return 0;
  }
  if (statisticsTotalWasteRecovery) {
    if (document.id === "statistics-total-waste-recovery") return 7;
    if (document.id === "statistics-pxweb") return 5;
    if (["municipal-waste-recycling", "municipal-waste-recycling-page", "waste-reporting-data"].includes(document.id)) return 0;
  }
  if (roots.includes("pusielupaik") && roots.includes("kaart")) {
    if (document.id === "environment-register") return 7;
    if (document.id === "official-geoserver") return 5;
    if (["waste-facilities-map", "tallinn-noise-map", "tartu-noise-map"].includes(document.id)) return 0;
  }
  if (roots.includes("kinnistu") && roots.includes("piirang")) {
    if (document.id === "environment-register") return 7;
    if (document.id === "official-geoserver") return 5;
    if (document.id === "protected-nature-guidance") return 4;
  }
  if (/\bmaa[ -]?ameti\s+kaart\b/u.test(normalizedQuery)) {
    if (document.id === "environment-register") return 7;
    if (document.id === "official-geoserver") return 5;
    if (["waste-facilities-map", "tallinn-noise-map", "tartu-noise-map"].includes(document.id)) return 0;
  }
  if (roots.includes("metsateatis")) {
    if (document.id === "forest-notice-guidance") return 7;
    if (["forest-register-workflow", "metsaregister"].includes(document.id)) return 5;
  }
  if (namedForestRegisterOverview) {
    if (document.id === "metsaregister") return 7;
    if (document.id === "forest-register-workflow") return 6;
    if (document.id === "official-geoserver") return 5;
    if (["forest-overview", "forest-catalogue", "smi-metsaregister"].includes(document.id)) return 0;
  }
  if (roots.includes("eutrofeerumine") && roots.includes("jarv")) {
    if (document.id === "bathing-water-quality") return 6;
    if (document.id === "water-monitoring") return 5;
    if (document.id === "marine-strategy-status") return 0;
  }
  if (climateDailyMean) {
    if (document.id === "climate-station-daily-mean") return 7;
    if (["historical-weather-data", "official-data-services"].includes(document.id)) return 5;
    if (["current-weather-observations", "weather-forecast"].includes(document.id)) return 0;
  }
  if (document.id === "weather-forecast"
    && /\bkas\b/u.test(normalizedQuery)
    && /\b(?:homme|homn\w*|ulehomme)\b/u.test(normalizedQuery)
    && /\b(?:torm\w*|saj\w*|aike\w*|lumi\w*|vihm\w*|tuul\w*)\b/u.test(normalizedQuery)) return 4;
  if (document.id === "forest-inventory-publication"
    && roots.includes("mets")
    && roots.includes("statistika")
    && /\b(?:valim\w*|proovitukk\w*|metood\w*|kuidas[\s\S]{0,40}toot\w*)\b/u.test(normalizedQuery)) return 4;
  if (cadastreQuery && CADASTRE_SERVICE_IDS.has(document.id)) return 4;
  if (liveScore >= 60) return 3;
  if (liveScore > 0) return 2;
  if (analysis.primaryRouteClass === "official_live_water"
    && sourceSupportsRouteClass(document, "official_live_water")) return 0;
  if (analysis.primaryRouteClass === "official_live_water"
    && document.id === "historical-hydrology-data"
    && roots.some((root) => ["vesi", "jogi", "jarv", "emajogi", "mootmine"].includes(root))) return 1;
  if (roots.includes("suplusvesi") && document.id === "bathing-water-quality") return 5;
  if (roots.includes("joogivesi") && document.id === "drinking-water-guidance") return 5;
  if (roots.includes("uvkiirgus") && document.id === "solar-uv-guidance") return 6;
  if (roots.includes("mura")
    && roots.includes("tervisemoju")
    && document.id === "environmental-noise-health") return 5;
  if (roots.includes("mura") && roots.includes("tartu") && document.id === "tartu-noise-map") return 5;
  if (roots.includes("reovesi")
    && roots.includes("kohtkaitlus")
    && document.id === "wastewater-local-treatment") return 5;
  if (roots.includes("meri") && roots.includes("mereprugi")) {
    if (roots.includes("uuring") && document.id === "marine-microplastic-research") return 6;
    if (document.id === "baltic-sea-litter") return roots.includes("uuring") ? 0 : 5;
  }
  if (roots.includes("asbest") && document.id === "hazardous-waste-asbestos") return 5;
  if (roots.includes("pais") && roots.includes("kala") && document.id === "river-dams-fish") return 5;
  if (roots.includes("rohevorgustik") && document.id === "green-network-planning-guide") return 5;
  if (roots.includes("voorliik") && document.id === "invasive-species-guidance") return 5;
  if (roots.includes("tolmeldaja") && document.id === "pollinator-monitoring-methodology") return 5;
  if (roots.includes("kutus")
    && roots.includes("seisund")
    && document.id === "fuel-quality-monitoring") return 5;
  if (roots.includes("kliima")
    && roots.includes("kohanemine")
    && roots.includes("arengukava")
    && document.id === "climate-adaptation") return 5;
  if (roots.includes("margala")
    && roots.includes("pindala")
    && /\b2013\b/u.test(normalizedQuery)
    && document.id === "bogs-overview") return 5;
  if (isElectricVehicleImpactIntent(roots) && document.id === "electric-vehicle-lifecycle") return 50;
  if (roots.includes("jalajalg")
    && !roots.includes("elektriauto")
    && document.id === "organizational-footprint") return 5;
  if (isMiningWaterImpactIntent(roots) && document.id === "mining-impact-guidance") return 50;
  if (roots.includes("margala")
    && roots.includes("taastamine")
    && document.id === "wetland-restoration") return 5;
  if (roots.includes("pestitsiid")
    && roots.some((root) => ["vesi", "pohjavesi"].includes(root))
    && document.id === "groundwater-pesticide-monitoring") return 5;
  if (roots.includes("paikesepaneel")
    && roots.includes("jaat")
    && document.id === "solar-panel-end-of-life") return 5;
  if (roots.includes("uleujutusrisk") && document.id === "flood-risk-management") return 5;
  if (analysis.wildlifeReportIntent && document.id === "wildlife-status-2025") return 5;
  if (requestsForestSpatialData && document.id === "forest-spatial-data") return 6;
  if (roots.includes("loodusvaatlus") && document.id === "nature-observations") return 6;
  if ((roots.includes("meri") || roots.includes("laanemeri"))
    && roots.includes("eutrofeerumine")
    && document.id === "marine-strategy-status") return 6;
  const requestsForestCatalogue = roots.includes("mets")
    && roots.includes("kaart")
    && roots.some((root) => root.startsWith("andmestik") || root.startsWith("valjaand"));
  if (requestsForestCatalogue && document.id === "forest-catalogue") return 4;
  if (roots.includes("jaatmekaitluskoht") && document.id === "waste-facilities-map") return 3;
  if (document.id === "waste-sorting-guidance"
    && roots.some((root) => ["jaat", "klaas", "suurjaatmed", "kulmkapp", "rehv"].includes(root))
    // A named hazardous subject has its own reviewed card; the generic
    // household-sorting procedure must not bury it ("asbestijäätmed kuhu viia").
    && !roots.some((root) => ["asbest", "ohtlikud"].includes(root))
    && !roots.includes("polet")
    && !/\b(?:rakvere|tallinn|tartu|parnu|narva|kohtla|viljandi|voru|kuressaare|haapsalu|johvi|paide|valga|polva|jogeva|sillamae|kivioli|keila|maardu|elva|rapla|kardla|lahedal|jaamas|vastuvot)\w*/u.test(normalizedQuery)
    && /\b(?:kuhu|mida\s+teha|sorteer|visata|viia|panna|k\w*idelda)\b/u.test(normalizedQuery)) return 50;
  if (roots.includes("kaart")
    && roots.some((root) => ["natura", "kaitseala"].includes(root))
    && document.id === "environment-register") return 4;
  if (roots.includes("mets") && roots.includes("mootmine") && isForestOverviewDocument(document)) return 4;
  if (roots.includes("vesi") && roots.includes("seisund") && roots.includes("seire")
    && document.id === "water-monitoring") return 4;
  if (roots.includes("kiirgus") && roots.includes("automaatjaam")
    && document.id === "radiation-monitoring") return 4;
  if (roots.includes("pm25") && roots.includes("ohukvaliteet")
    && document.id === "air-quality-live") return 4;
  if (roots.includes("kaitseala") && roots.includes("ehitamine")
    && document.id === "protected-area-construction") return 4;
  if (roots.includes("liik") && roots.some((root) => ["pusielupaik", "tegevuspiirang", "kaitstav"].includes(root))
    && document.id === "protected-nature-guidance") return 4;
  if (roots.includes("kmh") && roots.includes("ksh") && document.id === "environmental-assessment") return 4;
  if (roots.includes("kaevandus") && roots.includes("korrastamine")
    && document.id === "mined-land-restoration") return 4;
  if (roots.includes("pxweb") && document.id === "statistics-pxweb") return 4;
  if (roots.some((root) => ["wfs", "wms", "geojson", "ruumikiht"].includes(root))
    && document.id === "official-geoserver") return 4;
  if (roots.includes("avaandmed") && roots.includes("kasutusjuhend")
    && document.id === "open-data-downloader") return 4;
  if (roots.includes("avaandmed") && document.id === "open-data") return 3;
  if (roots.includes("avaandmed") && roots.includes("allalaadimine")
    && document.id === "open-data-downloader") return 2;
  if (roots.includes("jaat")
    && roots.includes("avaandmed")
    && /\baastaaru(?:and|ann)\w*/u.test(normalizedQuery)
    && document.id === "waste-reporting-data") return 4;
  // Sorting-intent queries name the household-waste theme catalogue, not a
  // data table: the waste guide is the only reviewed catalogue card whose
  // tags name the sorting procedure ('jäätmete liigiti kogumine'). The
  // priority is deliberately modest (below the 4-point reviewed overrides)
  // so it only breaks ties among same-bucket waste candidates.
  if (roots.includes("sorteerimine") && document.id === "waste") return 2;
  // "keskkonnaandmete API" normalizes to the compound root
  // "keskkonnaandmed", so the data-API intent must accept both spellings;
  // matching only "andmed" silently dropped the reviewed service card.
  if (roots.includes("api") && roots.some((root) => ["andmed", "keskkonnaandmed"].includes(root))) {
    if (document.id === "official-data-services" && !roots.includes("pxweb")) return 3;
    if (["open-data", "open-data-downloader"].includes(document.id)) return 2;
  }
  if (roots.includes("keskkonnaluba") && roots.includes("taotlemine") && document.id === "environmental-permits") return 3;
  if (roots.includes("puurkaev")
    && roots.some((root) => ["register", "andmed", "pohjavesi"].includes(root))
    && document.id === "well-register") return 4;
  if (roots.includes("rehv") && roots.includes("polet") && document.id === "waste-burning-guidance") return 3;
  const requestsClimateMap = roots.includes("kliima")
    && roots.some((root) => ["kaart", "stsenaarium"].includes(root));
  if (requestsClimateMap && document.id === "climate-atlas") return 4;
  if (roots.includes("kliima") && roots.includes("sademed") && document.id === "precipitation-change") {
    if (/\bkliimamuut|sademet\w*\s+muut|m\w*ju\s+sademet/u.test(normalizedQuery)) return 50;
    return requestsClimateMap ? 2 : 3;
  }
  if (roots.includes("kliima") && roots.includes("sademed") && document.id === "climate-atlas") return 2;
  if (roots.includes("kotkas")
    && roots.some((root) => ["keskkonnaluba", "menetluse", "menetlus", "staatus"].includes(root))
    && document.id === "environmental-permits") return 3;
  if (roots.includes("kese") && roots.includes("seire") && document.id === "kese-monitoring") return 50;
  if (roots.includes("maahoive") && document.id === "soil-land-take") return 5;
  if (roots.includes("jaakreostus") && document.id === "residual-pollution") return 5;
  if (roots.includes("muld") && document.id === "soil-monitoring-results") {
    return roots.some((root) => ["maahoive", "jaakreostus"].includes(root)) ? 0 : 3;
  }
  if (roots.includes("kiirgus") && document.id === "radiation-monitoring") return 3;
  if (roots.includes("ajalooline") && roots.includes("temperatuur") && document.id === "historical-weather-data") return 3;
  if (roots.some((root) => ["vesi", "emajogi", "jogi"].includes(root))
    && roots.some((root) => ["seire", "mootmine"].includes(root))
    && requestsHistoricalObservations
    && document.id === "historical-hydrology-data") return 3;
  if (roots.some((root) => ["vesi", "emajogi", "jogi", "jarv"].includes(root))
    && roots.some((root) => ["seire", "mootmine", "temperatuur"].includes(root))
    && document.id === "current-hydrology-observations") return requestsHistoricalObservations ? 2 : 3;
  if (roots.includes("keskkonnamoju") && roots.includes("tuulepark")
    && document.id === "wind-farm-assessment-guide") return 3;
  if (roots.includes("keskkonnamoju") && roots.includes("kaevandus")
    && document.id === "mining-impact-guidance") return 3;
  if (roots.includes("keskkonnamoju") && document.id === "environmental-assessment") return 2;
  if (roots.includes("kasvuhoonegaas")
    && document.id === "greenhouse-gas-inventory"
    && !requestsHistoricalYear) return 3;
  if (roots.includes("ringlussevott")
    && ["municipal-waste-recycling", "municipal-waste-recycling-page"].includes(document.id)) return 3;
  if (roots.includes("natura") && roots.includes("ehitamine") && document.id === "protected-area-construction") return 3;
  const requestsIdaViruOilShaleGroundwater = roots.includes("pohjavesi")
    && roots.includes("ida")
    && (roots.includes("viru") || roots.includes("virumaa"))
    && roots.includes("polevkivi");
  if (requestsIdaViruOilShaleGroundwater && document.id === "ida-viru-groundwater") return 4;
  if (roots.includes("pohjavesi") && roots.includes("seisund") && document.id === "groundwater-status") {
    return requestsIdaViruOilShaleGroundwater ? 2 : 3;
  }
  if ((roots.includes("meri") || roots.includes("laanemeri"))
    && roots.includes("seisund")
    && document.id === "marine-strategy-status") return 3;
  if ((roots.includes("meri") || roots.includes("laanemeri"))
    && roots.some((root) => ["seire", "mootmine", "temperatuur", "jaaolud"].includes(root))
    && document.id === "marine-observations") return 4;
  if ((roots.includes("meri") || roots.includes("laanemeri"))
    && roots.includes("jaaolud")
    && document.id === "marine-ice-map") {
    return roots.some((root) => ["seire", "mootmine", "temperatuur"].includes(root)) ? 3 : 4;
  }
  if (roots.length === 1) {
    const primaryByTopic = {
      mets: ["forest-overview", "forest-catalogue"],
      ilm: ["weather-forecast", "weather-overview"],
      vesi: ["water-monitoring", "water-catalogue"],
      ohk: ["air-quality-live", "air-catalogue"],
      ohukvaliteet: ["air-quality-live", "air-catalogue"],
      jaat: ["waste", "waste-reporting-data"],
      prugi: ["waste", "waste-facilities-map"],
      looduskaitse: ["protected-nature-guidance", "biodiversity"],
      elurikkus: ["biodiversity", "protected-nature-guidance"],
    };
    const preferred = primaryByTopic[roots[0]] || [];
    const index = preferred.indexOf(document.id);
    if (index >= 0) return index === 0 ? 3 : 2;
  }
  return 0;
}

const CRITERIA_FRAME_ROOTS = new Set(["loetakse", "arvatakse", "peetakse"]);

// A topical word such as "kliima" or "aastane" is not a request for a
// specific observation period. An explicit time or official decision is.
const TYPED_LISTING_TIME = /\b(?:millal|eile|uleeile|mullu|tanavu|viimati|uusim\w*|varske\w*|aastal|aastatel|aastate kaupa|ajavahemik\w*|aegrida\w*|kevadel|suvel|sugisel|talvel|(?:sel|sellel|jargmisel|viimasel|tuleval) (?:kuul|nadalal|ajal)|(?:ajalool|varasem|eelmis|moodun)\w*)\b/u;
const TYPED_LISTING_DECISION = /\b(?:[a-z]*seadus\w*|[a-z]*eeskir\w*|oigusakt\w*|paragrahv\w*|kohustus\w*|noue\w*|peab|pean|tohi\w*|luba\w*|kinnistu\w*|eraldis\w*|maatuk\w*)\b/u;
const TYPED_LISTING_AMOUNT = /\b(?:mitu|mitme|mitmes|kui (?:palju|suur\w*|korg\w*|madal\w*|lai\w*|pikk\w*|sugav\w*|vana\w*|kaua|pikalt)|(?:mis|millis\w*) uhiku\w*)\b/u;
const TYPED_LISTING_CLAUSE = /[.!?;:,]|\b(?:ja|ning|v[õo]i)\s+(?=(?:kas|kui|kuidas|mis|mida|milline|millised|miks|palju)\b)/iu;
const TYPED_LISTING_VALUE = /^(?:palun\s+)?(?:mis|milline|millised)\s+(?:on|oli|olid|oleks)\b/iu;
const TYPED_LISTING_RELATION = /\b(?:m[õo]ju|p[õo]hjus|roll|seos|t[äa]hendus)\b/iu;

function asksForTypedListingAmount(query, normalizedQuery) {
  if (TYPED_LISTING_AMOUNT.test(normalizedQuery)) return true;
  // A measure can be the subject of an explanation, not a value request.
  return query.split(TYPED_LISTING_CLAUSE).some((part) => {
    const clause = part.trim();
    return /^(?:palun\s+)?palju\b/iu.test(clause) || (TYPED_LISTING_VALUE.test(clause)
      && !TYPED_LISTING_RELATION.test(clause) && asksForPreciseQuantity(clause));
  });
}

function rankingQueryAnalysis(query) {
  const analysis = analyzePublicSearchQuery(query);
  const intent = analyzeQueryIntent(query);
  const comparedSubjects = comparisonSubjects(query);
  if (comparedSubjects.length) {
    return {
      ...analysis,
      roots: [...new Set([...analysis.roots, ...comparedSubjects])],
      comparedSubjects,
    };
  }
  if (intent.authoritySubjectTerms.length) {
    const roots = [...new Set(intent.terms.map(normalize).filter(Boolean))];
    const domainRoots = [...new Set(intent.authoritySubjectTerms.map(normalize).filter(Boolean))];
    return { ...analysis, roots, domainRoots };
  }
  if (!["clearcut", "forest"].includes(intent.topic)
    || !["definition", "criteria", "conditions"].includes(intent.intent)
    || !intent.terms.length) return analysis;

  const roots = new Set(analysis.roots || []);
  if (intent.intent === "criteria") {
    for (const root of CRITERIA_FRAME_ROOTS) roots.delete(root);
  }
  const canonicalTerms = new Set(intent.terms);
  const clearcutSubjectIsCanonical = intent.topic === "clearcut"
    && canonicalTerms.has("lageraie")
    && !canonicalTerms.has("raie");
  if (clearcutSubjectIsCanonical) roots.delete("raie");
  for (const term of canonicalTerms) roots.add(term);

  const domainRoots = (analysis.domainRoots || []).map((root) => (
    clearcutSubjectIsCanonical && root === "raie" ? "lageraie" : root
  ));
  return { ...analysis, roots: [...roots], domainRoots };
}

function prepareCandidateScoring(query, analysis, sort, documents, now) {
  const observedNow = Date.now();
  const normalizedQuery = normalize(query);
  const forestryIntent = forestEvidenceIntent(query);
  const balanceIntent = isForestHarvestBalanceQuery(query);
  const roots = Array.isArray(analysis?.roots) && analysis.roots.length
    ? analysis.roots
    : queryTerms(query);
  const matchers = new Map();
  function rootMatcher(root) {
    let matches = matchers.get(root);
    if (!matches) {
      matches = compileNormalizedRootMatcher(root);
      matchers.set(root, matches);
    }
    return matches;
  }
  const terms = roots.map((root) => ({
    root, matches: rootMatcher(root), core: !AUXILIARY_QUERY_ROOTS.has(root),
    specific: !["mets", "keskkond", "andmed", "muutus"].includes(root),
  }));
  // Routing context such as "permit" or "property" must not hide the
  // environmental subject when judging whether a candidate matches.
  const primarySubjectTopic = analysis.domainRoots.find((root) => ![
    "kinnistu", "keskkonnaluba", "menetlus", "piirang", "lubatavus", "taotlemine",
  ].includes(root));
  const primaryTopic = primarySubjectTopic || analysis.domainRoots[0] || assessSearchQuery(query).topic;
  const primaryMatcher = primaryTopic ? rootMatcher(primaryTopic) : null;
  const geographicScope = classifyForestryGeographyScope(query);
  const numericIntent = ["forest-area", "forest-area-method", "forest-covered-area", "forest-overview"].includes(forestryIntent?.kind);
  const scopeAllowsClaims = !forestryIntent?.requiresQueryBoundObservation
    && !["reviewed-municipality", "unknown-locality", "estonian-region", "foreign-or-other-region"].includes(geographicScope.kind)
    && (!numericIntent || (!requestsUnsupportedForestAreaBreakdown(query)
      && !requestsUnsupportedForestAreaTimeSeries(requestedPeriodQuery(query))
      && !requestsUnsupportedForestAreaUnit(query)));
  const queryYear = requestedQueryYear(query);
  const years = queryYear ? [...new Set(normalizedQuery.match(/\b(?:19|20)\d{2}\b/gu) || [])] : [];
  const datedSubjects = queryYear && primaryMatcher
    ? [...new Set(normalizedQuery.split(" ").filter((word) => word.length >= 4 && primaryMatcher(word))
      .map((word) => word.length > 5 ? word.replace(/[tds]$/u, "") : word))]
    : [];
  const datedMeasurementRequest = sort !== "newest" && !forestryIntent && !balanceIntent && queryYear
    && years.length === 1 && datedSubjects.length > 0
    && asksForPreciseQuantity(normalizedQuery.replace(/\b(?:19|20)\d{2}\b/gu, " "))
    && !DATED_MEASUREMENT_NAVIGATION.test(normalizedQuery) && !forestNavigationRequest(query)
    ? { year: queryYear, yearPattern: new RegExp(`\\b${queryYear}\\b`, "u"), subjects: datedSubjects } : null;
  // Listing can point to related reviewed prose without understanding how
  // to extract an answer to a particular interrogative or clause order.
  const allowsTypedListingContext = Boolean(forestryIntent && scopeAllowsClaims && sort !== "newest"
    && analysis.cleanQuery && !balanceIntent && !numericIntent && !queryYear && !analysis.current
    && !analysis.comparedSubjects?.length && asksForImpact(normalizedQuery)
    && !/[\p{N}§]/u.test(query) && !asksForTypedListingAmount(analysis.cleanQuery, normalizedQuery)
    && !TYPED_LISTING_TIME.test(normalizedQuery) && !TYPED_LISTING_DECISION.test(normalizedQuery));
  let reviewedListing = null;
  if (allowsTypedListingContext && allowsGeneralModelReading(query)) {
    const reader = prepareOrdinaryOpenEvidence(query);
    if (reader) {
      const request = String(query).trim().split(/(?<=[.!])\s+/u).at(-1);
      const requestRoots = queryTerms(request);
      // The reader binds the intervention. Allow a leading generic action
      // root, but keep the actual question's subject and other qualifiers.
      const firstRoot = terms.find((term) => term.root === requestRoots[0]);
      if (firstRoot && !firstRoot.specific) requestRoots.shift();
      if (requestRoots.length >= 2) {
        let publicQuery;
        reviewedListing = {
          reader,
          requestMatchers: requestRoots.map(rootMatcher),
          isPublicQuery: () => (publicQuery ??= !containsPrivatePersonLookup(query)),
        };
      }
    }
  }
  const inventoryTerm = sort !== "newest" && !forestryIntent && !balanceIntent && !analysis.comparedSubjects?.length
    ? prepareInventoryTerminology(analysis, now)
    : null;
  return {
    normalizedQuery, roots, terms, analysis, forestryIntent, balanceIntent, numericIntent, scopeAllowsClaims, observedNow,
    forestryFact: Boolean(forestryIntent || balanceIntent),
    queryYear, allowsTypedListingContext, datedMeasurementRequest,
    reviewedListing,
    wantsFreshness: freshnessIntent(normalizedQuery),
    coreCount: terms.filter((term) => term.core).length,
    hasSpecificTerms: terms.some((term) => term.specific),
    primarySubjectTopic, primaryMatcher,
    comparisonMatchers: analysis.comparedSubjects?.map(rootMatcher) || [],
    inventoryTerm,
    forestHabitatMatcher: (analysis.forestHabitatRelation || inventoryTerm?.rule.ecologyLabel)
      && !forestryIntent && !balanceIntent && !analysis.comparedSubjects?.length
      ? rootMatcher("elupaik")
      : null,
    // Keep the lexical scorer's raw query roots separate from the canonical
    // coverage roots, which can add a comparison subject or language bridge.
    lexicalScore: prepareDocumentScoring(query, { normalizedQuery, rootMatcher }),
    openQuestionAlignment: sort !== "newest" && !forestryIntent && !balanceIntent && !analysis.comparedSubjects?.length
      ? openQuestionAlignmentForSources(query, documents)
      : null,
    reviewedDescription: sort !== "newest" && !forestryIntent && !balanceIntent && !analysis.comparedSubjects?.length
      ? prepareReviewedDescription(query)
      : null,
    cadastreQuery: CADASTRE_PATTERN.test(query),
    serviceContext: serviceQueryContext(query, roots, normalizedQuery),
    forestMethodQuestion: roots.includes("mets") && roots.includes("mootmine")
      && /\b(?:kuidas|metood\w*|moot\w*|mõõt\w*|hinnat\w*)\b/iu.test(String(query || "")),
    beetleSubject: roots.some((root) => ["urask", "feromoon", "puunispuu"].includes(root)),
    roleCount: forestryIntent?.kind === "forest-overview" ? FOREST_OVERVIEW_ROLES.length
      : forestryIntent?.kind === "forest-area-method" ? 2
        : balanceIntent || ["forest-depletion", "forest-data-sources"].includes(forestryIntent?.kind)
          ? 3 : Math.max(1, forestryIntent?.evidenceGroups?.length || 1),
  };
}

function matchesRequestedRankingPeriod(document, scoring, edition, intentEvidence) {
  const { queryYear, beetleSubject, numericIntent } = scoring;
  if (beetleSubject) {
    return !queryYear || ((!document.dataYear || String(document.dataYear) === queryYear)
      && intentEvidence.passages.some((passage) => beetlePassageMatchesYear(passage, queryYear)));
  }
  if (!numericIntent || (!queryYear && !edition)) return true;
  if (edition && !sameSourceResource(document.url, edition.resourceKey)) {
    return !forestAreaOnlyEvidence(document).satisfies;
  }
  const editionYear = edition ? String(edition.dataYear) : "";
  const area = forestAreaOnlyEvidence(document, queryYear || editionYear);
  if (!area.satisfies) return !forestAreaOnlyEvidence(document).satisfies;
  return measurementPassagesContainRequestedYear(area.passages, queryYear)
    && (!edition || area.passages.some((passage) => containsEvidenceYear(passage, editionYear)));
}

function hasReviewedListingProof({ reader, requestMatchers }, document, now) {
  const witness = reader.select(document, now);
  if (!witness?.scopedPartial) return false;
  const prose = normalize(witness.passages.join(" "));
  return requestMatchers.every((matches) => matches(prose));
}

export function scoreSearchCandidate(query, document, sourceRank = 0, now = Date.now(), analysis = rankingQueryAnalysis(query), context = {}) {
  if (!publicSourceAllowed(document)) return { score: -Infinity, eligible: false };
  const scoring = prepareCandidateScoring(query, analysis, context.sort, undefined, now);
  return scorePermittedCandidate(query, document, sourceRank, now, scoring, context.edition || null);
}

function scorePermittedCandidate(query, document, sourceRank, now, scoring, edition) {
  const {
    roots, terms, analysis, normalizedQuery, forestryIntent, balanceIntent, forestryFact,
    scopeAllowsClaims, queryYear, wantsFreshness, coreCount, hasSpecificTerms, primarySubjectTopic,
    primaryMatcher, comparisonMatchers, lexicalScore, cadastreQuery, forestMethodQuestion, roleCount,
  } = scoring;
  const fields = normalizedDocumentFields(document);
  const titleText = fields.title;
  const summaryText = fields.summary;
  const bodyText = fields.content;
  const semantic = lexicalScore(document, fields);
  const searchableText = [titleText, summaryText, bodyText, fields.coverageTags].filter(Boolean).join(" ");
  const matchedRoots = [];
  const missingRoots = [];
  let titleMatches = 0;
  let matchedCoreCount = 0;
  let titleHasSpecificIntent = !hasSpecificTerms;
  for (const { root, matches, core, specific } of terms) {
    const titleMatch = matches(titleText);
    if (titleMatch) {
      titleMatches += 1;
      titleHasSpecificIntent ||= specific;
    }
    if (titleMatch || matches(searchableText)) {
      matchedRoots.push(root);
      if (core) matchedCoreCount += 1;
    } else {
      missingRoots.push(root);
    }
  }
  const coveredRoots = matchedRoots.length;
  const coreCoverage = coreCount ? matchedCoreCount / coreCount : 1;
  const coverage = roots.length ? coveredRoots / roots.length : 0;
  const titleCoverage = roots.length ? titleMatches / roots.length : 0;
  const summaryCoverage = rootCoverage(summaryText, terms);
  const passages = [];
  if (terms.length) {
    appendNormalizedPassages(passages, document.summary);
    appendNormalizedPassages(passages, document.excerpt);
  }
  const visiblePassageCount = passages.length;
  if (terms.length) appendNormalizedPassages(passages, document.content);
  const passageCoverage = bestPassageCoverage(passages, terms);
  const coherentCoverage = Math.max(titleCoverage, summaryCoverage, passageCoverage);
  const titleIntent = roots.length >= 2 && titleCoverage === 1
    ? 14
    : titleCoverage >= 0.66 && titleHasSpecificIntent ? 7 : 0;
  const passageIntent = roots.length >= 2 && passageCoverage === 1
    ? 15
    : passageCoverage >= 0.66 ? 3 : 0;
  const scatteredMatchPenalty = roots.length >= 2
    && titleCoverage < 0.66
    && summaryCoverage < 0.66
    && passageCoverage < 0.66
    ? 6
    : 0;
  const coverageScore = coverage * 8
    + titleMatches * 3
    + titleIntent
    + summaryCoverage * 4
    + passageIntent
    - scatteredMatchPenalty
    - (roots.length >= 2 && coverage < 0.6 ? 4 : 0)
    + (coreCount >= 2 && coreCoverage === 1 ? 10 : 0)
    - (coreCount >= 2 ? (1 - coreCoverage) * 10 : 0);
  const publishedAt = resultPublishedAt(document);
  const futureDated = publishedAt !== null && publishedAt > now;
  const ageYears = publishedAt === null || futureDated ? null : Math.max(0, (now - publishedAt) / (365.25 * 24 * 60 * 60 * 1000));
  const freshness = ageYears === null
    ? 0
    : Math.max(0, 1 - ageYears / (wantsFreshness ? 6 : 10)) * (wantsFreshness ? 1.8 : 0.4);
  const titleYears = queryYear ? [...titleText.matchAll(/\b((?:19|20)\d{2})\b/gu)].map((match) => match[1]) : [];
  const yearInTitle = queryYear && titleText.includes(queryYear);
  const yearInSummary = queryYear && summaryText.includes(queryYear);
  const yearInBody = queryYear && bodyText.includes(queryYear);
  const yearMatch = queryYear
    ? (yearInTitle ? 18 : 0) + (yearInSummary ? 14 : 0) + (yearInBody ? 4 : 0)
    : 0;
  const conflictingTitleYear = queryYear && titleYears.length > 0 && !titleYears.includes(queryYear) ? 12 : 0;
  const roundupPenalty = titleCoverage < 0.5 && /\b(?:nadala eelinfo|uudiskiri)\b/u.test(titleText) ? 18 : 0;
  const completeness = clean(document.content).length >= 180 ? 0.7 : clean(document.summary).length >= 100 ? 0.3 : 0;
  const upstreamSignal = Math.max(0, 1.2 - (forestryFact ? 0 : sourceRank) * 0.04);
  const sqlSignal = Math.max(0, Math.min(Number(document._relevance) || 0, 8)) * 0.22;
  const liveService = liveServiceIntentScore(roots, document, analysis);
  const cadastreService = cadastreQuery && CADASTRE_SERVICE_IDS.has(document.id);
  const inferredRouteMatches = analysis.candidateRouteClasses
    .filter((routeClass) => sourceSupportsRouteClass(document, routeClass));
  const hasLexicalRouteAnchor = semantic > 0 || coveredRoots > 0 || sqlSignal > 0 || liveService > 0;
  const primaryRoutePriority = NAVIGATION_PRIORITY_ROUTE_CLASSES.has(analysis.primaryRouteClass);
  const routeSubtypeMatched = analysis.primaryRouteClass !== "official_live_water" || liveService > 0;
  const routePriority = inferredRouteMatches.length && hasLexicalRouteAnchor && primaryRoutePriority && routeSubtypeMatched
    ? inferredRouteMatches.includes(analysis.primaryRouteClass) ? 2 : 1
    : 0;
  const servicePriority = Math.max(serviceIntentPriority(document, scoring, liveService), routePriority);
  const routeClassScore = inferredRouteMatches.length && hasLexicalRouteAnchor && primaryRoutePriority && routeSubtypeMatched
    ? inferredRouteMatches.includes(analysis.primaryRouteClass)
      ? Math.min(9, 5 + inferredRouteMatches.length)
      : 2
    : 0;
  const directMatch = servicePriority > 0
    || liveService > 0
    || cadastreService
    || (coreCoverage === 1
      && (roots.length <= 1 || coherentCoverage >= 0.6));
  const offIntentDirectoryPenalty = document.id === "organizational-footprint"
    && (!roots.includes("jalajalg") || isElectricVehicleImpactIntent(roots))
    ? 24
    : document.id === "well-register"
      && isMiningWaterImpactIntent(roots)
      && !roots.some((root) => ["register", "andmed"].includes(root))
      ? 24
      : 0;
  const broadGatewayPenalty = document.id === "climate-policy-data-gateway"
    && roots.includes("kasvuhoonegaas")
    && !/\b(?:ets|hks|jjm|prognoos\w*|eesmark\w*|kliimapoliitik\w*)\b/u.test(normalizedQuery)
    ? 24
    : 0;
  // Voluntary guidance may be discovered by topic, but it does not supply
  // the measured national facts or methodology these typed rankings prefer.
  const guidanceOutsideMeasure = document.evidenceScope === EU_FOREST_GUIDANCE_SCOPE
    && (scoring.numericIntent || balanceIntent);
  const intentEvidence = guidanceOutsideMeasure ? { satisfies: false, score: 0 }
    : balanceIntent ? forestBalanceClaimEvidence(query, document)
      : intentEvidenceForDocument(forestryIntent, document, edition, queryYear);
  const forestryHierarchy = forestryFact ? forestrySourcePreference(document) : 0;
  const directlyExplainsForestMethod = !guidanceOutsideMeasure && forestMethodQuestion
    && passages.some((passage) => /\b(?:smi|statistilis\w*\s+metsainvent\w*)\b/iu.test(passage))
    && passages.some((passage) => /\b(?:valim\w*|proovit(?:ukk|ükk)\w*|moot\w*|mõõt\w*|metood\w*)\b/iu.test(passage));
  const restrictedForestryKinds = Array.isArray(document?._forestryIntentKinds)
    ? document._forestryIntentKinds
    : [];
  // A typed source's kind restricts typed plans, not other questions. Permit
  // ordinary discovery only when two specific roots occur in its permitted
  // prose; answer and citation admission still run their own checks.
  const claimEligible = !guidanceOutsideMeasure && sourceCanSupportPublicCitation(document, { now: scoring.observedNow }).eligible;
  const ordinaryTaggedMatch = !forestryFact && restrictedForestryKinds.length > 0 && claimEligible
    && (now === scoring.observedNow || sourceCanSupportPublicCitation(document, { now }).eligible)
    && ["official", "reviewed"].includes(document.sourceTier) && sourceWitnessKey(document)
    && !document._lawSection && !document._focusedLawTerm && !document._focusedLawTopic
    && !document.routeClasses?.includes("official_legal_context")
    && guidanceEvidenceAppliesToQuery(document, query, { now })
    && (now === scoring.observedNow || guidanceEvidenceAppliesToQuery(document, query, { now: scoring.observedNow }))
    && (() => {
      const copy = projectSourceCopy(document, { purpose: "evidence", strict: true, now });
      const current = now === scoring.observedNow ? copy
        : sourceCopyPermission(document, { purpose: "evidence", strict: true, now: scoring.observedNow });
      if (!copy.permitted || !current.permitted || (copy.limit !== null && copy.limit < 36)
        || (copy.binding && copy.policy?.rightsReview?.status !== "reviewed")) return false;
      const prose = normalize([copy.fields.summary, copy.fields.content].filter(Boolean).join(" "));
      return hasSpecificProseSupport(prose, terms);
    })();
  const forestryRestrictionMatched = !restrictedForestryKinds.length
    || ordinaryTaggedMatch
    || restrictedForestryKinds.includes(forestryIntent?.kind)
    || (document.id === "forest-spatial-data" && scoring.serviceContext.requestsForestSpatialData);
  // An explanatory question can reach a typed intent through one subject
  // word. Its other subject can still lead to an independently reviewed
  // catalogue page. Keep that page visible without adding a typed witness.
  const outOfKindListingContext = scoring.allowsTypedListingContext && !forestryRestrictionMatched
    && !futureDated && claimEligible && document.sourceTier === "official"
    && document.evidencePolicy === "versioned" && document.evidenceScope === undefined
    && !document._lawSection && !document._focusedLawTerm && !document._focusedLawTopic
    && !document.routeClasses?.includes("official_legal_context")
    && ["reviewed-catalogue-source", "official-service-directory"].includes(document.retrieval)
    && hasSpecificProseSupport(bodyText, terms) && sourceWitnessKey(document)
    && (now === scoring.observedNow || sourceCanSupportPublicCitation(document, { now }).eligible)
    && guidanceEvidenceAppliesToQuery(document, query, { now: scoring.observedNow })
    // The local reviewed copy has no publisher cap. Do not select or project
    // additional fetched text to make a source qualify for this listing path.
    && (() => {
      const permission = sourceCopyPermission(document, { purpose: "evidence", strict: true, now: scoring.observedNow });
      return permission.permitted && permission.scope === "unfetched";
    })();
  // Public topics can recover a habitat link, not establish a claim. This
  // considers no extra copied source text or answer evidence.
  const habitatTopicMatch = scoring.forestHabitatMatcher
    && document.sourceTier === "official"
    && (FOREST_STAND_PATTERN.test(titleText) || FOREST_STAND_PATTERN.test(fields.coverageTags))
    && (scoring.forestHabitatMatcher(titleText) || scoring.forestHabitatMatcher(fields.coverageTags));
  const inventoryTermMatch = inventoryTerminologyMatches(scoring.inventoryTerm, document, fields, habitatTopicMatch, now);
  // Keep the ecological explanation ahead of its supporting definition.
  const topicListingPriority = inventoryTermMatch
    ? scoring.inventoryTerm.rule.ecologyLabel && !document._lawSection ? 3 : 2
    : analysis.forestHabitatRelation && habitatTopicMatch ? 1 : 0;
  const lexicalPrimaryIntentMatched = !primaryMatcher
    || primaryMatcher(searchableText)
    || topicListingPriority > 0
    || liveService > 0
    || servicePriority >= 3
    || (!primarySubjectTopic && routePriority > 0);
  let comparisonSubjectMatched = true;
  if (comparisonMatchers.length) {
    const comparisonText = [titleText, summaryText, bodyText].filter(Boolean).join(" ");
    comparisonSubjectMatched = comparisonMatchers.some((matches) => matches(comparisonText));
  }
  const semanticIntentMatched = forestryIntent?.kind !== "forest-depletion" || intentEvidence.score > 0;
  // A referential map question asks for two independent facets: a map route
  // and a protected-area dataset. The inventory guide need not also mention
  // the previous register or claim that a particular map shows a boundary.
  const asksProtectedForestMap = /\bmetsaregistr\w*/u.test(normalizedQuery)
    && /\b(?:kaart|kaard)\w*/u.test(normalizedQuery)
    && /\b(?:kaitseal|kaitstav)\w*/u.test(normalizedQuery)
    && /\bpiir(?!ang)\w*/u.test(normalizedQuery);
  const protectedDatasetCopy = asksProtectedForestMap && sourceCanSupportPublicCitation(document, { now }).eligible
    ? projectSourceCopy(document, { purpose: "evidence", now })
    : null;
  const protectedDatasetLead = normalize(protectedDatasetCopy?.fields?.content || "").slice(0, 500);
  const protectedDatasetFacet = protectedDatasetCopy?.permitted
    && /\beelis\w*/u.test(protectedDatasetLead)
    && /\bkeskkonnaportaal\w*/u.test(protectedDatasetLead)
    && /\b(?:looduse|looduskaitse)\b/u.test(protectedDatasetLead)
    && /\bkaitstavad alad\b/u.test(protectedDatasetLead);
  const specializedDirectoryIntentMatched = document.id !== "organizational-footprint"
    || roots.includes("jalajalg");
  const score = semantic
    + coverageScore
    + ageIntentScore(document, roots, now, passages, visiblePassageCount)
    + liveService
    + servicePriority
    + routeClassScore
    + (cadastreService ? 48 : 0)
    + (forestryFact ? 0 : authorityScore(document.sourceTier))
    + freshness
    + yearMatch
    + completeness
    + upstreamSignal
    // A decade-old document must not outrank an equally strong current one on
    // a generic query. Explicit year requests (yearMatch) are exempt, so
    // historical lookups keep their intentional old-source promotion.
    - (queryYear || forestryFact ? 0 : staleSourcePenalty(ageYears))
    + sqlSignal
    + intentEvidence.score
    + (protectedDatasetFacet ? 60 : 0)
    + (directMatch ? 4 : 0)
    - conflictingTitleYear
    - roundupPenalty
    - offIntentDirectoryPenalty
    - broadGatewayPenalty
    - (futureDated ? 0.6 : 0)
    + (Number(document._cataloguePriority) || 0) * 2;
  // The ranking reference clock may be historical; evidence permission is
  // always checked at the actual observation time, not that reference date.
  const scopeMatch = claimEligible && forestryRestrictionMatched && scopeAllowsClaims
    && (!balanceIntent || intentEvidence.satisfies)
    && matchesRequestedRankingPeriod(document, scoring, edition, intentEvidence);
  // Scoped claim-bearing role/group proof is itself a retrieval match.
  // Catalogue membership alone cannot bypass eligibility or scope guards.
  const provenIntentMatch = Boolean((forestryIntent || balanceIntent) && scopeMatch
    && (intentEvidence.satisfies || intentEvidence.roles?.length
      || intentEvidence.matchedGroupIndexes?.length));
  const passageAlignment = scopeMatch && !futureDated && comparisonSubjectMatched
    && semanticIntentMatched && specializedDirectoryIntentMatched
    ? scoring.openQuestionAlignment?.scoreDocument(document, fields, now) || 0
    : 0;
  // This is a ranking witness only. The reader separately checks and binds
  // the source, subject and permitted passage before publishing any claim.
  const reviewedDescription = Boolean(scopeMatch && !futureDated && document.descriptiveFacts?.length
    && scoring.reviewedDescription?.select(document, now)
    && (now === scoring.observedNow || scoring.reviewedDescription.select(document, scoring.observedNow)));
  const datedMeasurement = Boolean(scoring.datedMeasurementRequest && scopeMatch && !futureDated && comparisonSubjectMatched
    && semanticIntentMatched && specializedDirectoryIntentMatched && document.evidenceScope == null
    && !document._lawSection && !document._focusedLawTerm && !document._focusedLawTopic
    && !document.routeClasses?.includes("official_legal_context")
    && hasPermittedDatedMeasurement(document, scoring.datedMeasurementRequest, passages, scoring.observedNow)
    && (now === scoring.observedNow || sourceCanSupportPublicCitation(document, { now }).eligible)
    && guidanceEvidenceAppliesToQuery(document, query, { now: scoring.observedNow }));
  const primaryIntentMatched = (lexicalPrimaryIntentMatched || provenIntentMatch || passageAlignment > 0 || reviewedDescription)
    && comparisonSubjectMatched;
  // Use only an independently bound response to the ordinary question, not
  // a lexical score or a context-only passage. Keep the existing typed plan.
  const reviewedListingMatch = Boolean(!primaryIntentMatched && scopeMatch && !futureDated
    && comparisonSubjectMatched && semanticIntentMatched && specializedDirectoryIntentMatched
    && document.evidenceScope != null
    && scoring.reviewedListing?.requestMatchers.every((matches) => matches(bodyText))
    && hasReviewedListingProof(scoring.reviewedListing, document, now)
    && (now === scoring.observedNow || hasReviewedListingProof(scoring.reviewedListing, document, scoring.observedNow))
    && scoring.reviewedListing.isPublicQuery());
  const typedListingContext = outOfKindListingContext || reviewedListingMatch;
  const roleCoverage = intentEvidence.roles?.length
    || intentEvidence.matchedGroupIndexes?.length || (intentEvidence.satisfies ? 1 : 0);
  // A property stand-data question ("kust näen oma maatüki puistuandmeid") is
  // answered by the register that holds the data. A procedure page that names
  // the register can cover the same evidence groups, so coverage cannot
  // separate the two. Coverage is compared after this slot, which makes it the
  // place to score the reviewed register role for this one intent. Outside the
  // intent the value stays the plain satisfied/not-satisfied marker, and a
  // document outside the intent's own service list keeps its 0 whether or not
  // it happens to describe the register.
  const propertyDataIntent = forestryIntent?.kind === "property-forest-data" && !balanceIntent;
  const propertyDataSatisfaction = propertyDataIntent
    && (forestryIntent?.serviceDocumentIds || []).includes(document.id)
    ? (hasForestRegisterRole(document) ? 1 : intentEvidence.satisfies ? 0.5 : 0)
    : Number(intentEvidence.satisfies === true);
  const prefix = [Number(scopeMatch),
    claimEligible && !typedListingContext ? propertyDataSatisfaction : 0,
    claimEligible && !typedListingContext ? Math.min(1, finiteMetric(roleCoverage / roleCount)) : 0,
    Math.max(0, Math.min(1, finiteMetric(coherentCoverage))),
    Math.max(0, Math.min(1, finiteMetric(coreCoverage))),
    finiteMetric(forestryHierarchy), Number(!futureDated)];
  const baseRelevance = finiteMetric(score);
  const strictPublishedAt = finiteMetric(publishedAt);
  const ranking = {
    score,
    forestryFact,
    factTuple: [...prefix, baseRelevance, strictPublishedAt],
    factNewestTuple: [...prefix, strictPublishedAt, baseRelevance],
    matched: (forestryRestrictionMatched || typedListingContext)
      && (primaryIntentMatched || reviewedListingMatch)
      && semanticIntentMatched
      && specializedDirectoryIntentMatched
      && (inventoryTermMatch || provenIntentMatch || passageAlignment > 0 || reviewedDescription || semantic > 0
        || coveredRoots > 0 || sqlSignal > 0 || liveService > 0 || cadastreService),
    servicePriority,
    topicListingPriority,
    reviewedDescription,
    datedMeasurement,
    directMatch,
    coreCoverage,
    coherentCoverage,
    matchedRoots,
    missingRoots,
    // A merely related passage must not outrank a complete direct
    // measurement. Composite forestry plans still receive every required
    // directory source in ensureForestryIntentCandidates below.
    answerEvidencePriority: typedListingContext ? 0 : directlyExplainsForestMethod ? 7 : intentEvidence.satisfies ? 6 : 0,
    relevanceBucket: Math.floor(Math.max(score, 0) / 6),
    publishedAt: publishedAt || 0,
    futureDated,
    cataloguePriority: Number(document._cataloguePriority) || 0,
    intentEvidence: intentEvidence.score,
    forestrySourcePriority: forestryHierarchy,
    yearMatch,
  };
  if (passageAlignment > 0) ranking.passageAlignment = passageAlignment;
  if (typedListingContext) ranking.typedListingContext = true;
  return ranking;
}

// A search can rank the same sources more than once. Keep score reuse local
// to the request and specific to the source version and measurement edition.
function measurementEditionKey(edition) {
  if (!edition) return "none";
  return `${edition.year}|${edition.dataYear}|${edition.revised ? "revised" : ""}|${edition.artifactSha256 || edition.resourceKey || ""}`;
}

function rankingCacheKey(document, index, positionSensitive, queryDigest, editionAndTime, forestryKind) {
  // A merged result can keep an alias's ID and hash but take the other
  // copy's applicability. Do not reuse the score for the old scope.
  const kinds = document?._forestryIntentKinds;
  const applicability = Array.isArray(kinds) && kinds.length ? (kinds.includes(forestryKind) ? 1 : 2) : 0;
  return `${queryDigest}\u0000${positionSensitive ? index : ""}\u0000${document?.id || ""}\u0000${document?._contentHash || ""}\u0000${applicability}\u0000${editionAndTime}`;
}

export function rankSearchCandidates(query, documents = [], { sort = "relevance", now = Date.now(), reuseRankings, scoreCache } = {}) {
  const scoring = prepareCandidateScoring(query, rankingQueryAnalysis(query), sort, documents, now);
  return rankPreparedCandidates(query, documents, { sort, now, reuseRankings, scoreCache }, scoring);
}

function rankPreparedCandidates(query, documents = [], { sort = "relevance", now, reuseRankings, scoreCache }, scoring) {
  const edition = measurementEdition(query, documents, now);
  const positionSensitive = !scoring.forestryIntent;
  const forestryKind = scoring.forestryIntent?.kind;
  const cache = scoreCache instanceof Map ? scoreCache : null;
  // The cache belongs to one request, and none of its keys retain search text.
  const queryDigest = cache ? createHash("sha256").update(String(query), "utf16le").digest("hex") : null;
  const editionAndTime = cache
    ? `${measurementEditionKey(edition)}\u0000${Math.floor(now / 60_000)}\u0000${scoring.openQuestionAlignment ? "aligned" : ""}\u0000${scoring.inventoryTerm?.witnessKey || ""}\u0000${scoring.allowsTypedListingContext ? "context" : ""}`
    : null;
  const ranked = [];
  for (let index = 0; index < documents.length; index += 1) {
    if (!(index in documents)) continue;
    const document = documents[index];
    // The reviewed listing proof checks this copy's bytes and scope, not
    // only its catalogue ID and declared hash. Aliases cannot reuse it.
    const cacheKey = cache && !(scoring.reviewedListing && document?.evidenceScope != null)
      ? rankingCacheKey(document, index, positionSensitive, queryDigest, editionAndTime, forestryKind)
      : null;
    const cached = cacheKey === null ? undefined : cache.get(cacheKey);
    let ranking;
    if (cached !== undefined) ranking = cached;
    else if (reuseRankings?.has(document)) ranking = document._ranking;
    else if (publicSourceAllowed(document)) ranking = scorePermittedCandidate(query, document, index, now, scoring, edition);
    else ranking = { score: -Infinity, eligible: false };
    if (cacheKey !== null && cached === undefined && ranking) cache.set(cacheKey, ranking);
    // A checked terminology link, proven passage or reviewed route does not
    // need a large literal score to enter the ordinary list.
    if (ranking.matched && (ranking.score > 0 || ranking.servicePriority > 0 || ranking.passageAlignment > 0
      || ranking.reviewedDescription || ranking.topicListingPriority >= 2)) {
      retainRankedExplanationPlan(ranking, scoring.openQuestionAlignment);
      ranked.push({ ...document, _ranking: ranking });
    }
  }
  return ranked.sort((left, right) => {
    if (left._ranking.forestryFact && right._ranking.forestryFact) return compareForestryFacts(left, right, sort);
    if (sort === "newest") {
      return right._ranking.answerEvidencePriority - left._ranking.answerEvidencePriority
        || right._ranking.servicePriority - left._ranking.servicePriority
        || right._ranking.relevanceBucket - left._ranking.relevanceBucket
        || Number(left._ranking.futureDated) - Number(right._ranking.futureDated)
        || right._ranking.publishedAt - left._ranking.publishedAt
        || right._ranking.score - left._ranking.score
        || left.title.localeCompare(right.title, "et");
    }
    // Direct eligible evidence precedes ordinary lexical scores. Decisive
    // reviewed routes and typed evidence keep their established precedence.
    const ordinaryPair = (scoring.openQuestionAlignment || scoring.inventoryTerm || scoring.reviewedDescription)
      && !hasDecisiveServiceRanking(left) && !hasDecisiveServiceRanking(right);
    const alignmentOrder = scoring.openQuestionAlignment && ordinaryPair
      ? (right._ranking.passageAlignment || 0) - (left._ranking.passageAlignment || 0)
      : 0;
    // A verified naming or ecology description can outrank inferred service
    // hints within the ordinary list, never a decisive route or passage.
    const terminologyOrder = scoring.inventoryTerm && ordinaryPair
      ? Math.max(0, right._ranking.topicListingPriority - 1) - Math.max(0, left._ranking.topicListingPriority - 1)
      : 0;
    const descriptionOrder = scoring.reviewedDescription && ordinaryPair
      ? Number(right._ranking.reviewedDescription) - Number(left._ranking.reviewedDescription)
      : 0;
    const datedMeasurementOrder = scoring.datedMeasurementRequest
      && !hasDecisiveServiceRanking(left) && !hasDecisiveServiceRanking(right)
      ? Number(right._ranking.datedMeasurement) - Number(left._ranking.datedMeasurement)
      : 0;
    return right._ranking.answerEvidencePriority - left._ranking.answerEvidencePriority
      || datedMeasurementOrder
      || alignmentOrder
      || terminologyOrder
      || descriptionOrder
      || right._ranking.servicePriority - left._ranking.servicePriority
      || right._ranking.topicListingPriority - left._ranking.topicListingPriority
      || right._ranking.score - left._ranking.score
      || Number(left._ranking.futureDated) - Number(right._ranking.futureDated)
      || right._ranking.publishedAt - left._ranking.publishedAt
      || left.title.localeCompare(right.title, "et");
  });
}

export function rankAndDeduplicate(query, documents, options = {}) {
  const now = options.now ?? Date.now();
  const scoring = prepareCandidateScoring(query, rankingQueryAnalysis(query), options.sort, documents, now);
  const rankingOptions = { ...options, now };
  const ranked = rankPreparedCandidates(query, documents, rankingOptions, scoring);
  const deduplicated = deduplicateResults(ranked);
  const forestry = Boolean(scoring.forestryIntent);
  if (forestry && deduplicated.length === ranked.length && deduplicated.every((source, index) => source === ranked[index])) return ranked;
  // Forestry scoring has no upstream position bonus. Unchanged source objects
  // keep their score; only an actual merged body needs another semantic pass.
  const sameEdition = JSON.stringify(measurementEdition(query, ranked, now))
    === JSON.stringify(measurementEdition(query, deduplicated, now));
  const reuseRankings = forestry && sameEdition ? new Set(ranked) : undefined;
  return rankPreparedCandidates(query, deduplicated, { ...rankingOptions, reuseRankings }, scoring);
}

function ensureForestryIntentCandidates(query, ranked = [], available = [], options = {}) {
  const requiredIds = forestryIntentServiceDocumentIds(query);
  if (!requiredIds.length) return { ranked, plan: null };
  const byId = new Map([...available, ...ranked].map((document) => [document.id, document]));
  const required = requiredIds.map((id) => byId.get(id)).filter(Boolean);
  const missing = required.filter((source) => !ranked.includes(source));
  // The documents in `ranked` already carry their ranking from the pass that
  // produced them, and forestry scoring has no upstream position bonus, so only
  // the intent documents that were not in the set need a score. Re-scoring the
  // whole catalogue here cost seconds of blocking CPU on every forest query.
  const combined = missing.length
    ? rankAndDeduplicate(query, [...ranked, ...missing], { ...options, reuseRankings: new Set(ranked) })
    : ranked;
  const plan = currentListingEvidencePlan(options.previouslyRanked, query, combined, options.sort || "relevance")
    || selectAnswerEvidence(query, combined.filter((document) => document.sourceTier === "official"), { ...options, preRanked: true });
  const lead = combined.find((document) => document.id === plan?.directDocumentId) || combined[0];
  const roleIds = new Set(plan?.supportingDocumentIds || []);
  const witnesses = combined.filter((document) => roleIds.has(document.id));
  const seen = new Set();
  const visible = [lead, ...witnesses, ...combined, ...required].filter(Boolean).filter((document) => {
    const key = sourceWitnessKey(document) || document.id;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ranked: visible, plan };
}


// The result list and answer draft both start here: relevance rank, canonical
// deduplication, a second rank with merged text, then the narrowly scoped
// official-forestry visibility guarantee.
// A typed chart document (a year series or the land-use split) is fetched
// only because the question named that indicator, so it is direct evidence
// for the question. Lexical scoring can still leave it below the first page
// behind broader portal pages; keep it within the first visible results
// without displacing the best portal lead.
const FOREST_SERIES_VISIBLE_RANK = 5;

function isTypedChartCandidate(query, document, now) {
  return Boolean(
    (document?._forestSeries && validatedForestSeriesProjection(query, document, now))
    || (document?._landUseShare && validatedLandUseShareProjection(query, document, now))
    || validatedSmiLandCategoryDocument(query, document, now)
    || (document?._harvestShare && validatedHarvestShareProjection(query, document, now)),
  );
}

function ensureForestSeriesCandidates(query, ranked = [], now = Date.now()) {
  if (!resolveForestSeriesIntent(query) && !landUseShareIntent(query) && !harvestShareIntent(query)) return ranked;
  const wanted = ranked.filter((document) => isTypedChartCandidate(query, document, now));
  if (!wanted.length) return ranked;
  const next = ranked.filter((document) => !wanted.includes(document));
  let position = FOREST_SERIES_VISIBLE_RANK;
  for (const document of wanted) {
    const at = Math.min(ranked.indexOf(document), position, next.length);
    next.splice(at, 0, document);
    position = at + 1;
  }
  return next;
}
// serviceIntentPriority hands a reviewed route a small tie-breaking value
// (1..7) that orders comparable candidates. A value above that band is not a
// tie-breaker: the reviewed card answers this exact question from its own
// evidence, so nothing generic may be placed in front of it.
const DECISIVE_SERVICE_PRIORITY = 8;

function hasDecisiveServiceRanking(document) {
  return Number(document?._ranking?.servicePriority) >= DECISIVE_SERVICE_PRIORITY;
}

// Reserve at most two first-page places when strong current evidence is
// scarce. A competitive SQL score cannot make a partial subject match more
// relevant than complete, already visible evidence.
function placeCompetitiveOpenEvidence(query, ranked, { sort = "relevance", now = Date.now() } = {}) {
  if (sort !== "relevance" || ranked.length <= 10) return ranked;
  const normalizedQuery = normalize(query);
  const analysis = analyzePublicSearchQuery(query);
  if (freshnessIntent(normalizedQuery) || analysis.current || analysis.historical
    || requestedQueryYear(query) || forestEvidenceIntent(query) || isForestHarvestBalanceQuery(query)
    || comparisonSubjects(query).length || forestNavigationRequest(query)?.supported
    || /\b(?:uudis\w*|leian|leid\w*|otsi\w*|ava\w*|link\w*|veebileht\w*)\b/u.test(normalizedQuery)) return ranked;
  const ordinary = prepareOrdinaryOpenEvidence(query);
  if (!ordinary) return ranked;
  const matchers = ordinary.roots.map(compileNormalizedRootMatcher);
  const anchored = [];
  for (const [index, document] of ranked.entries()) {
    const title = normalize(document.title);
    if (!matchers.some((matches) => matches(title))) continue;
    const completeSubject = matchers.every((matches) => matches(title))
      || [document.summary, document.excerpt].some((field) => splitTextPassages(field || "")
        .some((passage) => {
          const text = normalize(passage);
          return matchers.every((matches) => matches(text));
        }));
    if (!completeSubject) continue;
    anchored.push({
      document,
      index,
      sql: Math.max(0, Math.min(Number(document._relevance) || 0, 8)),
      score: Math.max(0, Number(document._ranking?.score) || 0),
    });
  }
  if (!anchored.length) return ranked;
  const maxSql = Math.max(...anchored.map(({ sql }) => sql));
  const maxScore = Math.max(...anchored.map(({ score }) => score));
  const competitive = [];
  let visibleEvidence = 0;
  for (const candidate of anchored) {
    const { document, index, sql, score } = candidate;
    const visible = index < 10;
    if ((!visible && !((maxSql > 0 && sql >= maxSql * 0.8) || (maxScore > 0 && score >= maxScore * 0.8)))
      || document._ranking?.factTuple?.[0] !== 1 || document._ranking?.futureDated
      || document.sourceTier !== "official" || document.evidencePolicy !== "versioned"
      || document.evidenceScope != null || document._lawSection || document._focusedLawTerm || document._focusedLawTopic
      || document.routeClasses?.includes("official_legal_context")
      || typeof document.content !== "string" || document.content.length < 36 || !sourceWitnessKey(document)) continue;
    const permission = sourceCopyPermission(document, { purpose: "evidence", now, strict: true });
    if (!permission.permitted || (permission.limit !== null && permission.limit < 36)
      || (permission.binding
        ? permission.policy?.rightsReview?.status !== "reviewed"
        : !["reviewed-catalogue-source", "official-service-directory"].includes(document.retrieval))) continue;
    if (visible) {
      visibleEvidence += 1;
      if (visibleEvidence >= 2) return ranked;
    } else {
      competitive.push(candidate);
    }
  }
  const promoted = competitive.sort((left, right) => right.score - left.score || right.sql - left.sql || left.index - right.index)
    .slice(0, 2 - visibleEvidence);
  if (!promoted.length) return ranked;
  let insertion = 5;
  for (const [index, document] of ranked.entries()) {
    if (hasDecisiveServiceRanking(document)) insertion = Math.max(insertion, index + 1);
  }
  if (insertion >= 10) return ranked;
  const moved = new Set(promoted.map(({ document }) => document));
  const leading = ranked.slice(0, insertion).filter((document) => !moved.has(document));
  return [...leading, ...promoted.map(({ document }) => document), ...ranked.slice(insertion).filter((document) => !moved.has(document))];
}

function ensureDirectDirectoryCandidates(query, ranked = [], available = []) {
  if (forestEvidenceIntent(query) || isForestHarvestBalanceQuery(query)) return ranked;
  const preferredIds = directDirectoryDocumentIds(query);
  if (!preferredIds.length) return ranked;
  const byId = new Map([...available, ...ranked].map((document) => [document.id, document]));
  const preferred = preferredIds
    .map((id) => byId.get(id))
    .filter(Boolean);
  if (!preferred.length) return ranked;
  // A directory pin guarantees that a broad navigation card stays visible; it
  // is not a relevance claim. It therefore never stands in front of a reviewed
  // card that answers this very question. Otherwise a generic overview or an
  // application route root buries the specific source the question asked for
  // (a climate-impact indicator behind a weather archive, a monitoring dataset
  // behind its application root).
  const decisive = ranked.filter(hasDecisiveServiceRanking);
  const ordinary = decisive.length
    ? ranked.filter((document) => !hasDecisiveServiceRanking(document))
    : ranked;
  const seen = new Set();
  return [...decisive, ...preferred, ...ordinary].filter((document) => {
    const key = sourceWitnessKey(document) || document.id;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function promoteForestNavigationCandidate(query, ranked, filters) {
  const request = forestNavigationRequest(query);
  if (!request?.supported || CADASTRE_PATTERN.test(query) || assessSearchQuery(query).kind !== "answerable") return ranked;
  const reviewed = ADDITIONAL_OFFICIAL_SERVICE_DOCUMENTS.find(({ id }) => id === request.route.id);
  if (!reviewed || !officialCitationUrlEligibility(reviewed.url).eligible) return ranked;
  const index = ranked.findIndex((source) => source.id === reviewed.id && source.url === reviewed.url
    && source.sourceTier === "official" && resultMatchesFilters(source, filters));
  // Move only the already ranked, exact destination. Never fill a missing
  // result with a catalogue substitute or promote a similarly titled page.
  if (index <= 0) return ranked;
  return [ranked[index], ...ranked.slice(0, index), ...ranked.slice(index + 1)];
}


export function rankPublicSearchCandidates(query, documents = [], {
  intentDocuments = [],
  ...rankingOptions
} = {}) {
  const available = [...intentDocuments, ...documents];
  const forestry = ensureForestryIntentCandidates(query, rankAndDeduplicate(query, documents, rankingOptions), intentDocuments, rankingOptions);
  const result = placeCompetitiveOpenEvidence(query, promoteForestNavigationCandidate(query, ensureForestSeriesCandidates(
    query,
    ensureDirectDirectoryCandidates(query, forestry.ranked, available),
    Number.isFinite(Number(rankingOptions.now)) ? Number(rankingOptions.now) : Date.now(),
  ).filter(publicSourceAllowed), rankingOptions.filters), rankingOptions);
  retainOverviewPlan(result, query, forestry.plan, rankingOptions.sort || "relevance");
  const fellingTypes = plainFellingTypeComparisonSubjects(query);
  if (fellingTypes.length) return withCurrentLawComparisonCandidates(query, result, available, rankingOptions, fellingTypes);
  const clauses = splitIndependentQuestions(query);
  if (clauses) {
    const focused = withCompoundFocusedLawSections(clauses, result, available, rankingOptions);
    const purpose = withCurrentLawPurposeCandidates(clauses, focused, available, rankingOptions);
    return prioritizeCurrentTopicalLaw(query, withRegenerationLawCandidates(query, purpose, available, rankingOptions), available, rankingOptions);
  }
  const focused = withFocusedLawSection(query, result, available);
  const compared = withCurrentLawComparisonCandidates(query, focused, available, rankingOptions);
  return withRegenerationLawCandidates(query, compared, available, rankingOptions);
}

function withRegenerationLawCandidates(query, ranked, available, options) {
  const scope = shelterwoodRegenerationQuestion(query);
  if (!scope) return ranked;
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const eligible = available.filter((document) => document?._lawSection && resultMatchesFilters(document, options.filters));
  const claims = currentLawRegenerationClaims(eligible, { now });
  if (!claims.length || (!scope.nextStage && !claims.some((claim) => claim.kind === "regeneration-condition"))) return ranked;
  const selected = [...new Set(claims.map(({ sourceId, sourceUrl }) =>
    eligible.find((document) => document.id === sourceId && document.url === sourceUrl)).filter(Boolean))];
  if (!selected.length) return ranked;
  const reordered = [...selected, ...ranked.filter((document) =>
    !selected.some((source) => source.id === document.id && source.url === document.url))];
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}

function withCurrentLawPurposeCandidates(clauses, ranked, available, options) {
  const comparisons = clauses.map((clause, index) => ({ index, subjects: plainPurposeComparisonSubjects(clause) }))
    .filter(({ subjects }) => subjects.length === 2);
  if (comparisons.length !== 1) return ranked;
  const { index, subjects } = comparisons[0];

  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const eligible = available.filter((document) => document?._lawSection && resultMatchesFilters(document, options.filters));
  const descriptions = subjects.map((subject) => currentLawPurposeDescription(subject, eligible, { now }));
  if (descriptions.some((description) => !description)
    || descriptions[0].sourceId !== descriptions[1].sourceId
    || descriptions[0].sourceUrl !== descriptions[1].sourceUrl) return ranked;
  const purpose = eligible.find((document) => document.id === descriptions[0].sourceId
    && document.url === descriptions[0].sourceUrl);
  if (!purpose) return ranked;

  // Whole-query comparison matching can drop the separate notice section.
  // Restore it only for the paired notice question and only with the complete
  // current first subsection still present in the permitted visible copy.
  const otherClause = clauses[1 - index];
  const currentNotice = currentForestLawDocuments({ now }).find((section) =>
    section.url === purpose.url.replace(/#para28$/u, "#para41") && section._lawVersionId === purpose._lawVersionId);
  const noticeParagraph = /^(?:\(1\))[\s\S]*?(?=\s+\(\d+[^)]*\)|$)/u.exec(currentNotice?.content || "")?.[0];
  const notice = noticeParagraph && /\b(?:metsa|raie)teatis\w*\b/u.test(normalize(otherClause))
    ? eligible.find((document) => {
      if (document.id !== currentNotice.id || document.url !== currentNotice.url
        || document._lawVersionId !== purpose._lawVersionId
        || document.sourceTier !== "official" || !sourceCanSupportPublicCitation(document, { now }).eligible) return false;
      const copy = projectSourceCopy(document, { purpose: "evidence", now });
      return copy.permitted && copy.fields.content?.normalize("NFKC").includes(noticeParagraph.normalize("NFKC"));
    })
    : null;
  const selected = (index === 0 ? [purpose, notice] : [notice, purpose]).filter(Boolean);
  const reordered = [...selected, ...ranked.filter((document) =>
    !selected.some((source) => source.id === document.id && source.url === document.url))];
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}


function withCurrentLawComparisonCandidates(query, ranked, available, options, fellingTypes = []) {
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const eligible = available.filter((document) => document?._lawSection && resultMatchesFilters(document, options.filters));
  const descriptions = fellingTypes.length
    ? currentLawFellingTypeComparisonClaims(fellingTypes, eligible, { now })
    : currentLawComparisonDescriptions(query, eligible, { now });
  if (!descriptions?.length) return ranked;
  const selected = [...new Set(descriptions.map(({ sourceId, sourceUrl }) =>
    eligible.find((document) => document.id === sourceId && document.url === sourceUrl)))];
  if (selected.some((source) => !source)) return ranked;
  const reordered = [...selected, ...ranked.filter((document) =>
    !selected.some((source) => source.id === document.id && source.url === document.url))];
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}
function withCompoundFocusedLawSections(clauses, ranked, available, options) {
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const eligible = available.filter((document) => document?._lawSection
    && resultMatchesFilters(document, options.filters)
    && sourceCanSupportPublicCitation(document, { now }).eligible
    && projectSourceCopy(document, { purpose: "evidence", now }).permitted);
  const selected = [];
  for (const clause of clauses) {
    const focused = focusedLawSection(clause, eligible);
    if (!focused) continue;
    const existing = selected.findIndex((entry) => entry.id === focused.id && sameSourceResource(entry.url, focused.url));
    if (existing < 0) {
      selected.push(focused);
    } else {
      // Separate questions can focus different subsections of one law source.
      // Keep that source's full current section rather than dropping a clause.
      const original = eligible.find((entry) => entry.id === focused.id && sameSourceResource(entry.url, focused.url));
      if (original) selected[existing] = original;
    }
  }
  if (!selected.length) return ranked;
  const reordered = [...selected, ...ranked.filter((document) =>
    !selected.some((source) => source.id === document.id && sameSourceResource(source.url, document.url)))];
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}

// Keskkonnaagentuur and the reviewed pages stay first: the law only leads when
// no other page in the results defines the term itself.
export function withFocusedLawSection(query, ranked, available) {
  // Only a reviewed page or a Keskkonnaagentuur page can stand in for the law. A
  // news item saying "X on ..." is not something the answer may rest on.
  const canLead = (document) => !document._lawSection
    && sourceCanSupportPublicCitation(document).eligible
    && (document.retrieval === "official-service-directory"
      || (forestrySourcePreference(document) >= 0.5 && !/\/uudis|\buudis\b/iu.test(`${document.url || ""} ${document.title || ""}`)));
  const alreadyDefined = ranked.slice(0, 12).some((document) => canLead(document)
    && definesLawTerm(query, `${document.summary || ""} ${document.content || ""}`));
  const focused = alreadyDefined ? null : focusedLawSection(query, available);
  if (focused) {
    const reordered = [focused, ...ranked.filter((document) => document.id !== focused.id)];
    for (const key of Object.keys(ranked)) {
      if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
    }
    return reordered;
  }
  const withCurrentTopical = prioritizeCurrentTopicalLaw(query, ranked, available);
  if (withCurrentTopical !== ranked) return withCurrentTopical;
  if (alreadyDefined || forestEvidenceIntent(query)) return ranked;
  const topical = topicalLawSection(query, available);
  if (topical && ranked.some((document) => document.id === topical.id)) return ranked;
  // The number a law question asks for may sit in a section the ranking
  // brought in at its wrong part, or not at all; the focused part replaces it.
  const lawParts = topical ? [topical] : lawNumberSections(query, available);
  if (!lawParts.length) return ranked;
  const partIds = new Set(lawParts.map((document) => document.id));
  const reordered = ranked.filter((document) => !partIds.has(document.id));
  const firstReviewed = reordered.findIndex(canLead);
  const afterReviewed = firstReviewed < 0 ? 0 : firstReviewed + 1;
  // A law number part stays at the top: a reviewed page far down the list
  // would otherwise push it past what the answer reads.
  reordered.splice(topical ? afterReviewed : Math.min(afterReviewed, 1), 0, ...lawParts);
  for (const key of Object.keys(ranked)) {
    if (!/^\d+$/u.test(key)) reordered[key] = ranked[key];
  }
  return reordered;
}