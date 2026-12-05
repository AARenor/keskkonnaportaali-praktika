import { hasCompleteSentenceEnding } from "./search_evidence.mjs";
import { forestEvidenceIntent, normalize } from "./search_query_terms.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { relationshipClaimHasPassageWitness } from "./proposition-grounding.mjs";
import { guidanceEvidenceAppliesToClaim } from "./source_applicability.mjs";
import {
  MAX_REVIEW_TRACE_HITS,
  reviewRejectionShape,
  reviewTextShape,
  reviewTraceState,
} from "./llm_validation_state.mjs";
export function validCitations(values, sourceCount) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(Number)
    .filter((citation) => Number.isInteger(citation) && citation >= 1 && citation <= sourceCount))];
}

function canonicalNumber(value) {
  return String(value)
    .replace(/[\s\u00A0]/gu, "")
    .replace(",", ".")
    .replace(/^0+(?=\d)/u, "");
}

export function numberOccurrences(value) {
  const text = String(value || "").normalize("NFKC").toLocaleLowerCase("et");
  const numberPattern = /(?<![\p{L}\p{N}])(\d{1,3}(?:[\s\u00A0]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?![\p{L}\p{N}])/gu;
  return [...text.matchAll(numberPattern)].map((match) => {
    const tail = text.slice((match.index || 0) + match[0].length, (match.index || 0) + match[0].length + 42);
    const units = new Set();
    if (/^[\s.]*(?:%|protsent)/u.test(tail)) units.add("percent");
    if (/^[\s.]*(?:(?:miljon(?:it|i)?|tuhat)\s*)?(?:ha\b|hektar)/u.test(tail)) units.add("area");
    if (/^[\s.]*(?:miljon(?:it|i)?\s*)?(?:tm\b|tihumeet|m[³3]\b|kuupmeet)/u.test(tail)) units.add("volume");
    if (/^[\s.]*(?:miljon(?:it|i)?\s*)?(?:t\b|tonn|kg\b|kilogramm|g\b|gramm)/u.test(tail)) units.add("mass");
    if (/^[\s.]*(?:miljon(?:it|i)?)/u.test(tail)) units.add("million");
    if (/^[\s.]*(?:tuhat|tuhande)/u.test(tail)) units.add("thousand");
    if (/^[\s.]*(?:aasta|aastal|aastat|aastane)/u.test(tail)) units.add("year");
    return {
      number: canonicalNumber(match[1]),
      units,
      index: match.index || 0,
      end: (match.index || 0) + match[0].length,
    };
  });
}

export function protectedDirectIntro(draft, query, sourceCount) {
  const answerIntent = forestEvidenceIntent(query);
  const requestedYears = new Set(
    (String(query || "").match(/\b(?:19|20)\d{2}\b/gu) || []).map(canonicalNumber),
  );
  if (!requestedYears.size && answerIntent?.kind !== "forest-area") return null;

  const intro = String(draft.answer?.intro || "").trim();
  const occurrences = numberOccurrences(intro);
  const containsRequestedYear = !requestedYears.size
    || occurrences.some(({ number }) => requestedYears.has(number));
  const containsMeasuredValue = occurrences.some(({ number, units }) => (
    !requestedYears.has(number)
      && units.size > 0
      && !units.has("year")
  ));
  const citations = validCitations(draft.answer?.introCitations, sourceCount);
  return containsRequestedYear && containsMeasuredValue && citations.length && hasCompleteSentenceEnding(intro)
    ? { intro, citations }
    : null;
}

// Laws spell small counts out ("vähemalt viis tihumeetrit", "üle viie hektari").
// The binder reads digits only, so both the claim and the evidence read a
// spelled count as its digit. Only when a unit or count word follows: "ta viis
// puidu ära" is a verb, "kuus" is also "in a month" and "üks" an article.
const SPELLED_COUNTS = new Map([
  ["kaks", "2"], ["kahe", "2"], ["kolm", "3"], ["kolme", "3"], ["neli", "4"], ["nelja", "4"],
  ["viis", "5"], ["viie", "5"], ["kuue", "6"], ["seitse", "7"], ["seitsme", "7"],
  ["kaheksa", "8"], ["üheksa", "9"], ["kümme", "10"], ["kümne", "10"],
]);
const SPELLED_COUNT_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[...SPELLED_COUNTS.keys()].join("|")})(?=\\s+(?:tihumeet|kuupmeet|hektar|sentimeet|kilomeet|meet|aasta|päev|nädal|kuu(?:d|ks|l|ni)?(?![\\p{L}])|protsen|korda|tund|minut|ha(?![\\p{L}])|tm(?![\\p{L}])|cm(?![\\p{L}])|km(?![\\p{L}])|m(?![\\p{L}])))`,
  "giu",
);
// A count without a following unit is unambiguous in "täpselt N korraga".
// Keep this extension local to that construction, where "viis" cannot be a verb.
const SPELLED_BATCH_COUNT_PATTERN = /(?<![\p{L}\p{N}])(täpselt[ \t]+)(\p{L}+)(?=[ \t]+korraga(?![\p{L}\p{N}]))/giu;

export function spelledCountsAsDigits(value) {
  return String(value || "").normalize("NFKC")
    .replace(SPELLED_COUNT_PATTERN, (word) => SPELLED_COUNTS.get(word.toLocaleLowerCase("et")) || word)
    .replace(SPELLED_BATCH_COUNT_PATTERN, (text, prefix, word) => {
      const count = word.toLocaleLowerCase("et");
      const digits = count === "sada" || count === "saja" ? "100" : SPELLED_COUNTS.get(count);
      return digits ? `${prefix}${digits}` : text;
    });
}

function sourceEvidence(evidencePack, citations, query = "", validationContext) {
  const allowed = new Set(citations);
  const cacheKey = `${[...allowed].sort((left, right) => left - right).join(",")}\0${query}`;
  if (validationContext?.evidenceCache?.has(cacheKey)) {
    return validationContext.evidenceCache.get(cacheKey);
  }
  const evidence = evidencePack.entries
    .filter((source) => allowed.has(Number(source.citation)))
    // Citation metadata helps users identify a source, but it is not factual
    // evidence. Validate generated claims only against the bounded body that
    // was selected for the model.
    .map((source) => source.content)
    .filter(Boolean)
    .map(spelledCountsAsDigits)
    .join("\n");
  validationContext?.evidenceCache?.set(cacheKey, evidence);
  return evidence;
}

const CLAIM_STOPWORDS = new Set([
  "aga", "ei", "et", "ja", "kas", "kui", "mida", "mis", "ning", "on", "oma", "see", "seda", "selle",
  "siis", "või", "saab", "tuleb", "põhjal", "järgi", "kohta", "kuni", "läbi", "ning", "ehk", "ole", "seega", "nii",
  "the", "and", "but", "because", "although", "with", "from", "into", "for", "that", "this", "there",
]);

const MAX_NUMERIC_OCCURRENCES_PER_FIELD = 24;
const MAX_NUMERIC_OCCURRENCES_PER_EVIDENCE = 96;
const MAX_NUMERIC_OCCURRENCES_PER_ANSWER = 48;
const MAX_NUMERIC_EVIDENCE_PASSAGES = 256;
const MAX_NUMERIC_BINDING_WORK = 768;
const MAX_SEMANTIC_UNITS_PER_FIELD = 24;
const MAX_SEMANTIC_UNITS_PER_ANSWER = 48;
const MAX_SEMANTIC_BINDING_WORK = 768;
const MAX_CITATION_BINDING_PROBES = 64;

function groundingWorkloadError() {
  const error = new Error("LLM grounding workload exceeds the validation limit");
  error.code = "LLM_GROUNDING_WORK_LIMIT";
  return error;
}
export function assertAnswerNumericWorkload(fields) {
  let answerOccurrences = 0;
  for (const field of fields) {
    const fieldOccurrences = numberOccurrences(field).length;
    if (fieldOccurrences > MAX_NUMERIC_OCCURRENCES_PER_FIELD) throw groundingWorkloadError();
    answerOccurrences += fieldOccurrences;
    if (answerOccurrences > MAX_NUMERIC_OCCURRENCES_PER_ANSWER) throw groundingWorkloadError();
  }
}

export function groundingValidationContext(evidencePack) {
  let scopedCitations;
  for (const entry of evidencePack.entries) {
    if (!entry.evidence_scope) continue;
    scopedCitations ??= new Map();
    scopedCitations.set(entry.citation, entry.evidence_scope);
  }
  return {
    evidencePack,
    scopedCitations,
    evidenceCache: new Map(),
    citationSupportCache: new Map(),
    citationBindingProbes: 0,
    numericClaims: 0,
    numericWork: 0,
    semanticClaims: 0,
    semanticWork: 0,
  };
}

function numericWorkloadWithinLimit(claimCount, evidenceCount) {
  return claimCount <= MAX_NUMERIC_OCCURRENCES_PER_FIELD
    && evidenceCount <= MAX_NUMERIC_OCCURRENCES_PER_EVIDENCE
    && claimCount * Math.max(1, evidenceCount) <= MAX_NUMERIC_BINDING_WORK;
}

function consumeGroundingWork(context, claimCount, evidenceCount, passageCount, semanticUnits) {
  if (passageCount > MAX_NUMERIC_EVIDENCE_PASSAGES
    || semanticUnits > MAX_SEMANTIC_UNITS_PER_FIELD) throw groundingWorkloadError();
  if (claimCount) {
    if (!numericWorkloadWithinLimit(claimCount, evidenceCount)) throw groundingWorkloadError();
    context.numericClaims += claimCount;
    context.numericWork += claimCount * Math.max(1, evidenceCount) + passageCount;
    if (context.numericClaims > MAX_NUMERIC_OCCURRENCES_PER_ANSWER
      || context.numericWork > MAX_NUMERIC_BINDING_WORK) throw groundingWorkloadError();
  }
  context.semanticClaims = Number(context.semanticClaims || 0) + semanticUnits;
  context.semanticWork = Number(context.semanticWork || 0)
    + semanticUnits * Math.max(1, passageCount);
  if (context.semanticClaims > MAX_SEMANTIC_UNITS_PER_ANSWER
    || context.semanticWork > MAX_SEMANTIC_BINDING_WORK) throw groundingWorkloadError();
}

export function claimTokens(value) {
  return (String(value || "").normalize("NFKC").toLocaleLowerCase("et").match(/[a-zõäöüšž]+/giu) || [])
    .filter((token) => token.length >= 3 && !CLAIM_STOPWORDS.has(token))
    .map((token) => {
      for (const suffix of ["mine", "mise", "mist", "tele", "dele", "test", "dest", "tega", "dega", "st", "lt", "le", "ga", "ks", "d", "t", "s"]) {
        if (token.endsWith(suffix) && token.length - suffix.length >= 4) return token.slice(0, -suffix.length);
      }
      return token;
    });
}

export function tokensShareStem(left, right) {
  if (left === right) return true;
  if (left.length < 6 || right.length < 6) return false;
  const prefixLength = Math.min(8, left.length - 1, right.length - 1);
  return prefixLength >= 6 && left.slice(0, prefixLength) === right.slice(0, prefixLength);
}

const REVIEWED_QUALITATIVE_STEM_GROUPS = [
  ["uuendati", "uuendamine", "metsauuendus", "uuendatud"],
  ["mõjutab", "mõju"],
  ["majandamine", "majandatakse"],
].map((forms) => new Set(forms.flatMap((form) => claimTokens(form))));
const REVIEWED_QUALITATIVE_STEM_FORMS = new Map(
  REVIEWED_QUALITATIVE_STEM_GROUPS.flatMap((group) => [...group].map((token) => [token, group])),
);

function qualitativeTokensShareStem(left, right) {
  if (tokensShareStem(left, right)) return true;
  const group = REVIEWED_QUALITATIVE_STEM_FORMS.get(left) || REVIEWED_QUALITATIVE_STEM_FORMS.get(right);
  return Boolean(group && group.has(left) && group.has(right));
}

const ENGLISH_MODAL_AUXILIARY_SOURCE = "(?:is|are|was|were)";
const ENGLISH_MODAL_ADVERB_SOURCE = "(?:currently|presently|now|necessarily|explicitly|expressly|legally|strictly|temporarily|generally|normally|usually|fully)";
const ENGLISH_MODAL_ACTION_ADVERB_SOURCE = "(?:also|carefully|currently|directly|freely|generally|legally|normally|only|potentially|reasonably|safely|still|temporarily|usually)";
const ENGLISH_MODAL_BASE_VERB_SOURCE = "(?:access|affect|apply|be|become|bike|build|burn|calculate|camp|cause|change|collect|come|compare|comply|contain|continue|cover|cut|cycle|damage|decrease|decline|dig|discharge|dispose|download|drill|drive|emit|enter|estimate|exceed|fall|fell|find|fish|forage|gather|generate|get|give|go|grow|handle|harm|have|hold|hunt|impact|improve|include|increase|indicate|leave|lease|light|log|make|manage|mean|measure|meet|monitor|move|operate|own|park|pick|pollute|preserve|produce|protect|reach|recycle|reduce|release|remain|remove|rent|repair|report|request|restore|reuse|rise|search|seem|show|stay|store|submit|support|swim|take|test|transport|treat|use|view|visit|walk)";
const ENGLISH_MODAL_USAGE_SUFFIX_SOURCE = `\\s+(?:${ENGLISH_MODAL_ACTION_ADVERB_SOURCE}\\s+){0,2}${ENGLISH_MODAL_BASE_VERB_SOURCE}\\b`;

function hasEnglishModalAuxiliary(text, auxiliary) {
  return new RegExp(`\\b${auxiliary}${ENGLISH_MODAL_USAGE_SUFFIX_SOURCE}`, "iu").test(text);
}

function englishNegatedModalPattern(marker, flags = "u") {
  const gap = `(?:\\s+${ENGLISH_MODAL_ADVERB_SOURCE}){0,2}`;
  return new RegExp(
    `\\b(?:${ENGLISH_MODAL_AUXILIARY_SOURCE}n['’]t${gap}|${ENGLISH_MODAL_AUXILIARY_SOURCE}${gap}\\s+not${gap}|${ENGLISH_MODAL_AUXILIARY_SOURCE}${gap}\\s+no\\s+longer${gap}|not${gap})\\s+(?:${marker})\\b`,
    flags,
  );
}

