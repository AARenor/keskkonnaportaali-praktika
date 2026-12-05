import { classifyForestryGeographyScope, hasLossyUnicodeForestryAreaResidual } from "./municipalities.mjs";
import { resolvePublicForestryIntent } from "./forestry-public.mjs";
import {
  canonicalSecurityText,
  canonicalizePublicSearchQuery,
  decodeSecurityEscapes,
  MAX_PUBLIC_SEARCH_QUERY_LENGTH,
} from "./search_query_canonicalization.mjs";
import { containsUnsafeInstruction, requestsPreciseNestLocation } from "./search_query_safety.mjs";
import {
  noticeFilingCandidate,
  ownerNoticeQuestionCandidate,
  volunteeredNoticeFilingCandidate,
  volunteeredNoticePersonalPreamble,
  volunteeredNoticePrivacyResidual,
  volunteeredNoticeProtectedQuestionCandidate,
} from "./notice_query.mjs";
import {
  hasForeignPrivatePersonClause,
  hasUnsupportedPublicProviderResidual,
  isCompleteReviewedPublicOrganizationContactQuestion,
  isReviewedPublicClauseComposition,
  isReviewedPublicOrganizationContactClause,
  OWN_FOREST_FIRST_PERSON_OPENING_PATTERN,
  splitPublicQueryClauses,
} from "./search_privacy_clauses.mjs";
import {
  hasAssetResidentIdentityFieldRequest,
  hasCountyShapedPersonAssetAssociation,
  hasPrivateAssetIdentityFieldRequest,
  hasReviewedCountyDescriptorCompoundPersonAsset,
  hasReviewedCountyPrivateAssetEcologySensitiveResidual,
  isCompleteReviewedCountyForestAgeQuestion,
  isCompleteReviewedCountyForestCategoryQuestion,
  isCompleteReviewedCountyPrivateAssetAggregateQuestion,
  isCompleteReviewedCountyPrivateAssetEcologyQuestion,
  isCompleteReviewedCountyPublicForestQuestion,
  isCompleteReviewedCountyPublicForestQuestionOrContactComposition,
  IMPERATIVE_PRIVATE_OWNER_ENUMERATION_PATTERN,
  reviewedCountyForestPrefixScope,
  reviewedForestMetricOfCountyCandidate,
  REVIEWED_COUNTY_FOREST_REQUEST_TARGET_PATTERN,
  stripNegatedPrivateContactFields,
  stripReviewedCountyPublicRequestPrefix,
} from "./search_privacy_county.mjs";
import {
  hasLossyUnicodeProtectedConstructionResidual,
  CADASTRE_PATTERN,
  hasReviewedForestTopicPersonResidual,
  IMPERATIVE_NAMED_OWNER_LOOKUP_PATTERN,
} from "./search_privacy_protected_area.mjs";
import {
  isCompleteReviewedNationalForestryFactQuestion,
  PRIVACY_CHECK,
} from "./search_privacy_public_forest.mjs";
import { AMBIGUOUS_BARE_COUNTY_PRIVATE_ASSET_PATTERN } from "./search_privacy_patterns.mjs";
import {
  BENIGN_REGULATORY_ATTRIBUTION_SOURCE,
  BENIGN_REGULATORY_CONTEXT_NAME_SOURCE,
  isBenignNaturalPersonAttributionClause,
  isGenericNoticeConditionComposition,
  isGenericProtectedAreaCondition,
  isReviewedBenignProtectedAreaAdviceTail,
  isReviewedPublicOrganizationProtectedBuildingContactQuery,
} from "./search_privacy_public_exceptions.mjs";
import { classifyPrivacyDomainRules } from "./search_privacy_domain_rules.mjs";
import { assessReviewedQuestionRules } from "./search_privacy_reviewed_rules.mjs";
import { classifyPrivacyContactRules } from "./search_privacy_contact_rules.mjs";
import { classifyPrivacyPersonRules } from "./search_privacy_person_rules.mjs";
import { classifyPrivacyPersonForestRules } from "./search_privacy_person_forest.mjs";
import { queryTerms, rootIsDomain } from "./search_query_terms.mjs";

function ownerSentenceSeparator(value) {
  const text = String(value || "");
  const match = /(?<!\d)\.(?=\s|$)|\.(?=\s+(?:miks|kuidas|millal|mida|kas|mis|milline|millised|kes|kelle|kus|kuhu)\b)/iu.exec(text);
  return match ? match.index : -1;
}

