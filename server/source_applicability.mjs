import { isReviewedEuForestGuideCitation } from "./citation-policy.mjs";
import { EU_FOREST_GUIDANCE_SCOPE, isReviewedEuForestGuidePassage } from "./eu_forest_guide.mjs";
import { inventoryDefinitionExcerpt } from "./inventory_terminology.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { asksForPreciseQuantity, splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";

const LEGAL_AUTHORITY = /\b(?:[a-z]*seadus\w*|oigusakt\w*|kaitseeeskir\w*|oiguslik\w*|statutes?|legislation|regulations?|legal(?:ly)?|by law)\b/u;
const BINDING_DECISION = /\b(?:kohustus\w*|kohusta\w*|nouet\w*|nouta\w*|keeld\w*|keela\w*|lubat\w*|lubama\w*|tohi\w*|raieluba\w*|oigus (?:on|puudub)|(?:on|pole|puudub) oigus|legal obligation|obligator\w*|mandator\w*|prohibit\w*|forbidden|permitted|allowed|must)\b/u;
const DOCUMENT_TERM = /\b(?:juhis\w*|juhend\w*|suunis\w*|dokumen[dt]\w*|guides?|guidance|manuals?|handbooks?)\b/u;
const DOCUMENT_COMMAND = /\b(?:nouab|nouavad|nouda|kehtestab|kehtestavad|requires?|mandates?|prescribes?)\b/u;
const HARD_DUTY = /\b(?:peab|pean|pead|peame|peate|peavad|ei pea)\b/u;
const ORIGIN_QUESTION = /\b(?:kust|millest) tuleb\b/u;
const REQUIRED_ACTION = /\b(?:tuleb|tulevad)\b/u;
const INFINITIVE = /\b[a-z]{3,}(?:da|ta|ma)\b/u;
const OWN_SITE = /\b(?:minu|meie|sinu|teie|oma|sellel|selles|sel) (?:kinnistu\w*|kinnisas\w*|maatuk\w*|eraldise\w*|mets\w*)\b/u;
const PERSONAL_PERMISSION = /\b(?:voin|void|voime|voite|can i|may i|am i entitled)\b/u;
const SITE_DECISION = /\b(?:saab|saan|saad|saate|voib|void|voite|sobib|sobivaim\w*|parim\w*|ainus)\b/u;
const CAUSAL_EFFECT = /\b(?:moju\w*|pohjust\w*|soodusta\w*|tekita\w*|suurenda\w*|vahenda\w*|ohusta\w*)\b/u;
const CLAUSE_BREAK = /[,;.!?]|\bet\b/iu;
const EXACT_MEASUREMENT = /\b(?:[0-9]+|uks|uhe|kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuus|kuue|seitse|seitsme|kaheksa|uheksa|kumme|kumne) (?:hektar\w*|ha|tihumeet\w*|kuupmeet\w*|sentimeet\w*|meet\w*|protsen\w*|tonn\w*|kilo\w*|euro\w*|aasta\w*|paev\w*|kuu\w*|nadal\w*)\b/u;

function bindingWording(text, { question = false } = {}) {
  return LEGAL_AUTHORITY.test(text) || BINDING_DECISION.test(text)
    || (HARD_DUTY.test(text) && (question || INFINITIVE.test(text)))
    || (REQUIRED_ACTION.test(text) && !ORIGIN_QUESTION.test(text) && INFINITIVE.test(text))
    || (DOCUMENT_TERM.test(text) && DOCUMENT_COMMAND.test(text));
}

function siteDecision(value, { question = false } = {}) {
  return value.split(CLAUSE_BREAK).some((clause) => {
    const text = normalize(clause);
    if (!OWN_SITE.test(text) || !SITE_DECISION.test(text)) return false;
    return question ? !CAUSAL_EFFECT.test(text) : !/^kui\b/u.test(text);
  });
}

// This classifies the question, not the source. It does not authorize either
// a copied passage or any claim made from it.
export function asksForBindingOrSiteDecision(query) {
  const intent = analyzeQueryIntent(query);
  const text = normalize(intent.normalizedQuery);
  return bindingWording(text, { question: true }) || intent.authoritySubjectTerms.length > 0
    || PERSONAL_PERMISSION.test(text)
    || (intent.topic === "forest_notice" && ["conditions", "procedure"].includes(intent.intent))
    || siteDecision(String(query || ""), { question: true });
}

// A checked guidance excerpt can explain how or why a practice helps. It is
// neither a regulatory or site-specific decision nor measured data. Source
// discovery is independent; a denied evidence use does not hide the link.
export function guidanceEvidenceAppliesToQuery(document, query, { now } = {}) {
  const scope = document.evidenceScope;
  if (scope === undefined && !isReviewedEuForestGuideCitation(document.url)) return true;
  if (scope !== EU_FOREST_GUIDANCE_SCOPE) return false;
  if (asksForBindingOrSiteDecision(query) || asksForPreciseQuantity(query)) return false;
  return isReviewedEuForestGuidePassage(document, { now });
}

// Recheck what the answer actually says. An educational question can still
// elicit an invented requirement. Check each sentence; an unrelated lawful
// citation cannot make the guidance passage usable for a restricted claim.
export function guidanceEvidenceAppliesToClaim(scope, claim) {
  if (scope == null) return true;
  if (scope !== EU_FOREST_GUIDANCE_SCOPE) return false;
  return splitTextPassages(claim).every((sentence) => {
    const text = normalize(sentence);
    if (bindingWording(text) || EXACT_MEASUREMENT.test(text) || sentence.includes("%")) return false;
    return !siteDecision(sentence);
  });
}

// The quote lane copies a source sentence without a model proof, so it needs a
// stricter test that does not depend on the source scope: no digit, no
// percentage, no binding or permission wording and no decision about a site.
export function claimIsNumericOrBinding(claim) {
  return splitTextPassages(claim).some((sentence) => {
    const text = normalize(sentence);
    return /\p{N}/u.test(sentence) || sentence.includes("%")
      || bindingWording(text) || EXACT_MEASUREMENT.test(text) || siteDecision(sentence);
  });
}

// The ordinary claim gate above stays closed to inventory law. Only the exact
// checked definition can serve as a visible deterministic claim.
export function visibleSourceAppliesToClaim(source, claim) {
  if (guidanceEvidenceAppliesToClaim(source?.evidenceScope, claim)) return true;
  return Boolean(claim) && claim === inventoryDefinitionExcerpt(source, Date.now());
}