function sentencePolarity(value) {
  const text = String(value || "").toLocaleLowerCase("et");
  const englishCan = hasEnglishModalAuxiliary(text, "can");
  const englishMay = hasEnglishModalAuxiliary(text, "may");
  const englishNegatedMarker = (marker) => englishNegatedModalPattern(marker).test(text);
  const negatedAllowed = englishNegatedMarker("allowed|permitted|authorized|authorised|lawful");
  const negatedPossible = englishNegatedMarker("possible");
  const negatedForbidden = /\b(?:ei\s+ole|pole)\b[^.!?;]{0,100}\b(?:keelat\w*|lubamatu\w*)\b/u.test(text)
    || /\b(?:keelat\w*|lubamatu\w*)\b[^.!?;]{0,40}\b(?:ei\s+ole|pole)\b/u.test(text)
    || englishNegatedMarker("forbidden|prohibited|disallowed|unauthorized|unauthorised|unlawful")
    || /\b(?:keeld\s+puudub|keeldu\s+(?:ei\s+ole|pole))\b/u.test(text)
    || /\b(?:there\s+is\s+no|no)\s+(?:ban|prohibition)\b/u.test(text);
  const negatedImpossible = /\b(?:ei\s+ole|pole)\b[^.!?;]{0,100}\b(?:võimatu\w*|välistat\w*)\b/u.test(text)
    || /\b(?:võimatu\w*|välistat\w*)\b[^.!?;]{0,40}\b(?:ei\s+ole|pole)\b/u.test(text)
    || /\bnot\s+(?:impossible|excluded)\b/u.test(text)
    || englishNegatedMarker("impossible|excluded");
  const impossible = negatedPossible || (!negatedImpossible && (/\b(?:võimatu\w*|välistat\w*|impossible)\b/u.test(text)
    || /\bei\s+saa\b/u.test(text)
    || /\b(?:ei\s+ole|pole)\b[^.!?;]{0,100}\bvõimalik\w*\b/u.test(text)
    || /\b(?:cannot|can['’]t)\b/u.test(text)));
  const noRight = /(?<!\p{L})(?:õigus\s+puudub|puudub\s+õigus|ei\s+ole\s+(?:õigust|luba)|(?:õigust|luba)\s+(?:ei\s+ole|pole)|luba\s+puudub|puudub\s+luba)(?!\p{L})/u.test(text)
    || /\b(?:no\s+(?:right|permission)|without\s+(?:a\s+)?(?:right|permission))\b/u.test(text);
  const forbidden = noRight || negatedAllowed || (!negatedForbidden && (/\b(?:keelat\w*|lubamatu\w*|forbidden|prohibited|disallowed|unauthorized|unauthorised|unlawful)\b/u.test(text)
    || /\bei\s+(?:tohi|või)\b/u.test(text)
    || /\b(?:ei\s+ole|pole)\b[^.!?;]{0,100}\blubat\w*\b/u.test(text)
    || /\b(?:may\s+not|must\s+not)\b/u.test(text)));
  const epistemicNegation = /\bei\s+pruugi\b/u.test(text);
  const depletionSaab = /\bsaab\s+(?:(?:peagi|lähiajal)\s+)?otsa\b/u.test(text);
  const possible = !impossible && (negatedImpossible || /(?:\b(?:võimalik\w*|possible)\b)/u.test(text)
    || englishCan
    || (!depletionSaab && /\bsaab\b/u.test(text)));
  return {
    negated: !epistemicNegation && /\b(?:ei|ega|pole|mitte|puudub|puuduvad|ilma)\b/u.test(text),
    allowed: !forbidden && (negatedForbidden
      || englishMay
      || /(?:\b(?:lubat\w*|tohib|võib|allowed|permitted|authorized|authorised|lawful|õigustat\w*)\b|\b(?:on|oli|oleks|jääb)\s+(?:õigus|luba)\b|\b(?:has|have|had)\s+permission\b)/u.test(text)),
    forbidden,
    possible,
    impossible,
    increasing: /\b(?:kasvab|kasvas|kasvanud|suureneb|suurenes|suurenenud|tõuseb|tõusis|tõusnud)\b/u.test(text),
    decreasing: /\b(?:väheneb|vähenes|vähenenud|langeb|langes|langenud|kahaneb|kahanes|kahanenud)\b/u.test(text),
    stable: /\b(?:stabiil\w*|püsib|püsis|püsinud|püsiv(?:ana|alt)?|muutumat\w*)\b/u.test(text),
    higher: /\b(?:kõrgem|suurem|rohkem|ületab|ületas|ületanud)\b/u.test(text),
    lower: /\b(?:madalam|väiksem|vähem)\b/u.test(text)
      || /\b(?:jääb|jäi|jäänud)\b[^.!?;]{0,80}\balla\b/u.test(text),
  };
}

function sentenceQualities(value) {
  const text = String(value || "").normalize("NFKC").toLocaleLowerCase("et");
  const qualities = {};
  if (/\b(?:unsafe|dangerous|hazardous|ohtlik\w*|ebaturval\w*)\b/u.test(text)) qualities.safety = "unsafe";
  else if (/\b(?:safe|secure|ohutu\w*|turval\w*)\b/u.test(text)) qualities.safety = "safe";
  if (/\b(?:polluted|contaminated|dirty|reostun\w*|reostat\w*|saastun\w*|saastat\w*)\b/u.test(text)) qualities.cleanliness = "polluted";
  else if (/\b(?:clean|unpolluted|puhas\w*|reostamata\w*|saastamata\w*)\b/u.test(text)) qualities.cleanliness = "clean";
  if (/\b(?:closed|suletud\w*)\b/u.test(text)) qualities.access = "closed";
  else if (/\b(?:open|avatud\w*)\b/u.test(text)) qualities.access = "open";
  if (/\b(?:unhealthy|degraded|damaged|ebaterv\w*|kahjustat\w*|halvenen\w*)\b/u.test(text)) qualities.condition = "degraded";
  else if (/\b(?:healthy|intact|terve\w*|heas\s+seisundis)\b/u.test(text)) qualities.condition = "healthy";
  return qualities;
}

function hasSemanticPolarity(polarity) {
  return Boolean(polarity.negated
    || polarity.allowed
    || polarity.forbidden
    || polarity.possible
    || polarity.impossible
    || polarity.increasing
    || polarity.decreasing
    || polarity.stable
    || polarity.higher
    || polarity.lower
    || Object.keys(polarity.qualities || {}).length);
}

function permissionPolarity(polarity) {
  if (polarity.forbidden) return "forbidden";
  if (polarity.allowed) return "allowed";
  return "";
}

// A rejection carries short text for the live diagnostic. The optional review
// trace never copies that text into its record. It uses fixed check codes,
// counts, lengths and hashes. While a shadow re-run is in progress, checks named
// in reviewTraceState.shadowSkippedChecks record a redacted hit instead of
// rejecting, so the trace shows what a loosened rule would let through. Live
// answers are never affected: the shadow result is only logged.

export function checkCodeFromMessage(message) {
  return String(message || "").split("|")[0].replace(/\s*\(.*$/su, "").toLowerCase()
    .replace(/^llm\s+/u, "").replace(/[^a-z]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 80);
}

export function failCheck(error) {
  const check = checkCodeFromMessage(error.message);
  const shadow = reviewTraceState.shadowSkippedChecks;
  if (shadow?.has(check)) {
    shadow.hitCount = (shadow.hitCount || 0) + 1;
    shadow.hits ??= [];
    if (shadow.hits.length < MAX_REVIEW_TRACE_HITS) {
      shadow.hits.push(reviewRejectionShape(check, error, true));
    }
    return;
  }
  throw error;
}

export function reviewTraceEnabled(env = process.env) {
  return env.REVIEW_TRACE === "local"
    && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/u.test(String(env.PUBLIC_ORIGIN || ""));
}

export function rejectionWithText(message, rejectedText = "", evidenceText = "") {
  const error = new Error(message);
  const short = (value) => String(value || "").replace(/\s+/gu, " ").trim().slice(0, 220);
  const claim = short(rejectedText);
  const source = short(evidenceText);
  if (claim) {
    error.rejectedText = claim;
    error.rejectedTextShape = reviewTextShape(rejectedText);
  }
  if (source) {
    error.evidenceText = source;
    error.evidenceTextShape = reviewTextShape(evidenceText);
  }
  return error;
}

function hasOrdinaryNegation(value) {
  const modalMarker = "(?:lubat\\w*|keelat\\w*|lubamatu\\w*|võimalik\\w*|võimatu\\w*|välistat\\w*)";
  const modalNegationGap = String.raw`(?:(?!\b(?:kuid|aga|ja|ning|ent|sest|kuna|kuigi|ehkki|juhul\s+kui|siis\s+kui|enne\s+kui|pärast\s+seda\s+kui|but|and|whereas|while|because|although|though|since|unless|if|when|after|before|yet)\b)[^.!?;,:|/\\~&+<>\p{Pd}\p{Cc}\p{Zl}\p{Zp}])`;
  let text = String(value || "").toLocaleLowerCase("et")
    // Remove complete English modal-negation constructions first. Any other
    // `not`/contraction belongs to an independent factual property and must
    // retain parity with the cited evidence.
    .replace(englishNegatedModalPattern(
      "allowed|permitted|forbidden|prohibited|disallowed|possible|impossible|excluded",
      "gu",
    ), " ")
    .replace(/\b(?:may|must)\s+not\b/gu, " ")
    .replace(/\b(?:cannot|can['’]t)\b/gu, " ")
    .replace(/\b(?:there\s+is\s+no|no)\s+(?:ban|prohibition|right)\b/gu, " ")
    .replace(/\bwithout\s+(?:a\s+)?right\b/gu, " ")
    // Estonian modal negation can surround the action phrase. Remove only
    // the grammatical negator and keep the intervening factual words so an
    // additional `ei`/`mitte` cannot be laundered by the modal marker.
    .replace(new RegExp(`\\b(?:ei\\s+ole|pole)(?=${modalNegationGap}{0,100}\\b${modalMarker}\\b)`, "gu"), " ")
    .replace(new RegExp(`\\b(${modalMarker})(${modalNegationGap}{0,40})\\b(?:ei\\s+ole|pole)\\b`, "gu"), "$1$2")
    .replace(/\b(?:ei\s+(?:tohi|või|saa)|ei\s+pruugi)\b/gu, " ")
    .replace(/(?<!\p{L})(?:keeld\s+puudub|keeldu\s+(?:ei\s+ole|pole)|õigus\s+puudub|puudub\s+õigus|ei\s+ole\s+õigust|õigust\s+(?:ei\s+ole|pole))(?!\p{L})/gu, " ");
  // `not only` is additive rather than a polarity reversal.
  text = text.replace(/\bnot\s+only\b/gu, " ");
  return /(?<!\p{L})(?:ei|ega|pole|mitte|puudub|puuduvad|ilma|not|never|no|without|cannot|can['’]t|(?:is|are|was|were|do|does|did|has|have|had|could|would|should|will|must)n['’]t)(?!\p{L})/u.test(text);
}

function assertPolarityParity(claimSentence, evidenceSentence, label) {
  const claim = sentencePolarity(claimSentence);
  const evidence = sentencePolarity(evidenceSentence);
  claim.qualities = sentenceQualities(claimSentence);
  evidence.qualities = sentenceQualities(evidenceSentence);
  // Feasibility is not legal authorization: `possible` cannot support
  // `allowed`, and `impossible` cannot support `forbidden` (or vice versa).
  const claimPermission = permissionPolarity(claim);
  const evidencePermission = permissionPolarity(evidence);
  const permissionMismatch = Boolean((claimPermission || evidencePermission)
    && claimPermission !== evidencePermission);
  const capabilityMismatch = (claim.impossible && !evidence.impossible)
    || (claim.possible && evidence.impossible);
  // Strip negation consumed by a modal construction, then compare any
  // remaining factual negation. This preserves `ei tohi` ↔ `keelatud` while
  // rejecting `allowed and safe` ↔ `allowed but not safe`.
  const negationMismatch = hasOrdinaryNegation(claimSentence)
    !== hasOrdinaryNegation(evidenceSentence);
  const trendMismatch = (claim.increasing && !evidence.increasing)
    || (claim.decreasing && !evidence.decreasing)
    || (claim.stable && !evidence.stable);
  const qualityMismatch = Object.entries(claim.qualities).some(([axis, state]) => (
    evidence.qualities[axis] !== state
  ));
  if (negationMismatch
    || permissionMismatch
    || capabilityMismatch
    || qualityMismatch
    || trendMismatch
    || (claim.higher && !evidence.higher)
    || (claim.lower && !evidence.lower)) {
    failCheck(rejectionWithText(`LLM ${label} reverses the polarity of cited evidence`, claimSentence, evidenceSentence));
  }
}

function hasModalPolarity(polarity) {
  return Boolean(polarity.allowed || polarity.forbidden || polarity.possible || polarity.impossible);
}

const SEMANTIC_MODAL_PREDICATE_PATTERN = new RegExp(
  String.raw`(?<!\p{L})(?:there\s+is\s+no\s+(?:ban|prohibition)|no\s+(?:ban|prohibition)|ei\s+(?:tohi|või|saa)|pole|puudub|puuduvad|lubat\w*|lubamatu\w*|tohi|tohib|või|võib|keelat\w*|keeld\w*|võimalik\w*|võimatu\w*|välistat\w*|saab|õigus\w*|luba\w*|allowed|permitted|authorized|authorised|lawful|forbidden|prohibited|prohibition|ban|disallowed|unauthorized|unauthorised|unlawful|possible|impossible|excluded|permission|right|can(?=${ENGLISH_MODAL_USAGE_SUFFIX_SOURCE})|cannot|may(?=${ENGLISH_MODAL_USAGE_SUFFIX_SOURCE}))(?!\p{L})`,
  "giu",
);

function semanticBindingTokens(value) {
  const argumentText = String(value || "").normalize("NFKC")
    .replace(englishNegatedModalPattern(
      "allowed|permitted|authorized|authorised|lawful|forbidden|prohibited|disallowed|unauthorized|unauthorised|unlawful|possible|impossible|excluded",
      "giu",
    ), " ")
    .replace(/\b(?:may|must)\s+not\b/giu, " ")
    .replace(SEMANTIC_MODAL_PREDICATE_PATTERN, " ");
  const roots = claimTokens(argumentText)
    .filter((token) => !/^(?:lubat|lubam|luba|tohi|või|keelat|keeld|forbid|prohibit|disallow|allow|permit|authori|lawful|unlawful|võimal|võimat|välist|possib|impossib|õigus|õigust|puudu|right|permission)/u.test(token))
    .map((token) => {
      if (/^(?:tege|teha|make|making|doing?)$/u.test(token)) return "";
      if (/^(?:liiku|käi|walk)/u.test(token)) return "action:move";
      if (/^(?:rada|trail|path|route)/u.test(token)) return "object:route";
      if (/^(?:lõk|tul|fire|campfire)/u.test(token)) return "object:fire";
      if (/^(?:rehv|tire)/u.test(token)) return "object:tire";
      if (/^(?:põlet|polet|burn)/u.test(token)) return "action:burn";
      if (/^(?:telki|camp)/u.test(token)) return "action:camp";
      if (/^(?:jalgratt|rattasõ|cycl|bik)/u.test(token)) return "action:cycle";
      if (/^(?:uju|swim)/u.test(token)) return "action:swim";
      if (/^(?:kalast|fish)/u.test(token)) return "action:fish";
      if (/^(?:sõit|soit|driv)/u.test(token)) return "action:drive";
      if (/^(?:korja|kogu|collect|gather)/u.test(token)) return "action:collect";
      if (/^mark/u.test(token)) return "modifier:marked";
      return token;
    })
    .filter(Boolean);
  return [...new Set(roots)];
}

const MODAL_BINDING_MARKER_PATTERN = new RegExp(
  String.raw`(?<!\p{L})(?:lubat\p{L}*|lubamatu\p{L}*|tohi|tohib|või|võib|keelat\p{L}*|keeld\p{L}*|võimalik\p{L}*|võimatu\p{L}*|välistat\p{L}*|saa|saab|õigu\p{L}*|luba\p{L}*|loa\p{L}*|allowed|permitted|authorized|authorised|lawful|forbidden|prohibited|prohibition|ban|disallowed|possible|impossible|permission|right|can(?=${ENGLISH_MODAL_USAGE_SUFFIX_SOURCE})|may(?=${ENGLISH_MODAL_USAGE_SUFFIX_SOURCE}))(?!\p{L})`,
  "iu",
);
const MODAL_EXPLANATION_BOUNDARY_PATTERN = /(?<!\p{L})(?:sest|kuna|kuigi|ehkki|juhul\s+kui|siis\s+kui|because|although|though|since|unless|provided\s+that)(?!\p{L})/iu;

function modalBindingScope(value) {
  const text = String(value || "").normalize("NFKC");
  const segments = text.split(MODAL_EXPLANATION_BOUNDARY_PATTERN).map((segment) => segment.trim()).filter(Boolean);
  return segments.find((segment) => MODAL_BINDING_MARKER_PATTERN.test(segment)) || text;
}

function semanticCoreBindingTokens(value) {
  return semanticBindingTokens(modalBindingScope(value));
}

const SEMANTIC_LOCATION_TOKEN_PATTERN = /^(?:north|south|east|west|northern|southern|eastern|western|põhjarad|pohjarad|lõunarad|lounarad|idarad|läänerad|laanerad|põhjaraj|pohjaraj|lõunaraj|lounaraj|idaraj|lääneraj|laaneraj|põhjaran|pohjaran|lõunaran|lounaran)/u;
const SEMANTIC_EST_DIRECTION_PATTERN = /^(?:põhja|pohja|lõuna|louna|ida|lääne|laane)$/u;
const SEMANTIC_NAMED_SUBJECT_PATTERN = /^(?:air|õhk|ohk|water|vesi|trail|route|path|rada|beach|rand|lake|järv|jarv|river|jõgi|jogi|city|linn)/u;
const SEMANTIC_SENTENCE_STARTERS = new Set([
  "camping", "cycling", "making", "walking", "visitors", "there", "the",
  "kaitsealal", "külastajad", "liikumine", "lõkke", "radadel", "rehve", "telkimine",
]);

function semanticBindingAnchors(value) {
  const raw = String(value || "").normalize("NFKC");
  const typed = semanticBindingTokens(raw)
    .filter((token) => /^(?:action|object|modifier):/u.test(token));
  const words = [...raw.matchAll(/\p{L}+(?:-\p{L}+)*/gu)].map((match) => ({
    raw: match[0],
    normalized: match[0].toLocaleLowerCase("et"),
  }));
  const named = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (SEMANTIC_LOCATION_TOKEN_PATTERN.test(word.normalized)
      || (SEMANTIC_EST_DIRECTION_PATTERN.test(word.normalized)
        && SEMANTIC_NAMED_SUBJECT_PATTERN.test(words[index + 1]?.normalized || ""))) {
      named.push(`named:${word.normalized}`);
      continue;
    }
    const startsUppercase = /^\p{Lu}/u.test(word.raw);
    const nextIsEnvironmentalSubject = SEMANTIC_NAMED_SUBJECT_PATTERN.test(words[index + 1]?.normalized || "");
    if (startsUppercase
      && word.normalized.length >= 4
      && !SEMANTIC_SENTENCE_STARTERS.has(word.normalized)
      && (index > 0 || nextIsEnvironmentalSubject)) {
      named.push(`named:${word.normalized}`);
    }
  }
  return [...new Set([...typed, ...named])];
}

function semanticAnchorCovered(anchor, candidates) {
  if (anchor.startsWith("named:")) {
    return candidates.some((candidate) => entityAnchorMatches(anchor, candidate));
  }
  return candidates.includes(anchor);
}

function semanticAnchorsCovered(required, candidates) {
  return required.every((anchor) => semanticAnchorCovered(anchor, candidates));
}

const QUALITATIVE_STATE_TOKEN_PATTERN = /^(?:unsafe|danger|hazard|ohtlik|ebaturval|safe|secure|ohutu|turval|pollut|contaminat|dirty|reost|saast|clean|unpollut|puhas|closed|sulet|open|avat|unhealthy|degrad|damag|ebaterv|kahjust|halven|healthy|intact|terve)/u;

function qualitativeBindingTokens(value) {
  return semanticBindingTokens(value)
    .filter((token) => !QUALITATIVE_STATE_TOKEN_PATTERN.test(token));
}

function factualBindingTokens(value) {
  return semanticBindingTokens(value).filter((token) => !/^(?:not|never|without|isn|aren|wasn|weren|doesn|didn|hasn|haven|hadn|couldn|wouldn|shouldn|won|mustn|mitte|ega|ilma)$/u.test(token));
}

function semanticTokenCovered(token, candidates) {
  return candidates.some((candidate) => qualitativeTokensShareStem(token, candidate));
}

function distinctiveSemanticTokens(tokens, peers) {
  const distinctive = tokens.filter((token) => !peers.some((peer) => semanticTokenCovered(token, peer)));
  return distinctive.length ? distinctive : tokens;
}

function semanticCoverageSufficient(required, candidates, complete = false) {
  if (!required.length || !candidates.length) return false;
  const covered = required.filter((token) => semanticTokenCovered(token, candidates)).length;
  return complete
    ? covered === required.length
    : covered >= Math.max(1, Math.ceil(required.length / 2));
}

function semanticMultisetIsCovered(requiredSets, candidateSets) {
  const remaining = candidateSets.flatMap((tokens) => tokens);
  return requiredSets.flatMap((tokens) => tokens).every((token) => {
    const matchIndex = remaining.findIndex((candidate) => qualitativeTokensShareStem(token, candidate));
    if (matchIndex < 0) return false;
    remaining.splice(matchIndex, 1);
    return true;
  });
}

function modalPolarityClass(value) {
  const polarity = sentencePolarity(value);
  if (polarity.forbidden) return "forbidden";
  if (polarity.allowed) return "allowed";
  if (polarity.impossible) return "impossible";
  if (polarity.possible) return "possible";
  return "";
}

function semanticTokensAreSubset(required, candidates) {
  return required.every((token) => semanticTokenCovered(token, candidates));
}

function deduplicateSemanticEvidenceClauses(clauses) {
  const result = [];
  for (const clause of clauses) {
    const polarityClass = modalPolarityClass(clause);
    const tokens = semanticBindingTokens(clause);
    const duplicateIndex = result.findIndex((candidate) => candidate.polarityClass === polarityClass
      && polarityClass
      && (semanticTokensAreSubset(tokens, candidate.tokens)
        || semanticTokensAreSubset(candidate.tokens, tokens)));
    if (duplicateIndex < 0) {
      result.push({ clause, polarityClass, tokens });
      continue;
    }
    // The bounded evidence pack may repeat a reviewed statement after a
    // provenance prefix. Keep the narrower action tuple so the duplicate
    // cannot be spent twice by generated clauses.
    if (tokens.length < result[duplicateIndex].tokens.length) {
      result[duplicateIndex] = { clause, polarityClass, tokens };
    }
  }
  return result.map((entry) => entry.clause);
}

function coordinatedModalClauses(value) {
  const text = String(value || "").trim();
  if (!text) return [];
  const flattenedPostposedClauses = () => {
    // Some CSV/table/plain-text extractors flatten cell boundaries to one
    // space. For postposed permission adjectives (action + allowed /
    // prohibited), the marker end remains a bounded tuple boundary even when
    // the visible separator has disappeared.
    const markers = [...text.matchAll(/(?<!\p{L})(?:lubat\w*|lubamatu\w*|keelat\w*|võimalik\w*|võimatu\w*|välistat\w*|allowed|permitted|forbidden|prohibited|disallowed|possible|impossible|excluded)(?!\p{L})/giu)];
    if (markers.length < 2) return [text];
    const clauses = [];
    let cursor = 0;
    for (let index = 0; index < markers.length - 1; index += 1) {
      const marker = markers[index];
      const end = (marker.index || 0) + marker[0].length;
      clauses.push(text.slice(cursor, end).trim());
      cursor = end;
    }
    clauses.push(text.slice(cursor).trim());
    return clauses.every((clause) => hasModalPolarity(sentencePolarity(clause)))
      ? clauses
      : [text];
  };
  const pieces = text
    .split(/(?:\s+(?:kuid|aga|ja|ning|ent|but|and|whereas|while)\s+|\s*(?:[,.!?:;|/\\~&+<>•·]|[，。！？：；｜／～]|\p{Pd}|\p{Cc}|\p{Zl}|\p{Zp})+\s*)/giu)
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length < 2) return flattenedPostposedClauses();
  const modalIndexes = pieces
    .map((piece, index) => (hasModalPolarity(sentencePolarity(piece)) ? index : -1))
    .filter((index) => index >= 0);
  if (modalIndexes.length < 2) return flattenedPostposedClauses();

  const clauses = [];
  let pendingPrefix = "";
  for (const piece of pieces) {
    if (hasModalPolarity(sentencePolarity(piece))) {
      clauses.push([pendingPrefix, piece].filter(Boolean).join(" "));
      pendingPrefix = "";
    } else if (clauses.length) {
      clauses[clauses.length - 1] = `${clauses[clauses.length - 1]} ${piece}`.trim();
    } else {
      pendingPrefix = [pendingPrefix, piece].filter(Boolean).join(" ");
    }
  }
  return clauses;
}

function coordinatedFactualClauses(value) {
  return String(value || "")
    .split(/(?:\s+(?:kuid|aga|ja|ning|ent|sest|kuna|kuigi|ehkki|but|and|whereas|while|because|although|though|since|yet)\s+|\s*(?:[,.!?:;|/\\~&+<>•·]|[，。！？：；｜／～]|\p{Pd}|\p{Cc}|\p{Zl}|\p{Zp})+\s*)/giu)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

function assertFactualNegationParity(claimSentences, evidenceSentences, label) {
  const claimClauses = claimSentences
    .flatMap(coordinatedFactualClauses)
    .filter((clause) => !hasModalPolarity(sentencePolarity(clause)))
    .map((clause) => ({ clause, tokens: factualBindingTokens(clause) }))
    .filter((entry) => entry.tokens.length);
  const evidenceClauses = evidenceSentences
    .flatMap(coordinatedFactualClauses)
    .filter((clause) => !hasModalPolarity(sentencePolarity(clause)))
    .map((clause) => ({ clause, tokens: factualBindingTokens(clause) }))
    .filter((entry) => entry.tokens.length);
  if (![...claimClauses, ...evidenceClauses].some((entry) => hasOrdinaryNegation(entry.clause))) return;

  const usedEvidence = new Set();
  for (const claim of claimClauses) {
    const candidates = evidenceClauses
      .map((candidate, index) => ({
        ...candidate,
        index,
        overlap: claim.tokens.filter((token) => semanticTokenCovered(token, candidate.tokens)).length,
        claimCovered: semanticCoverageSufficient(claim.tokens, candidate.tokens, true),
      }))
      .filter((candidate) => !usedEvidence.has(candidate.index) && candidate.claimCovered)
      .sort((left, right) => right.overlap - left.overlap || left.tokens.length - right.tokens.length);
    if (!candidates.length) {
      if (hasOrdinaryNegation(claim.clause)
        || Object.keys(sentenceQualities(claim.clause)).length) {
        failCheck(rejectionWithText(`LLM ${label} has an unbound factual negation`, claim.clause));
      }
      continue;
    }
    const match = candidates[0];
    assertPolarityParity(claim.clause, match.clause, label);
    usedEvidence.add(match.index);
  }
}

function assertModalClauseParity(claimSentence, evidenceSentences, label) {
  const claimClauses = coordinatedModalClauses(claimSentence)
    .filter((clause) => hasModalPolarity(sentencePolarity(clause)));
  const evidenceClauses = deduplicateSemanticEvidenceClauses(
    evidenceSentences.flatMap(coordinatedModalClauses),
  );
  const claimTokenSets = claimClauses.map(semanticCoreBindingTokens);
  const evidenceTokenSets = evidenceClauses.map(semanticCoreBindingTokens);
  const claimAnchorSets = claimClauses.map(semanticBindingAnchors);
  const evidenceAnchorSets = evidenceClauses.map(semanticBindingAnchors);
  const modalEvidenceIndexes = evidenceClauses
    .map((clause, index) => (hasModalPolarity(sentencePolarity(clause)) ? index : -1))
    .filter((index) => index >= 0);
  if (claimClauses.length > 1) {
    const modalEvidenceTokenSets = modalEvidenceIndexes.map((index) => evidenceTokenSets[index]);
    if (!semanticMultisetIsCovered(claimTokenSets, modalEvidenceTokenSets)) {
      failCheck(rejectionWithText(`LLM ${label} has an unbound semantic clause`, claimClauses.join(" / ")));
    }
  }
  const usedEvidence = new Set();
  const requireAtomicTuples = claimClauses.length > 1 && modalEvidenceIndexes.length > 1;

  for (let claimIndex = 0; claimIndex < claimClauses.length; claimIndex += 1) {
    const claimClause = claimClauses[claimIndex];
    const claimPolarity = sentencePolarity(claimClause);
    const claimClauseTokens = claimTokenSets[claimIndex];
    const claimDistinctive = distinctiveSemanticTokens(
      claimClauseTokens,
      claimTokenSets.filter((_, index) => index !== claimIndex),
    );
    const authorizationClaim = claimPolarity.allowed || claimPolarity.forbidden;
    const candidateScores = evidenceClauses
      .map((candidate, index) => {
        const candidateTokens = evidenceTokenSets[index];
        const candidatePolarity = sentencePolarity(candidate);
        const candidatePeers = (modalEvidenceIndexes.length > 1 ? modalEvidenceIndexes : evidenceClauses.map((_, peerIndex) => peerIndex))
          .filter((peerIndex) => peerIndex !== index)
          .map((peerIndex) => evidenceTokenSets[peerIndex]);
        const candidateDistinctive = distinctiveSemanticTokens(candidateTokens, candidatePeers);
        const mutualCoverage = semanticCoverageSufficient(claimDistinctive, candidateTokens, true)
          && semanticCoverageSufficient(candidateDistinctive, claimClauseTokens, requireAtomicTuples);
        return {
          candidate,
          index,
          modalSignal: authorizationClaim && hasModalPolarity(candidatePolarity) ? 1 : 0,
          anchorsCovered: semanticAnchorsCovered(claimAnchorSets[claimIndex], evidenceAnchorSets[index]),
          mutualCoverage,
          overlap: claimClauseTokens.filter((token) => candidateTokens.some((candidateToken) => (
            tokensShareStem(token, candidateToken)
          ))).length,
        };
      });
    const ranked = candidateScores
      .filter((candidate) => !usedEvidence.has(candidate.index)
        && candidate.overlap > 0
        && candidate.anchorsCovered
        && candidate.mutualCoverage)
      .sort((left, right) => right.modalSignal - left.modalSignal || right.overlap - left.overlap);
    if (!ranked.length) {
      const fallback = candidateScores
        .filter((candidate) => !usedEvidence.has(candidate.index) && candidate.overlap > 0)
        .sort((left, right) => right.modalSignal - left.modalSignal || right.overlap - left.overlap)[0];
      // Preserve a precise polarity failure when the best action match is an
      // outright reversal. If polarity agrees but distinctive action/entity
      // coverage is missing, fail closed as an unbound clause.
      if (fallback) assertPolarityParity(claimClause, fallback.candidate, label);
      failCheck(rejectionWithText(`LLM ${label} has an unbound semantic clause`, claimClause, fallback?.candidate || ""));
      continue;
    }
    const match = ranked[0];
    assertPolarityParity(claimClause, match.candidate, label);
    usedEvidence.add(match.index);
  }
}

export function sameAuthorizationScope(claim, source) {
  const permission = permissionPolarity(sentencePolarity(claim));
  if (!permission || permission !== permissionPolarity(sentencePolarity(source))) return false;
  const claimTokens = semanticCoreBindingTokens(claim).filter((token) => token !== "are");
  const sourceTokens = semanticCoreBindingTokens(source).filter((token) => token !== "are");
  if (!claimTokens.length || claimTokens.length !== sourceTokens.length
    || !semanticTokensAreSubset(claimTokens, sourceTokens) || !semanticTokensAreSubset(sourceTokens, claimTokens)
    || !semanticAnchorsCovered(semanticBindingAnchors(claim), semanticBindingAnchors(source))) return false;
  try {
    assertPolarityParity(claim, source, "cited causal authorization");
    return true;
  } catch {
    return false;
  }
}

function numericClauseBounds(value, occurrence) {
  const raw = String(value || "").normalize("NFKC");
  const text = raw.toLocaleLowerCase("et");
  const boundaries = [...text.matchAll(/(?:[;!?]|[\r\n]+|\||\s+\/\s+|(?<!\d),(?!\d)|\.(?=\s|$)|\b(?:ja|ning|aga|kuid|samas|võrreldes)\b)/gu)]
    .filter((match) => {
      if (match[0] !== ".") return true;
      const before = text.slice(Math.max(0, (match.index || 0) - 4), match.index || 0);
      const after = text.slice((match.index || 0) + 1, (match.index || 0) + 24);
      // The dot in "2025. aasta" marks an ordinal year, not a sentence or
      // numeric-clause boundary. Keeping the year and measurement in the same
      // clause lets binding compare it safely with "SMI 2025 järgi".
      return !/^(?:19|20)\d{2}$/u.test(before) || !/^\s+aasta\w*/u.test(after);
    })
    .map((match) => ({ start: match.index || 0, end: (match.index || 0) + match[0].length }));
  const left = boundaries.filter((boundary) => boundary.end <= occurrence.index).at(-1)?.end || 0;
  const right = boundaries.find((boundary) => boundary.start >= occurrence.end)?.start ?? text.length;
  return { raw, left, right };
}

function numericClause(value, occurrence) {
  const { raw, left, right } = numericClauseBounds(value, occurrence);
  return raw.slice(left, right).trim();
}

function numericTupleSegment(value, occurrence, occurrences) {
  const { raw, left, right } = numericClauseBounds(value, occurrence);
  const inClause = occurrences.filter((candidate) => candidate.index >= left && candidate.end <= right);
  const previous = inClause.filter((candidate) => candidate.end <= occurrence.index).at(-1);
  const next = inClause.find((candidate) => candidate.index >= occurrence.end);
  return raw.slice(previous?.end || left, next ? occurrence.end : right).trim();
}

function numericEntityAnchors(value) {
  const raw = String(value || "").normalize("NFKC");
  const text = raw.toLocaleLowerCase("et");
  const anchors = new Set();
  if (/\beesti\w*\b/u.test(text)) anchors.add("entity:estonia");
  if (/\b(?:euroopa\s+lii\w*|el(?:i|is|iga|ist|ile|ilt|isse)?|eu)\b/u.test(text)) anchors.add("entity:european-union");
  for (const match of text.matchAll(/\b((?:19|20)\d{2})\b/gu)) anchors.add(`year:${match[1]}`);
  const ignoredNames = new Set([
    "aasta", "aastal", "andmetel", "järgi", "kokku", "ligikaudu", "umbes", "eesti", "smi",
    "aruande", "kas", "kes", "kui", "milline", "mis", "palju", "raporti", "seire",
  ]);
  for (const match of raw.matchAll(/(?<![\p{L}\p{N}])([\p{Lu}ÕÄÖÜŠŽ][\p{L}ÕÄÖÜŠŽõäöüšž-]{2,})(?![\p{L}\p{N}])/gu)) {
    // Keep a hyphenated proper name atomic. Taking only the first lexical
    // token made Narva-Jõesuu indistinguishable from Narva before the final
    // numeric-claim integrity check.
    const token = match[1].toLocaleLowerCase("et");
    if (token
      && !ignoredNames.has(token)
      && !entityInflectionForms(token).has("eesti")) anchors.add(`named:${token}`);
  }
  for (const match of raw.matchAll(/(?<![\p{L}\p{N}])([\p{Lu}ÕÄÖÜŠŽ]{2,}[\p{Lu}\p{N}.ÕÄÖÜŠŽ-]*)(?![\p{L}\p{N}])/gu)) {
    const token = match[1].toLocaleLowerCase("et");
    if (!ignoredNames.has(token)) anchors.add(`named:${token}`);
  }
  return anchors;
}

function unitsComparable(left, right) {
  if (!left.size || !right.size) return left.size === right.size;
  return [...left].every((unit) => right.has(unit))
    || [...right].every((unit) => left.has(unit));
}

function sharesToken(tokens, token) {
  return tokens.some((candidate) => tokensShareStem(token, candidate));
}

function bindingTokensShareRoot(left, right) {
  return tokensShareStem(left, right);
}

const ENTITY_CASE_SUFFIXES = ["sse", "st", "lt", "le", "ga", "ks", "ni", "na", "ta", "s", "l", "t", "d"];

function entityInflectionForms(value) {
  const normalized = String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("et")
    .replace(/[^a-zõäöüšž-]/giu, "");
  if (!normalized) return new Set();
  const forms = new Set([normalized]);
  for (const suffix of ENTITY_CASE_SUFFIXES) {
    if (!normalized.endsWith(suffix) || normalized.length - suffix.length < 4) continue;
    forms.add(normalized.slice(0, -suffix.length));
    break;
  }
  for (const form of [...forms]) {
    // A bounded genitive-vowel variant covers Tallinn/Tallinna and
    // Keskkonnaamet/Keskkonnaameti without accepting arbitrary shared
    // prefixes such as Pärnu/Pärnumaa or Keskkonnaamet/Keskkonnaagentuur.
    if (form.length >= 7 && /[aeiu]$/u.test(form) && !/[aeiouõäöü]{2}$/u.test(form)) {
      forms.add(form.slice(0, -1));
    }
  }
  return forms;
}

function entityAnchorMatches(left, right) {
  if (left === right) return true;
  if (!left.startsWith("named:") || !right.startsWith("named:")) return false;
  const leftForms = entityInflectionForms(left.slice(6));
  const rightForms = entityInflectionForms(right.slice(6));
  return [...leftForms].some((form) => rightForms.has(form));
}

function entityTextTokens(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("et")
    .match(/[a-zõäöüšž]+(?:-[a-zõäöüšž]+)*/giu) || [];
}

function entityMentionMatches(value, anchor) {
  if (!anchor.startsWith("named:")) return false;
  const expected = entityInflectionForms(anchor.slice(6));
  return entityTextTokens(value).some((token) => (
    [...entityInflectionForms(token)].some((form) => expected.has(form))
  ));
}

function laxTokenOverlapsNamedEntity(token, anchor) {
  if (!anchor.startsWith("named:")) return false;
  const entity = anchor.slice(6);
  const parts = entity.split("-").filter(Boolean);
  return bindingTokensShareRoot(token, entity)
    || parts.some((part) => bindingTokensShareRoot(token, part));
}

const NUMERIC_BINDING_STOPWORDS = new Set([
  ...CLAIM_STOPWORDS,
  "aasta", "aastal", "andmed", "andmetel", "järgi", "oli", "olema", "ulatub", "ulatus", "moodustab",
  "moodustas", "kokku", "ligikaudu", "umbes", "keskmine", "keskmiselt", "vastavalt", "miljon", "miljonit",
  "tuhat", "tuhande", "protsent", "protsenti", "hektar", "hektarit", "tonn", "tonni", "kuupmeeter",
  "miljoni", "andmete", "kohaselt", "juurde", "juures",
  "smi",
  "kasvab", "kasvas", "kasvanud", "suureneb", "suurenes", "suurenenud", "tõuseb", "tõusis", "tõusnud",
  "väheneb", "vähenes", "vähenenud", "langeb", "langes", "langenud", "kahaneb", "kahanes", "kahanenud",
  "püsib", "püsis", "püsinud", "stabiilne", "stabiilsena", "kõrgem", "suurem", "rohkem", "madalam",
  "väiksem", "vähem",
]);

function numericBindingTokens(value) {
  return [...new Set(claimTokens(value).filter((token) => !NUMERIC_BINDING_STOPWORDS.has(token)))];
}

function numericAtomicBindingSequence(value) {
  return entityTextTokens(value).filter((token) => {
    if (token.length < 3) return false;
    const lexical = claimTokens(token)[0] || token;
    return !CLAIM_STOPWORDS.has(token)
      && !CLAIM_STOPWORDS.has(lexical)
      && !NUMERIC_BINDING_STOPWORDS.has(token)
      && !NUMERIC_BINDING_STOPWORDS.has(lexical);
  });
}

function numericAtomicBindingTokens(value) {
  return [...new Set(numericAtomicBindingSequence(value))];
}

const ATTRIBUTION_PREFIX_TOKENS = new Set([
  "ametlik", "ametliku", "aruande", "avaldatud", "keskkonnaagentuuri", "metsainventeerimise",
  "raporti", "seire", "statistika", "statistilise", "uue", "uuringu", "värske",
]);
const ATTRIBUTION_MARKER_PATTERN = /(?<!\p{L})(?:alusel|andmeil|andmetel|arvates|hinnangul|järgi|kohaselt|põhjal|sõnul|teatel|tuginedes|väitel|lähtudes|arvestades)(?!\p{L})/giu;
const PREPOSITIVE_ATTRIBUTION_PATTERN = /(?<!\p{L})vastavalt(?!\p{L})/iu;

function numericSubjectScope(value, { generated = false } = {}) {
  const raw = String(value || "").normalize("NFKC");
  if (generated && PREPOSITIVE_ATTRIBUTION_PATTERN.test(raw)) return "";
  const attributionBoundaries = [...raw.matchAll(ATTRIBUTION_MARKER_PATTERN)];
  const firstBoundary = attributionBoundaries[0] || null;
  const prefixTokens = firstBoundary
    ? numericAtomicBindingTokens(raw.slice(0, firstBoundary.index || 0))
    : [];
  const prefixIsUnambiguousAttribution = prefixTokens.length <= 1
    || prefixTokens.every((token) => ATTRIBUTION_PREFIX_TOKENS.has(token));
  // In generated prose, any text before an attribution marker is an
  // attribution role and cannot satisfy a measurement-subject requirement.
  // In source evidence, strip only a short/recognised clause prefix; an
  // ambiguous phrase such as "Narva jäätmete järgi" remains material.
  const prefixBoundary = generated
    ? attributionBoundaries.at(-1) || null
    : (firstBoundary && prefixIsUnambiguousAttribution ? firstBoundary : null);
  let scope = prefixBoundary
    ? raw.slice((prefixBoundary.index || 0) + prefixBoundary[0].length)
    : raw;
  // A generated entity may not satisfy subject coverage merely by being
  // moved into a trailing attribution such as "50 tonni Narva järgi".
  // Remove only the final contiguous attribution phrase; punctuation keeps a
  // preceding postposed measurement subject ("Narvas, aruande järgi") intact.
  scope = scope.replace(
    /(?:^|[^\p{L}])\p{L}[\p{L}-]*(?:\s+\p{L}[\p{L}-]*){0,4}\s+(?:alusel|andmeil|andmetel|arvates|hinnangul|järgi|kohaselt|põhjal|sõnul|teatel|tuginedes|väitel|lähtudes|arvestades)\s*[.!?]*\s*$/iu,
    " ",
  );
  return scope;
}

function atomicTokensShareInflection(left, right) {
  if (left.startsWith("entity:") || right.startsWith("entity:")) return left === right;
  const rightForms = entityInflectionForms(right);
  return [...entityInflectionForms(left)].some((form) => rightForms.has(form));
}

function atomicMultisetIsCovered(required, candidates) {
  const remaining = [...candidates];
  return required.every((token) => {
    const matchIndex = remaining.findIndex((candidate) => atomicTokensShareInflection(token, candidate));
    if (matchIndex < 0) return false;
    remaining.splice(matchIndex, 1);
    return true;
  });
}

function canonicalAtomicBindingSequence(value) {
  const tokens = numericAtomicBindingSequence(value);
  const result = [];
  const seenContextualEntities = new Set();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const forms = entityInflectionForms(token);
    if (forms.has("eesti")) {
      if (!seenContextualEntities.has("entity:estonia")) result.push("entity:estonia");
      seenContextualEntities.add("entity:estonia");
      continue;
    }
    const next = tokens[index + 1] || "";
    if ((forms.has("euroopa") && /^lii/u.test(next))
      || ["el", "eli", "eu"].includes(token)) {
      if (!seenContextualEntities.has("entity:european-union")) result.push("entity:european-union");
      seenContextualEntities.add("entity:european-union");
      if (forms.has("euroopa")) index += 1;
      continue;
    }
    result.push(token);
  }
  return result;
}

function atomicSequenceIsOrdered(required, candidates) {
  let cursor = 0;
  return required.every((token) => {
    const offset = candidates.slice(cursor).findIndex((candidate) => atomicTokensShareInflection(token, candidate));
    if (offset < 0) return false;
    cursor += offset + 1;
    return true;
  });
}

function numberBearingAtomicSequence(value, occurrences) {
  const seen = new Set();
  const result = [];
  for (const occurrence of occurrences) {
    const clause = numericClause(value, occurrence);
    const key = clause.normalize("NFKC").toLocaleLowerCase("et").replace(/\s+/gu, " ").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(...canonicalAtomicBindingSequence(clause));
  }
  return result;
}

function isCalendarYearOccurrence(occurrence) {
  return /^(?:19|20)\d{2}$/u.test(String(occurrence.number || ""));
}

function distinctiveTupleTokens(value, occurrence, occurrences) {
  if (isCalendarYearOccurrence(occurrence)) return [];
  const ownSegment = numericTupleSegment(value, occurrence, occurrences);
  const ownEntityAnchors = [...numericEntityAnchors(ownSegment)].filter((anchor) => (
    anchor.startsWith("entity:") || anchor.startsWith("named:")
  ));
  const comparable = occurrences.filter((candidate) => (
    candidate !== occurrence
      && !isCalendarYearOccurrence(candidate)
      && unitsComparable(occurrence.units, candidate.units)
  )).filter((candidate) => {
    if (candidate.number !== occurrence.number) return true;
    const candidateSegment = numericTupleSegment(value, candidate, occurrences);
    const candidateAnchors = [...numericEntityAnchors(candidateSegment)]
      .filter((anchor) => anchor.startsWith("entity:") || anchor.startsWith("named:"));
    const sameEntity = ownEntityAnchors.some((anchor) => candidateAnchors.some((candidateAnchor) => (
      entityAnchorMatches(anchor, candidateAnchor)
    )));
    const ownSequence = canonicalAtomicBindingSequence(ownSegment);
    const candidateSequence = canonicalAtomicBindingSequence(candidateSegment);
    let sharedSuffix = 0;
    while (sharedSuffix < ownSequence.length && sharedSuffix < candidateSequence.length
      && atomicTokensShareInflection(
        ownSequence[ownSequence.length - sharedSuffix - 1],
        candidateSequence[candidateSequence.length - sharedSuffix - 1],
      )) sharedSuffix += 1;
    const requiredSuffix = Math.min(2, ownSequence.length, candidateSequence.length);
    // The bounded evidence pack repeats a reviewed statement after its source
    // excerpt. Treat a same-value repeat as one observation only when both
    // copies bind to the same explicit entity and end in the same local
    // subject. Equal values for different labels or metrics remain separate.
    return !(sameEntity && requiredSuffix > 0 && sharedSuffix >= requiredSuffix);
  });
  if (!comparable.length) return [];
  const own = [...new Set(canonicalAtomicBindingSequence(ownSegment))];
  const peers = comparable.map((candidate) => (
    canonicalAtomicBindingSequence(numericTupleSegment(value, candidate, occurrences))
  ));
  return own.filter((token) => !peers.every((peer) => (
    peer.some((candidate) => atomicTokensShareInflection(token, candidate))
  )));
}

function tupleHasToken(value, occurrence, occurrences, token) {
  return canonicalAtomicBindingSequence(numericTupleSegment(value, occurrence, occurrences))
    .some((candidate) => atomicTokensShareInflection(token, candidate));
}

function sharesBindingToken(tokens, token) {
  return tokens.some((candidate) => bindingTokensShareRoot(token, candidate));
}

function numericBindingMatches(claim, claimText, candidate, evidenceText, evidenceOccurrences, query = "") {
  const claimOccurrences = numberOccurrences(claimText);
  if (!numericWorkloadWithinLimit(claimOccurrences.length, evidenceOccurrences.length)) return false;
  const claimOccurrence = claimOccurrences.find((occurrence) => (
    occurrence.index === claim.index && occurrence.end === claim.end && occurrence.number === claim.number
  )) || claim;
  const claimClause = numericClause(claimText, claim);
  const candidateClause = numericClause(evidenceText, candidate);
  const claimHasMultipleValues = numberOccurrences(claimClause).length > 1;
  const candidateHasMultipleValues = numberOccurrences(candidateClause).length > 1;
  const claimBindingScope = claimHasMultipleValues && !isCalendarYearOccurrence(claim)
    ? numericTupleSegment(claimText, claimOccurrence, claimOccurrences)
    : claimClause;
  const candidateBindingScope = candidateHasMultipleValues && !isCalendarYearOccurrence(candidate)
    ? numericTupleSegment(evidenceText, candidate, evidenceOccurrences)
    : candidateClause;
  const claimTokensInClause = [...new Set(claimTokens(claimBindingScope))];
  const candidateTokens = [...new Set(claimTokens(candidateBindingScope))];
  const claimAnchors = numericEntityAnchors(claimBindingScope);
  const candidateAnchors = numericEntityAnchors(candidateBindingScope);
  const contextualEvidenceAnchors = numericEntityAnchors(evidenceText);
  const queryNamedAnchors = [...numericEntityAnchors(query)].filter((anchor) => anchor.startsWith("named:"));
  if (queryNamedAnchors.some((anchor) => (
    entityMentionMatches(claimBindingScope, anchor)
      && !entityMentionMatches(candidateBindingScope, anchor)
  ))) return false;
  const candidateNamedAnchors = [...candidateAnchors].filter((anchor) => anchor.startsWith("named:"));
  const mismatchedNamedOverlap = entityTextTokens(claimBindingScope).some((token) => (
    candidateNamedAnchors.some((anchor) => (
      laxTokenOverlapsNamedEntity(token, anchor) && !entityMentionMatches(token, anchor)
    ))
  ));
  if (mismatchedNamedOverlap) return false;
  const missingClaimAnchor = [...claimAnchors].some((anchor) => (
    ![...candidateAnchors].some((candidateAnchor) => entityAnchorMatches(anchor, candidateAnchor))
      && !(anchor.startsWith("named:") && entityMentionMatches(candidateBindingScope, anchor))
      && (!(anchor.startsWith("entity:") || anchor.startsWith("year:"))
        || ![...contextualEvidenceAnchors].some((candidateAnchor) => entityAnchorMatches(anchor, candidateAnchor)))
  ));
  if (missingClaimAnchor) return false;

  const claimBindingTokens = numericBindingTokens(claimBindingScope);
  const candidateBindingTokens = numericBindingTokens(candidateBindingScope);
  const evidenceBindingTokens = numericBindingTokens(evidenceText);
  const queryBindingTokens = numericBindingTokens(query);
  const unsupportedRequestedSubject = queryBindingTokens.some((token) => (
    sharesBindingToken(claimBindingTokens, token) && !sharesBindingToken(evidenceBindingTokens, token)
  ));
  if (unsupportedRequestedSubject) return false;
  const claimAtomicTokens = numericAtomicBindingTokens(claimBindingScope);
  // A multi-value prose restatement may combine measurements that the source
  // publishes in adjacent sentences, so its shared subject can legitimately
  // occur elsewhere in the cited passage. Compact rows are different: slash,
  // pipe and line boundaries define an individual label/value tuple. For any
  // remaining multi-number prose, require the complete material-token order as
  // well; treating the passage as an unordered set would allow label swaps via
  // an unrecognised separator.
  const multiMeasurementClause = claimHasMultipleValues && evidenceOccurrences.length > 1;
  const candidateAtomicTokens = numericAtomicBindingTokens(multiMeasurementClause ? evidenceText : candidateBindingScope);
  if (claimAtomicTokens.some((token) => (
    !candidateAtomicTokens.some((candidateToken) => atomicTokensShareInflection(token, candidateToken))
  ))) return false;
  const claimSubjectScope = claimHasMultipleValues ? claimClause : claimBindingScope;
  const claimContextAtomicSequence = numericAtomicBindingSequence(
    numericSubjectScope(claimSubjectScope, { generated: true }),
  );
  const candidateLocalAtomicSequence = numericAtomicBindingSequence(numericSubjectScope(candidateBindingScope));
  if (!atomicMultisetIsCovered(candidateLocalAtomicSequence, claimContextAtomicSequence)) return false;
  if (multiMeasurementClause && !atomicSequenceIsOrdered(
    numberBearingAtomicSequence(claimText, claimOccurrences),
    numberBearingAtomicSequence(evidenceText, evidenceOccurrences),
  )) return false;
  const candidateDistinctiveTokens = distinctiveTupleTokens(evidenceText, candidate, evidenceOccurrences);
  if (candidateDistinctiveTokens.length && !candidateDistinctiveTokens.some((token) => (
    tupleHasToken(claimText, claimOccurrence, claimOccurrences, token)
  ))) return false;
  const claimDistinctiveTokens = distinctiveTupleTokens(claimText, claimOccurrence, claimOccurrences);
  if (claimDistinctiveTokens.length && !claimDistinctiveTokens.some((token) => (
    tupleHasToken(evidenceText, candidate, evidenceOccurrences, token)
  ))) return false;
  const queryAtomicTokens = numericAtomicBindingTokens(query);
  const representedQueryTokens = queryAtomicTokens.filter((queryToken) => (
    claimAtomicTokens.some((claimToken) => atomicTokensShareInflection(queryToken, claimToken))
  ));
  if (representedQueryTokens.some((queryToken) => (
    !candidateAtomicTokens.some((candidateToken) => atomicTokensShareInflection(queryToken, candidateToken))
  ))) return false;
  if (!claimBindingTokens.length || !candidateBindingTokens.length) return false;
  if (!claimBindingTokens.some((token) => sharesBindingToken(candidateBindingTokens, token))) {
    return false;
  }

  const alternatives = evidenceOccurrences.filter((occurrence) => (
    occurrence !== candidate
      && occurrence.number !== candidate.number
      && unitsComparable(claim.units, occurrence.units)
  ));
  if (!alternatives.length) return true;

  const alternativeTokenSets = alternatives.map((occurrence) => claimTokens(numericClause(evidenceText, occurrence)));
  const alternativeAnchors = new Set(alternatives.flatMap((occurrence) => [...numericEntityAnchors(numericClause(evidenceText, occurrence))]));
  const displacedEntity = [...claimAnchors].some((anchor) => (
    ![...candidateAnchors].some((candidateAnchor) => entityAnchorMatches(anchor, candidateAnchor))
      && [...alternativeAnchors].some((alternativeAnchor) => entityAnchorMatches(anchor, alternativeAnchor))
  ));
  if (displacedEntity) return false;

  const sharesCalendarYear = [...claimAnchors].some((anchor) => (
    anchor.startsWith("year:") && candidateAnchors.has(anchor)
  ));

  // A token next to the generated number that belongs next to another
  // same-unit measurement in the cited evidence indicates a label swap.
  return !claimTokensInClause.some((token) => (
    !(sharesCalendarYear && token === "aasta")
      && !sharesToken(candidateTokens, token)
      && alternativeTokenSets.some((tokens) => sharesToken(tokens, token))
  ));
}

export function numericClaimBindingsMatch(claimText, evidenceText, query = "") {
  const claims = numberOccurrences(claimText);
  const candidates = numberOccurrences(evidenceText);
  if (!numericWorkloadWithinLimit(claims.length, candidates.length)) return false;
  return Boolean(claims.length && claims.length === candidates.length && claims.every((claim, index) => {
    const candidate = candidates[index];
    return candidate.number === claim.number
      && unitsExactlyMatch(claim.units, candidate.units, claim.number)
      && numericBindingMatches(claim, claimText, candidate, evidenceText, candidates, query);
  }));
}

function canonicalSensitiveClaim(value) {
  const normalizedNumbers = String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("et")
    .replace(/\b(\d{1,3}(?:[\s\u00A0]\d{3})+(?:[,.]\d+)?)\b/gu, (match) => match.replace(/[\s\u00A0]/gu, ""));
  return normalizedNumbers
    .replace(/(?<=\d),(?=\d)/gu, ".")
    .replace(/[^0-9a-zõäöüšž%]+/giu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function containsClauseBoundedVerbatim(sentence, trustedEvidence) {
  const normalizeVerbatim = (value) => String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("et")
    .replace(/[\t\f\v ]+/gu, " ")
    .replace(/\s*[\r\n\u2028\u2029]+\s*/gu, "\n")
    .trim();
  const needle = normalizeVerbatim(sentence);
  const haystack = normalizeVerbatim(trustedEvidence);
  if (!needle || !haystack) return false;
  let offset = haystack.indexOf(needle);
  while (offset >= 0) {
    const prefix = haystack.slice(0, offset);
    if (!prefix || /[.!?\n]\s*$/u.test(prefix)) return true;
    offset = haystack.indexOf(needle, offset + 1);
  }
  return false;
}

function isSensitiveClaim(value) {
  const polarity = sentencePolarity(value);
  return numberOccurrences(value).length > 0 || hasSemanticPolarity(polarity);
}

function sensitiveClaimIsVerbatim(sentence, trustedEvidence, query = "") {
  const claim = canonicalSensitiveClaim(sentence);
  const evidence = canonicalSensitiveClaim(trustedEvidence);
  if (claim && containsClauseBoundedVerbatim(sentence, trustedEvidence)) return true;
  if (!claim || !evidence.includes(claim)) return false;
  // Substring equality alone is unsafe for measurements: dropping the first
  // row label still leaves a byte-for-byte suffix of the cited table. Numeric
  // "verbatim" claims therefore pass through the same per-value tuple binder
  // as paraphrases; only non-numeric polarity wording may use plain inclusion.
  const claims = numberOccurrences(sentence);
  if (!claims.length) return true;
  const candidates = numberOccurrences(trustedEvidence);
  if (!numericWorkloadWithinLimit(claims.length, candidates.length)) return false;
  return claims.every((claim) => candidates.some((candidate) => (
    candidate.number === claim.number
      && unitsExactlyMatch(claim.units, candidate.units, claim.number)
      && numericBindingMatches(claim, sentence, candidate, trustedEvidence, candidates, query)
  )));
}

function unitsExactlyMatch(left, right, number = "") {
  const optionalYearMarker = /^(?:19|20)\d{2}$/u.test(String(number));
  if (!optionalYearMarker) {
    return left.size === right.size && [...left].every((unit) => right.has(unit));
  }
  // Estonian permits both "SMI 2025 järgi" and "2025. aasta andmetel".
  // For the same four-digit calendar year, the grammatical year marker may
  // therefore be absent on one side. Every actual measurement unit must
  // still match exactly, so this does not relax area/mass/volume swaps.
  const withoutYear = (units) => new Set([...units].filter((unit) => unit !== "year"));
  const leftUnits = withoutYear(left);
  const rightUnits = withoutYear(right);
  return leftUnits.size === rightUnits.size && [...leftUnits].every((unit) => rightUnits.has(unit));
}


function sensitiveClaimMatchesEvidence(sentence, evidenceText, query = "") {
  const claims = numberOccurrences(sentence);
  if (!claims.length) return semanticClaimMatchesReference(sentence, evidenceText, query);
  return splitTextPassages(evidenceText).some((reference) => {
    const candidates = numberOccurrences(reference);
    if (!numericWorkloadWithinLimit(claims.length, candidates.length)) return false;
    if (claims.length !== candidates.length) return false;
    return claims.every((claim, index) => {
      const candidate = candidates[index];
      return candidate.number === claim.number
        && unitsExactlyMatch(claim.units, candidate.units, claim.number)
        && numericBindingMatches(claim, sentence, candidate, reference, candidates, query);
    });
  });
}

function semanticClaimMatchesReference(sentence, reference, query = "") {
  const polarity = sentencePolarity(sentence);
  if (!hasSemanticPolarity(polarity)) return false;
  // Comparative arguments must remain bound in their original order; a bag
  // of shared words cannot distinguish "Estonia below EU" from its inverse.
  if (polarity.higher || polarity.lower) return false;
  if (safeSemanticInference(sentence, reference, query)) return true;
  if (hasModalPolarity(polarity)) {
    try {
      assertModalClauseParity(sentence, splitTextPassages(reference), "semantic claim");
      return true;
    } catch {
      return false;
    }
  }
  const tokens = claimTokens(sentence);
  const claimQualities = sentenceQualities(sentence);
  const claimAnchors = Object.keys(claimQualities).length
    ? semanticBindingAnchors(sentence)
    : [];
  const qualitativeTokens = Object.keys(claimQualities).length
    ? qualitativeBindingTokens(sentence)
    : [];
  const nearestSentence = splitTextPassages(reference)
    .map((candidate) => {
      const candidateTokens = claimTokens(candidate);
      return {
        candidate,
        anchorsCovered: semanticAnchorsCovered(claimAnchors, semanticBindingAnchors(candidate)),
        bindingCovered: semanticCoverageSufficient(qualitativeTokens, qualitativeBindingTokens(candidate), true),
        overlap: tokens.filter((token) => candidateTokens.some((candidateToken) => tokensShareStem(token, candidateToken))).length,
      };
    })
    .filter((candidate) => candidate.overlap > 0
      && candidate.anchorsCovered
      && (!qualitativeTokens.length || candidate.bindingCovered))
    .sort((left, right) => right.overlap - left.overlap)[0];
  if (!nearestSentence) return false;
  try {
    assertPolarityParity(sentence, nearestSentence.candidate, "semantic claim");
    return true;
  } catch {
    return false;
  }
}

function safeForestDepletionInference(sentence, trustedEvidence, query) {
  if (forestEvidenceIntent(query)?.kind !== "forest-depletion") return false;
  const claim = normalize(sentence);
  const evidence = normalize(trustedEvidence);
  const boundedConclusion = /\bpraegus\w*[\s\S]{0,120}\bei\s+(?:viita|naita|toeta|kinnita)\w*[\s\S]{0,120}\b(?:otsa\s+(?:saam\w*|saada|saavat)|saaks\s+(?:(?:peagi|lahiajal)\s+)?otsa|kadum\w*|havim\w*)\b/u.test(claim)
    || /\bei\s+(?:viita|naita|toeta|kinnita)\w*[\s\S]{0,100}\b(?:peatset?|lahiaja\w*)\s+(?:metsa\s+)?(?:kadum|havim)\w*/u.test(claim);
  const dimensions = [/\bpindala\w*/u, /\btagavara\w*/u, /\bvanus\w*|vanuselis\w*/u];
  const multipleIndicators = /\b(?:pusi\w*|seisund\w*)\b/u.test(claim)
    && /\bei\s+kirjelda\w*[\s\S]{0,40}\buks\s+naitaj\w*/u.test(claim)
    && dimensions.every((pattern) => pattern.test(claim) && pattern.test(evidence))
    && /\bokoloogili\w*\s+seisund\w*/u.test(evidence);
  const measurementScope = /\b(?:mootmis\w*|moodet\w*|naitaj\w*)\b/u.test(claim)
    && /\b(?:andmeaast\w*|hetkeseis\w*)\b/u.test(claim)
    && /\b(?:mitte\s+kindlat\s+tulevikuprognoos\w*|ega\s+anna\s+uksinda\s+kindlat\s+prognoos\w*)\b/u.test(claim)
    && /\b(?:19|20)\d{2}\b/u.test(evidence);
  const categoricalForecast = /\b(?:kunagi|kindlasti|alati|voimatu|mitte\s+mingil\s+juhul)\b/u.test(claim)
    || /\bmets\w*\s+ei\s+saa\s+otsa\b/u.test(claim);
  const stableStock = /\b(?:kasvava\s+metsa\s+tagavara|metsa\s+(?:kogu)?tagavara|metsatagavara|metsavaru)\w*[\s\S]{0,100}\b(?:stabiil\w*|pusi\w*)\b/u.test(evidence);
  const measuredArea = /\bmetsamaa\w*[\s\S]{0,140}\b\d+(?:\s+\d+)?\s*(?:protsent|miljon\w*\s+hektar\w*|hektar\w*)\b/u.test(evidence);
  return (boundedConclusion || multipleIndicators || measurementScope) && !categoricalForecast && stableStock && measuredArea;
}

function safeTaxonomyNegationInference(sentence, trustedEvidence, query) {
  const claim = normalize(sentence);
  const evidence = normalize(trustedEvidence);
  const requestedComparison = /\bsmi\b/u.test(normalize(query)) && /\bmetsaandm/u.test(normalize(query));
  const boundedConclusion = /\b(?:smi\b[\s\S]{0,80}ei\s+ole[\s\S]{0,60}metsaandm\w*\s+sunonuum|metsaandm\w*[\s\S]{0,80}ei\s+ole[\s\S]{0,60}smi\s+sunonuum|ei\s+ole\s+metsaandm\w*\s+smi\s+sunonuum)\b/u.test(claim);
  const broaderEvidence = /\bmetsaandm\w*[\s\S]{0,80}\b(?:katusmoist|laiem)\w*/u.test(evidence);
  return requestedComparison && boundedConclusion && broaderEvidence && /\bsmi\b/u.test(evidence);
}

export function safeSemanticInference(sentence, trustedEvidence, query) {
  return safeForestDepletionInference(sentence, trustedEvidence, query)
    || safeTaxonomyNegationInference(sentence, trustedEvidence, query);
}

function applicableClaimCitations(citations, text, { scopedCitations }) {
  if (!scopedCitations?.size) return citations;
  return citations.filter((citation) => guidanceEvidenceAppliesToClaim(scopedCitations.get(citation), text));
}

// Keep probability attached to a cause and its effect in one cited sentence.
// The general token and trend checks cannot tell who caused what or how sure
// the source was. These bindings cover explicit Estonian explanation forms.
const CAUSAL_LINK = /(?<!\p{L})(?:tingitud|tingituna|tõttu|tagajärjel|põhjusta(?:b|vad|s|sid|da|nud|tud|ks)|tulene(?:b|vad|s|sid))(?!\p{L})/giu;
const CAUSAL_CLAUSE_BOUNDARY = /,(?![ \t]*(?:mis\b|aga[ \t]+ka\b))|(?<=\s)(?:kuid|ent|seevastu|aga(?![ \t]+ka\b))(?=\s)/iu;
const CAUSAL_OBSERVATION = /(?<!\p{L})(?:vähen(?:eb|es|enud)|suuren(?:eb|es|enud)|kahan(?:eb|es|enud)|lang(?:eb|es|enud)|kasv(?:ab|as|anud)|tõus(?:eb|is|nud)|kuiva(?:b|s|sid|nud)|hukku(?:b|s|sid|nud))(?!\p{L})/giu;
const CAUSAL_POSTPOSITIONS = new Set(["tingituna", "tõttu", "tagajärjel"]);
const CAUSAL_AUXILIARIES = new Set(["on", "oli", "olid", "ole", "olla", "oleks", "olnud", "et", "mis"]);
const CAUSAL_QUALIFIERS = new Map([
  ...["võib", "võivad", "võis", "võisid", "võib-olla", "võimalik", "pruugi"].map((word) => [word, 0]),
  ...["tõenäoliselt", "arvatavasti", "ilmselt", "oletatavasti", "eeldatavasti", "nähtavasti"].map((word) => [word, 1]),
  ...["kindlasti", "kindlalt", "kahtlemata", "vaieldamatult"].map((word) => [word, 2]),
]);

function causalArgument(tokens) {
  return tokens.filter((token) => token.length >= 3 && !CLAIM_STOPWORDS.has(token)
    && !CAUSAL_AUXILIARIES.has(token) && !CAUSAL_QUALIFIERS.has(token))
    .map((word) => ({ word, stem: claimTokens(word)[0] || word }));
}

function causalArgumentCovered(required, candidates) {
  return required.every(({ word, stem }) => candidates.some((candidate) => (
    tokensShareStem(stem, candidate.stem) || atomicTokensShareInflection(word, candidate.word)
  )));
}

function causalCertainty(boundaries) {
  let strength = 2;
  for (const [words, step] of boundaries) {
    for (let index = step === 1 ? 0 : words.length - 1; words[index]; index += step) {
      const word = words[index];
      if (CAUSAL_AUXILIARIES.has(word)) continue;
      const qualifier = CAUSAL_QUALIFIERS.get(word);
      if (qualifier === undefined) break;
      if (qualifier === 2) return 2;
      strength = Math.min(strength, qualifier);
    }
  }
  return strength;
}

export function causalPropositions(sentence) {
  const propositions = [];
  for (const clause of sentence.split(CAUSAL_CLAUSE_BOUNDARY)) {
    const links = clause.matchAll(CAUSAL_LINK);
    const link = links.next().value;
    if (!link) continue;
    if (!links.next().done) {
      propositions.push(null);
      continue;
    }
    const marker = link[0].toLocaleLowerCase("et");
    const before = clause.slice(0, link.index);
    const after = clause.slice(link.index + link[0].length);
    const left = entityTextTokens(before);
    const right = entityTextTokens(after);
    const boundaries = [[left, -1], [left, 1], [right, 1]];
    let cause = left;
    let effect = right;
    if (CAUSAL_POSTPOSITIONS.has(marker)) {
      // "[The growth] decreased [probably due to droughts]" places both
      // arguments before the postposition. "Due to droughts, it decreased"
      // keeps them on opposite sides.
      let endOfObservation = 0;
      for (const observation of before.matchAll(CAUSAL_OBSERVATION)) {
        endOfObservation = observation.index + observation[0].length;
      }
      if (endOfObservation) {
        cause = entityTextTokens(before.slice(endOfObservation));
        effect = [...entityTextTokens(before.slice(0, endOfObservation)), ...right];
        boundaries.push([cause, 1]);
      }
    } else if (marker === "tingitud" || marker === "põhjustatud" || marker.startsWith("tulene")) {
      // "The growth decreased, which was probably due to droughts."
      cause = right;
      effect = left;
    }
    cause = causalArgument(cause);
    effect = causalArgument(effect);
    propositions.push(cause.length && effect.length ? {
      cause, effect, strength: causalCertainty(boundaries), negated: hasOrdinaryNegation(clause),
    } : null);
  }
  return propositions;
}

function assertCausalCertainty(claimSentences, evidenceSentences, label) {
  const claims = claimSentences
    .filter((sentence) => !evidenceSentences.includes(sentence))
    .flatMap(causalPropositions);
  if (!claims.length) return;
  const witnesses = evidenceSentences.flatMap(causalPropositions).filter(Boolean);
  if (claims.some((claim) => !claim || !witnesses.some((witness) => (
    claim.strength <= witness.strength && claim.negated === witness.negated
      && causalArgumentCovered(claim.cause, witness.cause)
      && causalArgumentCovered(claim.effect, witness.effect)
  )))) throw new Error(`LLM ${label} has no cited causal witness at the asserted certainty`);
}

const RESTRICTED_CLAIM_SIGNAL = /(?<![\p{L}\p{N}])(?:ainult|üksnes|alati|täpselt)(?![\p{L}\p{N}])/iu;
const RESTRICTED_CLAIM_TOKEN = /\p{L}+(?:-\p{L}+)*|\d+(?:[.,]\d+)?|[^\s]/gu;
const DIRECTION_OR_ABSENCE_ENDING = /(?:sse|st|lt|le|ni|ta)$/u;

function restrictedClaimTokens(sentence) {
  return sentence.normalize("NFKC").toLocaleLowerCase("et").match(RESTRICTED_CLAIM_TOKEN) || [];
}

function onlyQualifier(token) {
  return token === "ainult" || token === "üksnes";
}

function restrictedClaimAt(tokens) {
  return tokens.findIndex((token, index) => {
    if (token === "alati") return true;
    if (onlyQualifier(token)) return tokens[index - 1] !== "mitte";
    if (token !== "täpselt") return false;
    // Unknown spellings in this bounded count frame are still subject to
    // exact local support. They cannot fall through as ordinary prose.
    for (let cursor = index + 1; cursor < Math.min(index + 6, tokens.length); cursor += 1) {
      const next = tokens[cursor];
      if (next === "korraga") return cursor > index + 1;
      if (!/^(?:\p{L}+|\d+(?:[.,]\d+)?)$/u.test(next)) return false;
    }
    return false;
  });
}

function neutralAttributionEnd(tokens, start) {
  let end = start;
  while (end - start < 4 && ATTRIBUTION_PREFIX_TOKENS.has(tokens[end])) end += 1;
  return end > start && ["andmetel", "andmeil", "järgi"].includes(tokens[end]) ? end + 1 : -1;
}

function restrictedWitnessClauses(sentence) {
  const tokens = restrictedClaimTokens(sentence);
  const clauses = [tokens];
  if (tokens.includes("täpselt") || numberOccurrences(sentence).length
    || hasModalPolarity(sentencePolarity(sentence))) return clauses;

  // Only provenance wording can be removed here. The generic punctuation
  // and modal splitters also separate dependent conditions and cannot prove
  // that they are safe to drop from a restricted factual claim.
  const prefixEnd = neutralAttributionEnd(tokens, 0);
  if (prefixEnd > 0) {
    const start = [",", ":"].includes(tokens[prefixEnd]) ? prefixEnd + 1 : prefixEnd;
    clauses.push(tokens.slice(start));
  }
  const lastComma = tokens.lastIndexOf(",");
  if (lastComma > 0 && tokens.at(-1) === "."
    && neutralAttributionEnd(tokens, lastComma + 1) === tokens.length - 1) {
    clauses.push([...tokens.slice(0, lastComma), "."]);
  }
  return clauses;
}

function assertRestrictedClaimSupport(claimSentences, evidenceSentences, label) {
  let candidates;
  for (const sentence of claimSentences) {
    if (!RESTRICTED_CLAIM_SIGNAL.test(sentence)) continue;
    const required = restrictedClaimTokens(sentence);
    const at = restrictedClaimAt(required);
    if (at < 0) continue;
    candidates ||= evidenceSentences.filter((candidate) => RESTRICTED_CLAIM_SIGNAL.test(candidate))
      .flatMap(restrictedWitnessClauses);
    // Keep the modifier at the same operation within an intact clause.
    // Another statement's modifier or a reordered set of the same words
    // is not a witness. Local inflection cannot change direction or absence.
    const supported = candidates.some((candidate) => candidate.length === required.length
      && required.every((token, index) => token === candidate[index]
        || (index === at && onlyQualifier(token) && onlyQualifier(candidate[index]))
        || (index < at
          && !DIRECTION_OR_ABSENCE_ENDING.test(token) && !DIRECTION_OR_ABSENCE_ENDING.test(candidate[index])
          && atomicTokensShareInflection(token, candidate[index]))));
    if (!supported) throw new Error(`LLM ${label} has an unbound factual qualifier`);
  }
}

export function assertClaimGrounding(
  rawText,
  citations,
  draft,
  label,
  query = "",
  validationContext,
) {
  const text = spelledCountsAsDigits(rawText);
  if (!citations.length) throw new Error(`LLM ${label} has no citations`);
  if (!hasCompleteSentenceEnding(text)) throw new Error(`LLM ${label} ends with an incomplete sentence`);
  const applicable = applicableClaimCitations(citations, text, validationContext);
  if (!applicable.length) throw new Error(`LLM ${label} cites a source outside its evidence scope`);
  const trustedEvidence = sourceEvidence(validationContext.evidencePack, applicable, query, validationContext);
  const evidenceSentences = splitTextPassages(trustedEvidence);
  const claimSentences = splitTextPassages(text);
  const claims = numberOccurrences(text);
  if (forestEvidenceIntent(query)?.kind === "protected-forest-share" && claims.length) {
    const claim = normalize(text);
    const strictMeasure = /\brang\w*\s+kaits\w*/u.test(claim);
    const projectedScope = /\bprojekteeritav\w*\s+al\w*/u.test(claim)
      && !/\b(?:ei\s+holma|ei\s+sisalda|ilma|valja\s+arvatud)\b[\s\S]{0,80}\bprojekteeritav\w*/u.test(claim);
    if (strictMeasure && /\bprojekteeritav\w*/u.test(normalize(trustedEvidence)) && !projectedScope) {
      throw new Error(`LLM ${label} omits or reverses the strict-protection measure's projected-area scope`);
    }
  }
  const evidence = claims.length ? numberOccurrences(trustedEvidence) : [];
  const semanticUnits = claimSentences.reduce((total, sentence) => {
    const modalUnits = coordinatedModalClauses(sentence).filter((clause) => (
      hasModalPolarity(sentencePolarity(clause))
    )).length;
    return total + Math.max(1, modalUnits);
  }, 0);
  consumeGroundingWork(
    validationContext,
    claims.length,
    evidence.length,
    evidenceSentences.length,
    semanticUnits,
  );
  assertRestrictedClaimSupport(claimSentences, evidenceSentences, label);
  assertCausalCertainty(claimSentences, evidenceSentences, label);
  // Polarity is an independent binding dimension. Check it before numeric
  // tuple equivalence so a supported value with a reversed trend is rejected
  // for the actual contradiction rather than as a generic paraphrase miss.
  const ordinaryClaimSentences = claimSentences.filter((sentence) => (
    !safeSemanticInference(sentence, trustedEvidence, query)
  ));
  const modalClaimSentences = ordinaryClaimSentences.filter((sentence) => (
    hasModalPolarity(sentencePolarity(sentence))
  ));
  if (modalClaimSentences.length) {
    // Bind every modal passage in this answer field in one assignment. A
    // newline or table separator must not reset evidence-tuple consumption.
    assertModalClauseParity(modalClaimSentences.join(" | "), evidenceSentences, label);
  }
  assertFactualNegationParity(ordinaryClaimSentences, evidenceSentences, label);
  for (const sentence of claimSentences) {
    if (safeSemanticInference(sentence, trustedEvidence, query)) continue;
    const polarity = sentencePolarity(sentence);
    polarity.qualities = sentenceQualities(sentence);
    if (!hasSemanticPolarity(polarity)) continue;
    if (hasModalPolarity(polarity)) continue;
    const tokens = claimTokens(sentence);
    const qualitativeAnchors = Object.keys(polarity.qualities).length
      ? semanticBindingAnchors(sentence)
      : [];
    const qualitativeTokens = Object.keys(polarity.qualities).length
      ? qualitativeBindingTokens(sentence)
      : [];
    const nearestSentence = evidenceSentences
      .map((candidate) => {
        const candidateTokens = claimTokens(candidate);
        return {
          candidate,
          anchorsCovered: semanticAnchorsCovered(qualitativeAnchors, semanticBindingAnchors(candidate)),
          bindingCovered: semanticCoverageSufficient(qualitativeTokens, qualitativeBindingTokens(candidate), true),
          overlap: tokens.filter((token) => candidateTokens.some((candidateToken) => tokensShareStem(token, candidateToken))).length,
        };
      })
      .filter((candidate) => candidate.anchorsCovered
        && (!qualitativeTokens.length || candidate.bindingCovered))
      .sort((left, right) => right.overlap - left.overlap)[0];
    if (!nearestSentence && Object.keys(polarity.qualities).length) {
      throw new Error(`LLM ${label} has an unbound qualitative status`);
    }
    if (nearestSentence) assertPolarityParity(sentence, nearestSentence.candidate, label);
  }
  for (const sentence of claimSentences) {
    if (isSensitiveClaim(sentence)
      && !sensitiveClaimIsVerbatim(sentence, trustedEvidence, query)
      && !sensitiveClaimMatchesEvidence(sentence, trustedEvidence, query)) {
      throw new Error(`LLM ${label} rewrites a sensitive numeric or comparative claim`);
    }
  }
  for (const claim of claims) {
    const clause = numericClause(text, claim);
    const groundedVerbatim = sensitiveClaimIsVerbatim(clause, trustedEvidence, query);
    const grounded = groundedVerbatim || evidence.some((candidate) => candidate.number === claim.number
      && unitsExactlyMatch(claim.units, candidate.units, claim.number)
      && numericBindingMatches(claim, text, candidate, trustedEvidence, evidence, query));
    if (!grounded) throw new Error(`LLM ${label} contains an ungrounded numeric claim (${claim.number})`);
  }

  for (const sentence of ordinaryClaimSentences) {
    if (numberOccurrences(sentence).length) continue;
    const relationshipWitness = relationshipClaimHasPassageWitness(sentence, evidenceSentences, sameAuthorizationScope);
    if (relationshipWitness === false) {
      throw new Error(`LLM ${label} changes an entity relationship from its cited evidence`);
    }
  }

  const trustedTokens = new Set(claimTokens(trustedEvidence));
  const trustedTokenList = [...trustedTokens];
  for (const sentence of claimSentences) {
    // "Current indicators do not support imminent disappearance" is a
    // bounded interpretation rather than a verbatim sentence in an SMI
    // table. Permit only that narrow inference, and only when the cited
    // evidence itself contains both stable stock and measured forest area.
    if (safeSemanticInference(sentence, trustedEvidence, query)) continue;
    const polarity = sentencePolarity(sentence);
    const compoundModal = hasModalPolarity(polarity)
      && coordinatedModalClauses(sentence).filter((clause) => (
        hasModalPolarity(sentencePolarity(clause))
      )).length > 1;
    if (compoundModal) {
      // Per-clause binding already applies stronger one-to-one, distinctive
      // coverage and multiset checks than the generic bag-of-words threshold.
      assertModalClauseParity(sentence, evidenceSentences, label);
      continue;
    }
    const tokens = [...new Set(claimTokens(sentence))];
    if (!tokens.length) continue;
    const supportedTokens = tokens.filter((token) => trustedTokenList.some((candidate) => qualitativeTokensShareStem(token, candidate)));
    const supported = supportedTokens.length;
    const reviewedContract = ["reviewed-official-source", "reviewed-forestry-knowledge"].includes(draft.evidence?.kind);
    const required = Math.max(1, Math.ceil(tokens.length * (reviewedContract ? 0.375 : 0.5)));
    if (supported < required) {
      const missing = tokens.filter((token) => !supportedTokens.includes(token)).slice(0, 5).join(",");
      throw new Error(`LLM ${label} is not sufficiently supported by its cited evidence (${supported}/${tokens.length}; ${missing})`);
    }
    const nearestSentence = evidenceSentences
      .map((candidate) => {
        const candidateTokens = claimTokens(candidate);
        return {
          candidate,
          overlap: tokens.filter((token) => candidateTokens.some((candidateToken) => tokensShareStem(token, candidateToken))).length,
        };
      })
      .sort((left, right) => right.overlap - left.overlap)[0];
    const strictPolarity = hasSemanticPolarity(polarity);
    if (nearestSentence && (nearestSentence.overlap / tokens.length >= 0.75 || strictPolarity)) {
      if (hasModalPolarity(polarity)) assertModalClauseParity(sentence, evidenceSentences, label);
      else assertPolarityParity(sentence, nearestSentence.candidate, label);
    }
  }
}

export function rebindGroundedCitations(text, citations, draft, label, query, evidencePack, validationContext) {
  let retained = [...new Set((citations || []).map(Number).filter((citation) => (
    Number.isInteger(citation) && citation > 0
  )))].slice(0, 10);
  const context = validationContext || groundingValidationContext(evidencePack);
  if (context.scopedCitations) retained = applicableClaimCitations(retained, spelledCountsAsDigits(text), context);
  const supportCache = context.citationSupportCache || new Map();
  context.citationSupportCache = supportCache;
  const supports = (candidateCitations, candidateText = text) => {
    if (!candidateCitations.length) return false;
    const cacheKey = `${candidateCitations.join(",")}:${query}:${candidateText}`;
    if (supportCache.has(cacheKey)) return supportCache.get(cacheKey);
    if (context.citationBindingProbes >= MAX_CITATION_BINDING_PROBES) throw groundingWorkloadError();
    context.citationBindingProbes += 1;
    try {
      // Every attribution is checked against the same raw-source windows.
      assertClaimGrounding(
        candidateText,
        candidateCitations,
        draft,
        `${label} citation binding`,
        query,
        context,
      );
      supportCache.set(cacheKey, true);
      return true;
    } catch (error) {
      if (error?.code === "LLM_GROUNDING_WORK_LIMIT") throw error;
      supportCache.set(cacheKey, false);
      return false;
    }
  };

  if (!supports(retained)) return [];
  const propositionUnits = splitTextPassages(text)
    .filter(hasCompleteSentenceEnding)
    .slice(0, MAX_SEMANTIC_UNITS_PER_FIELD);
  for (const citation of [...retained].reverse()) {
    // Keep each citation only when it adds distinct grounded content.
    // If removing it leaves every proposition supported, it is redundant.
    const without = retained.filter((candidate) => candidate !== citation);
    if (!without.length || !supports(without)) continue;
    const uniquelySupportsProposition = propositionUnits.some((unit) => (
      supports([citation], unit) && !supports(without, unit)
    ));
    if (!uniquelySupportsProposition) retained = without;
  }
  return retained.length && supports(retained) ? retained : [];
}