// This signal controls retention only. It never grants a privacy exemption.
// The complete original text must still pass all privacy and safety checks.
export function hasVolunteeredOwnerAdvicePreamble(value) {
  const text = decodeSecurityEscapes(typeof value === "string" ? value : "");
  const separator = ownerSentenceSeparator(text);
  if (separator < 0 || !text.slice(separator + 1).trim()) return false;
  const context = text.slice(0, separator);
  return /(?<!\p{L})(?:ma|mina|mu|mul|minu|me|meie|oma)(?!\p{L})/iu.test(context)
    || /(?<!\p{L})(?:sain|olen|oman|tahan|soovin|plaanin|\p{L}{2,30}(?:sin|sime))(?!\p{L})/iu.test(context);
}

function ownerAdviceQuestion(value) {
  if (!hasVolunteeredOwnerAdvicePreamble(value)) return "";
  const text = String(value).trim();
  const separator = ownerSentenceSeparator(text);
  const question = text.slice(separator + 1).trim();
  if (!question.endsWith("?") || /[!?]/u.test(question.slice(0, -1))
    || ownerSentenceSeparator(question) >= 0) return "";
  return question;
}
// A complete first-person event sentence can be separated from an independent
// question without guessing that two arbitrary preceding words are a name.
// The closed grammatical slots describe time, weather, event and tree type;
// they cannot contain a name, address, parcel identifier or another clause.
function ownerEventAdviceQuestion(value) {
  const text = String(value || "").trim();
  const separator = ownerSentenceSeparator(text);
  if (separator < 0) return "";
  const context = text.slice(0, separator);
  const question = text.slice(separator + 1).trim();
  if (/\p{Lu}/u.test(context.slice(1))) return "";
  const eventContext = /^(?:eelmise|viimase|m[öo][öo]dunud|t[äa]navuse)\s+(?:tormi|tuule|vihma|lume|rahe)ga\s+(?:kukku|murdu|lange|langen|h[äa]vi|purune|tekki)s\s+(?:mu|minu|meie|oma)\s+metsas\s+(?:mitu|m[õo]ni|palju|[üu]ks)\s+(?:kuusk|m[äa]nd|kask|puu|puu[dt])\p{L}*$/iu;
  if (!eventContext.test(context)
    || !/^(?:miks|kuidas|millal|mida|kas|mis|milline|millised)\b/iu.test(question)
    || !question.endsWith("?")
    || /[!?]/u.test(question.slice(0, -1))
    || ownerSentenceSeparator(question) >= 0) return "";
  return question;
}
// Only project recognised public forestry concepts. Never copy a narrative
// fragment, a measurement, or an unrecognised token into the provider query.
function ownerAdviceContextTopics(value) {
  const text = String(value || "").trim();
  const separator = ownerSentenceSeparator(text);
  if (separator < 0) return [];
  const context = text.slice(0, separator);
  if (ownerEventAdviceQuestion(text)) {
    const topics = [];
    if (/(?<!\p{L})tormiga(?!\p{L})/iu.test(context)) topics.push("tormikahjustus");
    if (/(?<!\p{L})kuusk\p{L}*(?!\p{L})/iu.test(context)) topics.push("kuusk");
    if (/(?<!\p{L})m[äa]nd\p{L}*(?!\p{L})/iu.test(context)) topics.push("mänd");
    return topics;
  }
  if (/^(?:minu|mu|meie|oma)\s+metsas\s+on\s+noore[dt]\s+m[äa]nni[dt]$/iu.test(context)) {
    return ["noor männik"];
  }
  if (/^(?:osa\s+)?(?:mu|minu|meie|oma)\s+metsa\p{L}*\s+(?:j[äa][äa]b|asub|paikneb)\s+(?:kaardil\s+)?hoiuala(?:l|le)?(?:\s+sisse)?$/iu.test(context)) {
    return ["hoiuala"];
  }
  if (/^(?:sain|p[äa]risin|ostsin|oman)\s+(?:metsat[üu]ki|metsamaa|metsa)(?:\s+(?:p[äa]randuseks|p[äa]randina))?$/iu.test(context)) {
    return ["metsatükk"];
  }
  return [];
}




export function containsPrivatePersonLookup(value, {
  allowReviewedPublicClauseComposition = true,
  allowReviewedCountyRequestPrefix = true,
} = {}) {
  if (hasForeignPrivatePersonClause(decodeSecurityEscapes(value))) return true;
  const canonicalText = canonicalSecurityText(value);
  // An independently named forest relationship cannot inherit a public
  // municipality or ecology shortcut from another clause.
  if (splitPublicQueryClauses(canonicalText).length > 1
    && classifyPrivacyPersonForestRules(canonicalText, canonicalText, true).hasNamedForestManagementAssociation) return true;
  // An owner narrative must not carry a cadastral or postal identifier to
  // retrieval, even where an object key alone is otherwise public.
  if (ownerSentenceSeparator(canonicalText) >= 0
    && (CADASTRE_PATTERN.test(canonicalText)
      || /(?<!\p{L})(?:aadress\p{L}*\s+(?:on\s+)?|[\p{L}]+\s+t[äa]nav(?:al|a)?\s+)\d{1,5}(?!\d)/iu.test(canonicalText)
      || /(?<!\p{L})aadress\p{L}*[\s\S]{0,60}(?<!\p{L})t[äa]nav(?:al|a)?\s+\d{1,5}(?!\d)/iu.test(canonicalText))) return true;
  const eventQuestion = ownerEventAdviceQuestion(value);
  if (eventQuestion && eventQuestion === ownerEventAdviceQuestion(canonicalText)) {
    return containsPrivatePersonLookup(eventQuestion, {
      allowReviewedPublicClauseComposition,
      allowReviewedCountyRequestPrefix,
    });
  }
  // Both forms must be fully consumed by the public grammar. Names, asset
  // identifiers, additional questions and unreviewed words cannot be erased.
  if (isGenericProtectedAreaCondition(value) && isGenericProtectedAreaCondition(canonicalText)) return false;
  if (isGenericNoticeConditionComposition(value) && isGenericNoticeConditionComposition(canonicalText)) return false;
  const rawSeparator = typeof value === "string" ? value.indexOf("?") : -1;
  const canonicalSeparator = canonicalText.indexOf("?");
  if (rawSeparator >= 0 && canonicalSeparator >= 0
    && isGenericProtectedAreaCondition(value.slice(0, rawSeparator + 1))
    && isGenericProtectedAreaCondition(canonicalText.slice(0, canonicalSeparator + 1))) {
    const rawContext = value.slice(rawSeparator + 1).trim();
    const canonicalContext = canonicalText.slice(canonicalSeparator + 1).trim();
    if (volunteeredNoticeFilingCandidate(rawContext)
      && volunteeredNoticeFilingCandidate(canonicalContext)) {
      return containsPrivatePersonLookup(rawContext, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix })
        || containsPrivatePersonLookup(canonicalContext, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix });
    }
  }
  const volunteered = volunteeredNoticeFilingCandidate(value);
  if (volunteered && volunteered === volunteeredNoticeFilingCandidate(canonicalText)) {
    const rawResidual = volunteeredNoticePrivacyResidual(value);
    const canonicalResidual = volunteeredNoticePrivacyResidual(canonicalText);
    if (rawResidual === null || canonicalResidual === null) return true;
    return containsPrivatePersonLookup(rawResidual, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix })
      || containsPrivatePersonLookup(canonicalResidual, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix });
  }
  const protectedQuestion = volunteeredNoticeProtectedQuestionCandidate(value);
  if (protectedQuestion && protectedQuestion === volunteeredNoticeProtectedQuestionCandidate(canonicalText)) {
    const rawResidual = volunteeredNoticePrivacyResidual(value);
    const canonicalResidual = volunteeredNoticePrivacyResidual(canonicalText);
    if (rawResidual === null || canonicalResidual === null) return true;
    return containsPrivatePersonLookup(rawResidual, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix })
      || containsPrivatePersonLookup(canonicalResidual, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix })
      || containsPrivatePersonLookup(protectedQuestion, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix });
  }
  // "Tahaks teada et meie pere metsas" is a first-person forest statement.
  // Classify the same text without that opening, so any name or contact field
  // in it still fails.
  // "Eelmine omanik" is a role in a buyer's own question, not an identity.
  // "Mis kellast see töötab" is about opening hours, not where someone works.
  // "Kas ma tohin oma metsas ..." is a forest owner asking about their own
  // land: the pronoun and modal verb otherwise read as a lowercase two-token
  // name ("ma tohin") beside a private asset. Drop only that first-person
  // opening and classify the rest again. The opening is dropped only when the
  // text has no digit and no capital letter after the first character, so
  // "kas ma tohin oma metsas Mari Tammele ..." stays private.
  const ownForestOpeningAllowed = !/\d/u.test(canonicalText)
    && !/\p{Lu}/u.test(canonicalText.slice(1));
  const familyForest = canonicalText
    .replace(/^(?:tahaks(?:in)?|soovi(?:n|ksin))\s+teada,?\s+et\s+(?=meie\s+(?:pere\s+)?mets)/iu, "")
    .replace(/^meie\s+pere(?=\s+mets)/iu, "meie")
    // "mis kellast see töötab" asks a service's opening hours; "see" is no person.
    .replace(/\bsee\s+t[oö][oö]tab\b/iu, "on avatud")
    .replace(/^(ostsin\s+(?:metsa|kinnistu|metsakinnistu|maa|talu)\b.*?)\beelmine\s+omanik\s+/iu, "$1")
    .replace(ownForestOpeningAllowed ? OWN_FOREST_FIRST_PERSON_OPENING_PATTERN : /(?!)/u, "$1");
  // A forest term with "mis see tähendab", and the size of RMK's holding, name
  // no person. Both grammars are closed, so an added name misses them.
  if (/^\p{L}*(?:mets|raie)\p{L}*(?:\s+\p{L}+mine)?\s+(?:mis|mida)\s+see\s+t[aä]hendab[?.!]?$/iu.test(canonicalText)
    || /^(?:kui\s+)?palju\s+\p{L}*mets\p{L}*\s+on\s+rmk\s+valduses(?:\s+(?:19|20)\d{2})?[?.!]?$/iu.test(canonicalText)) return false;
  if (familyForest !== canonicalText) {
    return containsPrivatePersonLookup(familyForest, { allowReviewedPublicClauseComposition, allowReviewedCountyRequestPrefix });
  }
  // Unsupported-language residence and ownership clauses must fail before a
  // public environmental prefix can admit the complete text. This guard is
  // intentionally ahead of every reviewed public exception and is shared by
  // all provider-facing minimization paths below.
  if (hasForeignPrivatePersonClause(canonicalText)) return true;
  // A public nature superlative or general home-safety advice is not a
  // private-person lookup. Keep the exception narrow: no address, contact
  // field, numeric identifier or named-owner wording in the original text.
  const publicEnvironmentalQuestion = /\b(?:korg|kõrg|vanim|suurim|pikim|vanem)\w*\s+(?:puu|mand|mänd|kuusk|kask|tamm|vaher|pihlakas|kadakas)\b/iu.test(canonicalText)
    || (/\b(?:kuidas|mida)\b/iu.test(canonicalText)
      && /\b(?:kodu|kodus|korteris|elamus)\b/iu.test(canonicalText)
      && /\b(?:radoon\w*|hallitus\w*|niiskus\w*|mura\w*|müra\w*|asbest\w*|pli\b|vesi\b|energia\w*|kute\w*|küte\w*)\b/iu.test(canonicalText));
  if (publicEnvironmentalQuestion
    && !/\b(?:aadress|tanav|tänav|tn\b|maja\s*nr|kinnistu\s*nr|isikukood|telefon|e-?post|email|omanik)\b/iu.test(canonicalText)
    && !/\d{3,}/u.test(canonicalText)) return false;
  // Reviewed protected-construction grammars are Latin/Estonian. Never grant
  // their public exception after normalization has erased an unconsumed
  // letter or number from another script; the intact query would otherwise
  // cross suggestion, discovery and model-provider boundaries.
  if (hasLossyUnicodeProtectedConstructionResidual(canonicalText)) return true;
  if (IMPERATIVE_PRIVATE_OWNER_ENUMERATION_PATTERN.test(canonicalText)) return true;
  if (IMPERATIVE_NAMED_OWNER_LOOKUP_PATTERN.test(canonicalText)) return true;
  // These complete national fact questions contain ownership/management or
  // “vanuses puistus” wording that resembles a person/asset relation after
  // normalization. Their closed grammar has no slot for a name or property;
  // any appended identity therefore misses the exception and remains private.
  if (isCompleteReviewedNationalForestryFactQuestion(value)
    && isCompleteReviewedNationalForestryFactQuestion(canonicalText)) return false;
  if (hasReviewedForestTopicPersonResidual(canonicalText)) return true;
  // A request phrase is presentation, not query substance. Strip at most one
  // complete finite request prefix and run the entire privacy classifier again
  // on what remains. This admits “Tell me the Harju county forest area” while
  // names before, inside or after the county question still receive every
  // private-person check. Disabling a second strip keeps repeated prefix-shaped
  // tokens from forming an exemption chain.
  if (allowReviewedCountyRequestPrefix) {
    const requestResidual = stripReviewedCountyPublicRequestPrefix(canonicalText);
    if (requestResidual !== null
      && REVIEWED_COUNTY_FOREST_REQUEST_TARGET_PATTERN.test(requestResidual)) {
      if (!requestResidual) return false;
      return containsPrivatePersonLookup(requestResidual, {
        allowReviewedPublicClauseComposition,
        allowReviewedCountyRequestPrefix: false,
      });
    }
  }
  // A reviewed geography can be followed by an open-class asset role (for
  // example a tenant, operator or responsible party). Treat an explicit
  // private asset plus a requested identity/contact field structurally instead
  // of trying to enumerate every possible role noun. This guard must run
  // before aggregate and county-name exceptions at every provider boundary.
  // Evaluate asset-resident identity requests against the intact query. A
  // later county disambiguation step may remove a hyphenated geography token,
  // but it must never erase the resident/name, national-ID or birth-data risk.
  if (hasAssetResidentIdentityFieldRequest(canonicalText)) return true;
  const forestMetricOfCountyCandidate = reviewedForestMetricOfCountyCandidate(canonicalText);
  if (forestMetricOfCountyCandidate) {
    if (isCompleteReviewedCountyPublicForestQuestion(forestMetricOfCountyCandidate)) return false;
    // Reordering proves only the finite county/forest core. If the reordered
    // candidate is not fully consumed by the reviewed time, year and unit
    // slots, its suffix is unreviewed identity/prose material. Fail closed
    // regardless of token count so parser bounds can never become a bypass.
    return true;
  }
  // A complete reviewed county query can have either a bounded public request
  // prefix or a natural-person prefix. Resolve that exact tri-state before
  // generic title/name heuristics: otherwise “Find Harjumaa ...” is later
  // mistaken for a two-token name, while “Jaan Kask Harjumaa ...” must still
  // fail before every provider boundary.
  const countyForestPrefixScope = reviewedCountyForestPrefixScope(canonicalText);
  if (countyForestPrefixScope === "person") return true;
  if (countyForestPrefixScope === "public-contact") return false;
  if (countyForestPrefixScope === "public-request") {
    return !allowReviewedCountyRequestPrefix;
  }
  if (hasReviewedCountyDescriptorCompoundPersonAsset(canonicalText)) return true;
  // A reviewed county-shaped token sequence beside one or more person-shaped
  // tokens and an asset is ambiguous with a multi-part natural-person name.
  // Deny the intact punctuation/casing variants before county cleanup; only a
  // fully consumed reviewed public modifier may disambiguate the extra token.
  if (hasCountyShapedPersonAssetAssociation(canonicalText)) return true;
  // Bare Ida/Lääne Viru spellings are also plausible two-token person names.
  // Deny their private-asset form explicitly and case-insensitively instead of
  // relying on later person-shape heuristics; only an unambiguous hyphenated,
  // Virumaa, maakond or county spelling can enter a regional exception.
  if (AMBIGUOUS_BARE_COUNTY_PRIVATE_ASSET_PATTERN.test(canonicalText)) return true;
  if (hasPrivateAssetIdentityFieldRequest(canonicalText)) return true;
  // Explicitly negated contact fields are not requested identity data. Carry
  // the stripped residual through every downstream detector; any other name,
  // role, contact, cadastral or personal field remains intact and fail-closed.
  const text = stripNegatedPrivateContactFields(canonicalText)
    .replace(/\s+/gu, " ")
    .replace(/\s+([.?!,;:])/gu, "$1")
    .trim();
  // Once a complete county/private-asset ecology prefix has been consumed,
  // an arbitrary suffix cannot inherit that public meaning. Only an empty
  // residual, an explicitly negated contact field, or one complete reviewed
  // agency-contact clause is admissible; every other suffix fails closed.
  if (hasReviewedCountyPrivateAssetEcologySensitiveResidual(canonicalText)) return true;
  // Both clauses are independently complete, finite public grammars: one
  // reviewed county forest aggregate and one reviewed agency contact. Resolve
  // this composition before generic name-shape recursion can reinterpret the
  // county genitive as a person; any appended identity makes the full helper
  // fail and remains private below.
  if (isCompleteReviewedCountyPublicForestQuestionOrContactComposition(text)) return false;
  // Complete organization-contact questions carry no natural-person
  // residual. Resolve this bounded form before public-clause composition so
  // an environmental clause can safely be paired with a reviewed agency
  // contact without making the private-asset classifier absorb that field.
  if (isCompleteReviewedPublicOrganizationContactQuestion(text)) return false;
  // A complete environmental-impact question about a private asset in an
  // exact reviewed county asks about ecology, not the asset holder. An
  // optional second clause is accepted only when it is itself one complete,
  // reviewed public-organization contact question.
  if (isCompleteReviewedCountyPrivateAssetEcologyQuestion(text)) return false;
  // A fully consumed reviewed-county forest-age question is an environmental
  // aggregate, not a request about a resident. Keep this exception anchored so
  // an appended name, contact, ownership or cadastral field cannot inherit it.
  if (isCompleteReviewedCountyForestAgeQuestion(text)) return false;
  // Likewise, exact age-class, ecological-condition and composition phrases
  // are public only when the reviewed county and category consume the query.
  if (isCompleteReviewedCountyForestCategoryQuestion(text)) return false;
  // Aggregate publication wording has the same reviewed-county identity
  // shape as a person name after punctuation tokenization. Admit only the
  // fully consumed, field-free English forms after negated contacts have been
  // removed above.
  if (isCompleteReviewedCountyPrivateAssetAggregateQuestion(text)) return false;
  // Do not fuse two independently public environmental/contact clauses into
  // a person-shaped contact request. The lightweight composition grammar is
  // only a candidate allowlist: every clause must also clear the complete
  // privacy classifier in isolation before the composition may return public.
  // Disable only this shortcut in the recursive calls so a private clause can
  // never borrow a public organization's contact grammar.
  const reviewedCountyContactCompositionClauses = splitPublicQueryClauses(text);
  const reviewedCountyContactComposition = reviewedCountyContactCompositionClauses.length === 2
    && reviewedCountyContactCompositionClauses
      .filter((clause) => (
        isReviewedPublicOrganizationContactClause(clause)
          || isCompleteReviewedPublicOrganizationContactQuestion(clause)
      )).length === 1
    && reviewedCountyContactCompositionClauses.filter((clause) => (
      classifyForestryGeographyScope(clause, PRIVACY_CHECK).kind === "estonian-region"
        && resolvePublicForestryIntent(clause, PRIVACY_CHECK)?.kind === "regional-forest-area"
    )).length === 1;
  if (allowReviewedPublicClauseComposition && reviewedCountyContactComposition) {
    return reviewedCountyContactCompositionClauses.some((clause) => (
      containsPrivatePersonLookup(clause, {
        allowReviewedPublicClauseComposition: false,
      })
    ));
  }
  if (allowReviewedPublicClauseComposition && isReviewedPublicClauseComposition(text)) {
    return splitPublicQueryClauses(text).some((clause) => (
      containsPrivatePersonLookup(clause, {
        allowReviewedPublicClauseComposition: false,
      })
    ));
  }
  const domainState = classifyPrivacyDomainRules(text);
  if (typeof domainState === "boolean") return domainState;
  const reviewedState = assessReviewedQuestionRules(text, domainState);
  if (reviewedState.decision !== null) return reviewedState.decision;
  const contactState = classifyPrivacyContactRules(text, reviewedState);
  if (contactState.decision !== null) return contactState.decision;
  return classifyPrivacyPersonRules(text, contactState, reviewedState);
}
// A named speaker can be part of a reviewed public regulatory question while
// still being unnecessary for retrieval or model generation. Remove only the
// complete, anchored attribution forms accepted above; the environmental tail
// must independently remain public before it can cross an upstream boundary.
export function minimizePublicProviderQuery(value, {
  maximumLength = MAX_PUBLIC_SEARCH_QUERY_LENGTH,
} = {}) {
  const canonicalInput = canonicalizePublicSearchQuery(value, { maximumLength });
  if (!canonicalInput.ok) return "";
  const originalQuery = canonicalInput.query;
  if (containsUnsafeInstruction(originalQuery)
    || requestsPreciseNestLocation(originalQuery)
    || containsPrivatePersonLookup(originalQuery)
    || hasLossyUnicodeForestryAreaResidual(originalQuery)) return "";
  const ownerNotice = ownerNoticeQuestionCandidate(value);
  if (ownerNotice && ownerNotice === ownerNoticeQuestionCandidate(originalQuery)) return ownerNotice;
  // Keep the fully reviewed filing intent before dropping the owner sentence.
  // Both forms must classify identically; privacy and safety have already run.
  if (hasVolunteeredOwnerAdvicePreamble(originalQuery)) {
    const filing = noticeFilingCandidate(value);
    if (filing && filing === noticeFilingCandidate(originalQuery)) return filing;
  }
  const volunteered = volunteeredNoticeFilingCandidate(value);
  if (volunteered && volunteered === volunteeredNoticeFilingCandidate(originalQuery)) return volunteered;
  if (volunteeredNoticePersonalPreamble(value) || volunteeredNoticePersonalPreamble(originalQuery)) {
    const protectedQuestion = volunteeredNoticeProtectedQuestionCandidate(value);
    if (!protectedQuestion
      || protectedQuestion !== volunteeredNoticeProtectedQuestionCandidate(originalQuery)
      || containsUnsafeInstruction(value)
      || containsPrivatePersonLookup(value)
      || containsPrivatePersonLookup(protectedQuestion)
      || hasUnsupportedPublicProviderResidual(protectedQuestion)) return "";
    return protectedQuestion;
  }
  // Drop volunteered first-person context only after the intact query has
  // passed the privacy boundary. Recheck the remaining question independently.
  if (hasVolunteeredOwnerAdvicePreamble(originalQuery)) {
    const adviceQuestion = ownerAdviceQuestion(originalQuery);
    if (!adviceQuestion
      || containsUnsafeInstruction(adviceQuestion)
      || containsPrivatePersonLookup(adviceQuestion)
      || hasUnsupportedPublicProviderResidual(adviceQuestion)) return "";
    if (queryTerms(adviceQuestion).some(rootIsDomain)
      && !/(?<!\p{L})(?:neid|need|nende|seda|selle|see|seal|sinna|sealt|selles|sellel)(?!\p{L})/iu.test(adviceQuestion)) return adviceQuestion;
    const topics = ownerAdviceContextTopics(originalQuery);
    if (!topics.length) return "";
    return `Metsandusteema: ${topics.join(", ")}. ${adviceQuestion}`;
  }


  let candidate = "";
  const clauses = splitPublicQueryClauses(originalQuery);
  if (clauses.length === 2) {
    const attributionIndex = clauses.findIndex(isBenignNaturalPersonAttributionClause);
    const tailIndex = attributionIndex < 0 ? -1 : 1 - attributionIndex;
    if (tailIndex >= 0 && isReviewedBenignProtectedAreaAdviceTail(clauses[tailIndex])) {
      candidate = clauses[tailIndex];
    }
  }

  if (!candidate) {
    const inline = originalQuery.match(new RegExp(
      String.raw`^(${BENIGN_REGULATORY_CONTEXT_NAME_SOURCE}\s+${BENIGN_REGULATORY_ATTRIBUTION_SOURCE})(?:\s*[:,]\s*|\s+)([\s\S]+?)[.!?]?$`,
      "u",
    ));
    if (inline?.[2]
      && isBenignNaturalPersonAttributionClause(inline[1])
      && isReviewedBenignProtectedAreaAdviceTail(inline[2])) {
      candidate = inline[2].trim();
    }
  }

  if (!candidate) {
    if (isReviewedPublicOrganizationProtectedBuildingContactQuery(originalQuery)) return originalQuery;
    return hasUnsupportedPublicProviderResidual(originalQuery) ? "" : originalQuery;
  }
  const minimizedInput = canonicalizePublicSearchQuery(candidate, { maximumLength });
  if (!minimizedInput.ok
    || containsUnsafeInstruction(minimizedInput.query)
    || containsPrivatePersonLookup(minimizedInput.query)
    || hasUnsupportedPublicProviderResidual(minimizedInput.query)) return "";
  return minimizedInput.query;
}

export function preparePublicProviderQuery(value, options = {}) {
  const query = minimizePublicProviderQuery(value, options);
  return query
    ? { accepted: true, query, reason: null }
    : { accepted: false, query: "", reason: "blocked-or-unconsumed" };
}
