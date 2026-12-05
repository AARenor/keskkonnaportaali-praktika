import { acceptedClaim } from "./delivered-outcome.mjs";
import { evidencePackMatchesSources } from "./evidence-pack.mjs";
import { answersAskedDuration, asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { DOMAIN_ROOTS, forestEvidenceIntent, normalize, queryTerms, textHasQueryRoot } from "./search_query_terms.mjs";
import { answersAskedHectares, citedDefinitionExpansion, namesAskedAreaKind, namesDefinitionTerm, statesAskedAge, statesAskedTime } from "./answer_coverage.mjs";
import { comparisonSubjectCoverage } from "./comparison_query.mjs";
import { conditionalDifferenceCoverage } from "./conditional_difference.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import {
  MAX_ANSWER_INTRO_CHARS,
  MAX_ANSWER_PART_CHARS,
  MAX_ANSWER_TOTAL_CHARS,
} from "./llm-budget.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { glossaryAvoidHits } from "./forestry-glossary.mjs";
import { classifyForestryGeographyScope, normalizeMunicipalityText } from "./municipalities.mjs";
import { citedPropositionCoverage, openAnswerOnlyRepeatsRequestedFunction, requestsFunction } from "./open_question_alignment.mjs";
import {
  reviewAnswerShape,
  reviewEvidenceShape,
  reviewRejectionShape,
  reviewTextShape,
  reviewTraceState,
  SHADOW_CHECK_PATTERN,
} from "./llm_validation_state.mjs";
import {
  assertAnswerNumericWorkload,
  assertClaimGrounding,
  checkCodeFromMessage,
  claimTokens,
  failCheck,
  groundingValidationContext,
  numberOccurrences,
  protectedDirectIntro,
  rebindGroundedCitations,
  rejectionWithText,
  reviewTraceEnabled,
  spelledCountsAsDigits,
  tokensShareStem,
  validCitations,
} from "./llm_claim_grounding.mjs";

// A length bound is a sanity limit, never a knife: text that runs past it is
// cut back to its last complete sentence, and text with no sentence boundary is
// kept whole, because a fragment in the middle of a sentence is rejected by
// every grounding check and the reader loses the answer entirely.
function trimToCompleteSentence(text, maximumLength) {
  if (text.length <= maximumLength) return text;
  const window = text.slice(0, maximumLength);
  const boundary = Math.max(
    window.lastIndexOf(". "),
    window.lastIndexOf("! "),
    window.lastIndexOf("? "),
    window.lastIndexOf("."),
    window.lastIndexOf("!"),
    window.lastIndexOf("?"),
  );
  return boundary > 0 ? window.slice(0, boundary + 1).trim() : text;
}

function cleanGeneratedText(value, maxLength) {
  const cleaned = String(value || "")
    .replace(/\s*\[(?:\s*\d+\s*(?:,\s*\d+\s*)*)\]/gu, "")
    .replace(/[\t\r\n\u2028\u2029]+/gu, "; ")
    .replace(/\s+/gu, " ")
    .trim();
  return trimToCompleteSentence(cleaned, maxLength);
}
function hasNationalSampleMethod(text) {
  const passage = normalize(text);
  return /\bvalikuuring\w*\b/u.test(passage)
    && /\bproovitukk\w*\b/u.test(passage)
    && /\bstatistili\w*\b/u.test(passage)
    && /\b(?:uleriigil\w*|ule\s+eestilin\w*|kogu\s+eesti\w*|uldistat\w*)\b/u.test(passage)
    && !/\b(?:ei\s+ole|pole)\b[\s\S]{0,100}\b(?:valikuuring|proovitukk|statistili)\w*/u.test(passage);
}

// How a question is asked is not what it asks about: "kui kiiresti peab ...
// tegema" is answered by "ühe aasta jooksul", which repeats none of these words.
const QUESTION_FORM_ROOTS = new Set([
  "millal", "mitu", "kaua", "pikalt", "kiiresti", "tegema", "olema", "olla", "pean", "peab", "aja", "ajaks",
  // Words that set the scene ("leidsin oma metsast", "eelmine omanik oli juba")
  // or ask for a choice ("milliseid valida"), not the subject being asked about.
  "eelmine", "veel", "juba", "nuud", "seal", "oma", "leidsin", "ostsin", "milliseid", "millist", "missuguseid", "missugust", "valida",
  "joua", "jouan", "jouab",
  "jatta", "jatma", "votta", "maha", "minna", "tulla", "jaab", "jaada", "kirjas", "vaatama", "korda", "enne",
  // Who is asking and how much ("mul", "minu", "paar puud"), and the asking
  // verb itself ("tegeleb", "tahan"), name no subject the answer must repeat.
  "mul", "minu", "mu", "sul", "sinu", "meil", "meie", "teil", "paar", "moni", "monda",
  "tahan", "tahaks", "soovin", "tegeleb", "tegelevad",
  // "SMI definitsioon", "mida tähendab": the answer defines, it need not say so.
  "definitsioon", "moiste", "tahendus", "tahendab",
  "koige", "levinu", "levinum",
]);

// In an open cause/effect question "võib" expresses possibility, not legal
// permission. Other modal questions keep the existing permission checks.
export function isCausalModalQuestion(query) {
  const text = normalize(query);
  return /^mis\s+voib\b/u.test(text)
    && /\b(?:pohjust|mojuta|vahenda|suurenda|tekita|soodusta|ohusta)\w*/u.test(text);
}

export function joinListLead(payload) {
  const intro = String(payload?.intro || "").trim();
  const parts = Array.isArray(payload?.parts) ? payload.parts : [];
  const next = String(parts[0]?.text || "").trim();
  if (!intro.endsWith(":") || !next) return payload;
  const citations = [...new Set([
    ...(Array.isArray(payload.intro_citations) ? payload.intro_citations : []),
    ...(Array.isArray(parts[0].citations) ? parts[0].citations : []),
  ])];
  return { ...payload, intro: `${intro} ${next}`, intro_citations: citations, parts: parts.slice(1) };
}

const SAYS_SOURCES_DO_NOT_ANSWER = /\b(?:(?:esitatud|antud|need|kaasa\s+antud)\s+)?(?:toend\w*|evidence\w*)\s+(?:ei|pole)\b|\b(?:nende|nendest|selle)\s+toendi\w*\s+(?:pohjal|alusel)\s+ei\s+(?:saa|ole)\b|\bevidence\w*\b/u;

// Estonian stems change in inflection and compounds ("kataster" → "katastri-
// tunnus"), so a long root also counts when a word starts with its first
// letters: at least five, and all but the last three.
function answerHasRoot(answer, root) {
  if (textHasQueryRoot(answer, root)) return true;
  if (root === "parast" && /\b(?:jarel|jargselt)\b/u.test(answer)) return true;
  if (/^(?:info|teav)/u.test(root) && /\bandm\w*/u.test(answer)) return true;
  if (/^pohjust/u.test(root) && /\b(?:tingitud|tulen\w*)\b/u.test(answer)) return true;
  // A causal effect such as drying or death describes damage without needing
  // to repeat the verb used in the question.
  if (/^kahjust/u.test(root)
    && /\b(?:pohjust|tekita|kaasne)\w*/u.test(answer)
    && /\b(?:kuiv|sure|hukku|havi|vigast|kahjust)\w*/u.test(answer)) return true;
  // An expiry can be stated as a period of validity from a named starting
  // event. The start and duration are both required; a start date alone is
  // not an expiry date.
  if (/^aeguv/u.test(root)
    && /\b(?:kehtib|kehtivad)\b/u.test(answer)
    && /\b(?:alates|parast)\b/u.test(answer)
    && /\b(?:\d+|uks|uhe|kaks|kolm|neli|viis|kuus|seitse|kaheksa|uheksa|kumme)\s+(?:aasta|kuu|paev|nadal)\w*\b/u.test(answer)) return true;
  // SMI states forest age and stock per "puistu" (forest stand).
  if (root === "mets" && /\bpuistu\p{L}*/u.test(answer)) return true;
  // "pesitsusperiood", "pesitsusrahu" and "pesitsemise aeg" name the same season.
  if (/^pesits/u.test(root) && /\bpesits\p{L}*/u.test(answer)) return true;
  // Going somewhere on foot is "viibimine" or "liikumine" in the law.
  if (/^matka/u.test(root) && /\b(?:viibi|liiku)\p{L}*/u.test(answer)) return true;
  if (/^lai(?:ad|a|u|uga|us)?$/u.test(root)
    && /\blai(?:us|use|usi|ust|une|used|uga)?\b/u.test(answer)) return true;
  // "Mõõdetakse", "mõõdetuna" and "mõõtmine" are one verb; t and d alternate.
  if (/^moot/u.test(root) && /\bmoo[dt]\p{L}*/u.test(answer)) return true;
  if (/^to(?:o|od|id|ode)$/u.test(root)
    && /\bto(?:o|od|ode|id|oga|oks|ost|osse|odest|odele)\b/u.test(answer)) return true;
  // A long compound is answered by its first part: "pesitsusperioodil" by
  // "pesitsusrahu", "pesitsusajal".
  if (root.length >= 12 && new RegExp(`\\b${root.slice(0, 8)}\\p{L}*`, "u").test(answer)) return true;
  if (root.length < 7) return false;
  const prefix = root.slice(0, Math.max(5, root.length - 3));
  return new RegExp(`\\b${prefix}\\p{L}*`, "u").test(answer);
}

function answerHasQuestionRoot(answer, root, query) {
  if (root !== "mets" || textHasQueryRoot(query, root)) return answerHasRoot(answer, root);
  // Retrieval adds the broad forest root for species and stand words. It is
  // context, not a word the answer must literally contain. Keep the actual
  // word that produced it, so a generic forest fact cannot answer a species
  // question.
  return normalize(query).split(/\s+/u)
    .filter((word) => word.length >= 3 && queryTerms(word).includes(root))
    .some((word) => answerHasRoot(answer, word));
}

function askedEstonianPlace(query) {
  const scope = classifyForestryGeographyScope(query);
  const identity = scope.kind === "estonian-region"
    ? scope.identity
    : scope.kind === "reviewed-municipality" && scope.municipality?.status === "exact"
      ? scope.municipality.identity
      : "";
  const base = normalizeMunicipalityText(identity).replace(/\s+(?:maakond|vald|linn)$/u, "").replace(/\s+/gu, "");
  return base.length >= 3 ? base : "";
}

export function answersAskedEstonianPlace(query, text) {
  const place = askedEstonianPlace(query);
  return !place || normalizeMunicipalityText(text).replace(/\s+/gu, "").includes(place);
}

const IMPACT_QUESTION = /\b(?:mojutab|mojutavad|moju)\b/u;
const IMPACT_RELATION = /\b(?:moju|muut|suuren|vahen|kaasne|kahjust|halven|paran|tihenda|tekita|pohjusta|soodusta|ohusta|moodusta)\w*/u;
const CHANGE_DIRECTION = /\b(?:suuren|vahen|kahan|lang|pusi|nooren|vananen|eri\s+suun|samaaeg)\w*/u;
const IMPACT_COORDINATION = / (?:ja|ning) /u;
const INESSIVE_WORD = /[aeiou]s$/u;

export function isImpactProcessNoun(word) {
  return word.endsWith("mist") && (IMPACT_RELATION.test(word) || CHANGE_DIRECTION.test(word));
}

function recognizedFacetRoot(root) {
  if (DOMAIN_ROOTS.has(root)) return root;
  const stem = root.replace(/[aeiu]$/u, "");
  return DOMAIN_ROOTS.has(stem) ? stem : "";
}

function coordinatedImpactCauses(head, tail, predicate) {
  if (predicate !== "mojutavad" || !(head === "kuidas" || head.startsWith("kuidas "))) return null;
  const verbFirst = head === "kuidas";
  const factors = (verbFirst ? tail : head.slice("kuidas ".length)).split(IMPACT_COORDINATION);
  if (factors.length < 2 || factors.length > 3) return null;
  let effect = tail;
  if (verbFirst) {
    // The subject list precedes one common object. A multiword final
    // subject here has no certain boundary with that object.
    const last = factors.pop();
    const boundary = last.indexOf(" ");
    if (boundary < 1) return null;
    factors.push(last.slice(0, boundary));
    if (factors.some((word) => word.includes(" ") || queryTerms(word).at(0) !== word)) return null;
    effect = last.slice(boundary + 1);
  } else if (IMPACT_COORDINATION.test(effect)) return null;
  const words = effect.split(" ");
  let boundary = words.length;
  while (boundary > 1 && INESSIVE_WORD.test(words[boundary - 1])) boundary -= 1;
  // An agreeing locative phrase is a separate requested setting. Leave
  // other qualifiers in the object so an unmatched one cannot disappear.
  const condition = words.length - boundary >= 2 ? words.slice(boundary).join(" ") : "";
  if (condition) effect = words.slice(0, boundary).join(" ");
  const targets = condition ? [...factors, condition] : factors;
  const facets = targets.map(queryTerms);
  if (!queryTerms(effect).length || facets.some((roots) => !roots.length)) return null;
  return { direction: "causes", predicate, effect, targets, facets, condition,
    conditionIndex: condition ? targets.length : null };
}

export function coordinatedImpactFacets(query, { verbFirst = false } = {}) {
  const normalized = normalize(query);
  const frame = IMPACT_QUESTION.exec(normalized);
  if (!frame) return null;
  const tail = normalized.slice(frame.index + frame[0].length).trim();
  const targets = tail.split(IMPACT_COORDINATION);
  if (targets.some(requestsFunction)) return null;
  let head = normalized.slice(0, frame.index).trim();
  const inverse = verbFirst ? coordinatedImpactCauses(head, tail, frame[0]) : null;
  if (inverse) return inverse;
  if (targets.length < 2) return null;
  let causeRoots = queryTerms(head);
  if (!causeRoots.length && verbFirst && frame[0] !== "moju") {
    // Use this form only when the first two words mark a standalone
    // nominative subject and a partitive object. Do not guess tied roles.
    const operands = targets[0].split(" ");
    if (operands.length !== 2 || !/[aeiou]t$/u.test(operands[1])) return null;
    [head, targets[0]] = operands;
    causeRoots = queryTerms(head);
    if (causeRoots.length !== 1 || causeRoots[0] !== head) return null;
  }
  const facets = targets.map(queryTerms);
  if (!causeRoots.length || facets.some((roots) => !roots.length)) return null;
  return { head, predicate: frame[0], causeRoots, targets, facets };
}

export function coordinatedImpactCoverage(query, text) {
  const impact = coordinatedImpactFacets(query);
  if (!impact) return null;
  const { head, causeRoots, facets } = impact;
  const primaryRoot = causeRoots.reduce((longest, root) => root.length > longest.length ? root : longest, "");
  const subject = head.split(" ").find((word) => queryTerms(word).includes(primaryRoot)) || primaryRoot;
  const claims = splitTextPassages(text).map(normalize).filter((claim) => (
    answerHasRoot(claim, subject) && IMPACT_RELATION.test(claim)
  )).map((text) => ({ text, roots: new Set(queryTerms(text)) }));
  const missing = facets.flatMap((roots, index) => {
    if (claims.some((claim) => roots.every((root) => (
      answerHasRoot(claim.text, root) || claim.roots.has(recognizedFacetRoot(root))
    )))) return [];
    // The label in the public/cached note is a known topic or ordinal,
    // never a copied fragment of the (potentially personal) search string.
    const label = roots.length === 1 ? recognizedFacetRoot(roots[0]) : "";
    return [label ? `„${label}“` : `nr ${index + 1}`];
  });
  return { covered: facets.length - missing.length, missing };
}

// Asking why an observation is useful does not require the answer to repeat
// the act of observing. Other actions, such as treating or removing something,
// are not interchangeable with observation and keep the normal coverage rule.
const OBSERVATION_ACTION = /^(?:jalg(?:ida|ima|ides)|seir(?:ata|ama|ates)|kontroll(?:ida|ima|ides)|uur(?:ida|ima|ides)|vaadel(?:da|ma|des)|vaata(?:ma|mine)|moot(?:a|ma|es)|hinn(?:ata|ama|ates)|analuus(?:ida|ima|ides))$/u;
const WHY_AUXILIARY = /^(?:miks|tasub|tasuks|peaks(?:in|id|ime|ite)?|tuleks|tuleb|vajalik|oluline)$/u;
const CAUSAL_OUTCOME = /^(?:pohjust|tekita|kaasne|tulene|soodusta|ohust|kahjust|levi|suuren|vahen|kahan|halven|paran|havi|hukku|sure|kuiv)\w*(?:b|vad|da|ta|ma|takse|nud)$/u;
const PROCESS_VERB_ENDING = /^(?:b|vad|da|ta|ma|takse|nud)$/u;

function observationTopicCovered(clause, root, query) {
  if (root === "jarel" || root === "parast") {
    const asked = query.split(/\s+/u);
    const at = asked.indexOf(root);
    const event = root === "jarel" ? asked[at - 1] : asked[at + 1];
    if (at >= 0 && event && queryTerms(event).length) {
      const words = clause.split(/\s+/u);
      return words.some((word, index) => (
        (word === "parast" && words[index + 1] && answerHasRoot(words[index + 1], event))
        || ((word === "jarel" || word === "jargselt") && words[index - 1] && answerHasRoot(words[index - 1], event))
      ));
    }
  }
  if (answerHasQuestionRoot(clause, root, query)) return true;
  // Some process nouns are derived from verbs, for example a word ending
  // in "ikut" can name the process expressed by a verb ending in "ida".
  const stem = root.replace(/k(?:ut|us|ust|ule|uga|u|s|id|ite|ist|ile)?$/u, "");
  return stem !== root && stem.length >= 4
    && clause.split(/\s+/u).some((word) => (
      word.startsWith(stem) && PROCESS_VERB_ENDING.test(word.slice(stem.length))
    ));
}

function observationReasonClauses(sentence) {
  const clauses = [];
  let previous = "";
  for (const rawPart of sentence.split(/[,;:]/u)) {
    const part = normalize(rawPart);
    if (/^(?:sest|kuna|mistottu|seetottu)\s+(?:ta|tema|nad|need|see|sealt)\b/u.test(part) && previous) {
      clauses.push(`${previous} ${part}`);
    }
    const tokens = part.split(/\s+/u);
    let start = 0;
    for (let index = 0; index + 2 < tokens.length; index += 1) {
      if (!/^(?:ja|ning)$/u.test(tokens[index])
        || !/^[a-z]{3,}$/u.test(tokens[index + 1])
        || !/^(?:voib|saab|on|oli|[a-z]{3,}(?:b|vad|takse))$/u.test(tokens[index + 2])) continue;
      clauses.push(tokens.slice(start, index).join(" "));
      start = index + 1;
    }
    previous = tokens.slice(start).join(" ");
    clauses.push(previous);
  }
  return clauses;
}

function observationReasonCoverage(text, query) {
  const asked = normalize(query);
  if (!/^miks\s/u.test(asked) || /\d|\b(?:ei|pole|mitte|kui|juhul|tingimus\w*|tohi\w*|lubat\w*)\b/u.test(asked)) return null;
  const words = asked.split(/\s+/u);
  if (words.filter((word) => OBSERVATION_ACTION.test(word)).length !== 1) return null;
  // Do not turn a negated claim into a positive causal reason. Leave those
  // questions and answers to the existing coverage and grounding checks.
  if (/\b(?:ei|pole|mitte)\b/u.test(normalize(text))) return null;
  const subject = words.filter((word) => !OBSERVATION_ACTION.test(word) && !WHY_AUXILIARY.test(word)).join(" ");
  const roots = queryTerms(subject).filter((root) => !QUESTION_FORM_ROOTS.has(root));
  if (!roots.length || roots.length > 8) return null;
  return splitTextPassages(text).flatMap(observationReasonClauses).some((clause) => {
    const tokens = clause.split(/\s+/u);
    const outcomeAt = tokens.findIndex((word) => CAUSAL_OUTCOME.test(word));
    return outcomeAt >= 0
      && tokens.slice(outcomeAt + 1).some((word) => word.length >= 3)
      && roots.every((root) => observationTopicCovered(clause, root, subject));
  });
}

export function assertAnswerAddressesQuery(text, query, label, options) {
  answerCoverageResult(text, query, label, options);
  return true;
}

const COMPARISON_CONCLUSION = /\b(?:vahe|peamine\s+erinevus|erinev\w*|erinevalt|erineb|erinevad|vorreldes|rohkem|vahem|tugevam\w*|suurem\w*|vaiksem\w*|parem\w*|halvem\w*)\b/u;
// A definition of a data collection is not an answer to a request for the
// kinds of information it contains. The detail must come from the grounded
// answer, not the question or an ordinary label for a collection.
const INFORMATION_KIND_QUESTION = /\b(?:milliseid|millist|mis|missuguseid|missugust)\s+(?:andm\w*|teav\w*|info\w*)\b/u;
const GENERIC_INFORMATION_TOKEN = /^(?:andm|teav|info|registr|andmebaas|andmekogu|sisald|kogut|kogub|sailit|salvest|koond|avalik|ametlik|riiklik|riigi|eesti|asuv|kohta)/u;
function answersInformationKind(text, query) {
  if (!INFORMATION_KIND_QUESTION.test(normalize(query))) return true;
  const requested = claimTokens(normalize(query));
  return claimTokens(normalize(text)).some((token) => !GENERIC_INFORMATION_TOKEN.test(token)
    && !requested.some((word) => tokensShareStem(token, word)));
}

const ROOT_COVERAGE_MISS = "LLM_QUERY_ROOT_COVERAGE_MISS";


// A root can come from a topic substitution rather than the question's own
// word: "talved" maps to kliima in queryTerms. Demanding the normalized word
// ("kliima") rejected correct answers that name the question's own word
// ("talved"). Such a root is satisfied when the answer mentions the query word
// that produced it.
function answerUsesQueryWordBehindRoot(root, query, answer) {
  const words = normalize(query).split(/\s+/u);
  for (const word of words) {
    if (word.length < 4) continue;
    const wordStem = word.replace(/[aeiu]$/u, "");
    if (wordStem === root || wordStem.length < 4) continue;
    if (!queryTerms(word).includes(root)) continue;
    if (textHasQueryRoot(answer, wordStem)) return true;
  }
  return false;
}

function answerCoverageResult(text, query, label = "answer", {
  synthesis = false, allowPartialComparison = false, hasConditionalDifference = false, provePropositions,
} = {}) {
  const answerIntent = forestEvidenceIntent(query);
  const causalModal = isCausalModalQuestion(query);
  const roots = queryTerms(query)
    .filter((root) => !QUESTION_FORM_ROOTS.has(root) && !(causalModal && root === "lubatavus"))
    .slice(0, 6);
  if (!roots.length) return true;
  const answer = normalize(text);
  const asked = normalize(query);
  if (!answersInformationKind(text, query)) {
    throw new Error(`LLM ${label} does not name the requested information`);
  }
  // "Tõend ei ütle …", "evidence ei käsitle …": the model reports that its
  // sources do not answer. That is a no-answer, not an answer, even when the
  // rest of the text is grounded, so it never reaches the reader.
  if (SAYS_SOURCES_DO_NOT_ANSWER.test(answer)) {
    throw new Error(`LLM ${label} says its sources do not answer the question`);
  }
  // A question about Saaremaa or Võru vald is not answered by an Estonia-wide
  // figure. The answer must speak about the place the question names.
  if (!answersAskedEstonianPlace(query, text)) {
    throw new Error(`LLM ${label} does not speak about the place the question names`);
  }
  if (!answersAskedDuration(query, text)) {
    throw new Error(`LLM ${label} does not give the time the question asks for`);
  }
  // "Kui suur, mitu, kui palju" is answered by an amount. A rule about the same
  // place without one ("kaitsealal võib määrata raied") does not answer it.
  if (/\b(?:kui\s+(?:suur|lai|korge|pikk|palju|vana)\w*|mitu|mitme)\b/u.test(asked)
    && !/\d|\b(?:uks|uhe|kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuus|kuue|seitse|seitsme|kaheksa|uheksa|kumme|kumne|sada|saja|tuhat|tuhande|pool|poole)\b/u.test(answer)) {
    throw new Error(`LLM ${label} does not give the amount the question asks for`);
  }
  if (!statesAskedTime(query, text)) {
    throw new Error(`LLM ${label} does not give the time the question asks for`);
  }
  if (!statesAskedAge(query, text)) {
    throw new Error(`LLM ${label} does not give the age the question asks for`);
  }
  if (!answersAskedHectares(query, text)) {
    throw new Error(`LLM ${label} does not give the hectares the question asks for`);
  }
  // Search folds hoiuala, püsielupaik and the zones into "kaitseala", but their
  // rules differ, so the answer must speak about the same kind of area.
  if (!namesAskedAreaKind(query, text)) {
    throw new Error(`LLM ${label} does not speak about the protected area the question names`);
  }
  if (answerIntent?.kind === "protected-forest-share") {
    const hasMeasure = numberOccurrences(text).some((occurrence) => occurrence.units.has("percent") || occurrence.units.has("area"));
    const hasScope = /\betak\b/u.test(answer) && /\bmetsamaa\w*/u.test(answer)
      && /\b(?:19|20)\d{2}\b/u.test(answer)
      && /\bprojekteeritav\w*\s+al\w*/u.test(answer);
    const wrongScope = /\b(?:eesti\s+)?(?:territoorium\w*|maisma\w*|kogupindal\w*)\b/u.test(answer)
      || /\b(?:mittemajandatav\w*|majanduspiirang\w*)\b/u.test(answer)
      || /\b(?:ei\s+holma|ei\s+sisalda|ilma|valja\s+arvatud)\b[\s\S]{0,80}\bprojekteeritav\w*/u.test(answer)
      || /\b(?:ainult|uksnes)\b[\s\S]{0,60}\b(?:kehtestatud|olemasolev\w*)\b/u.test(answer);
    if (!hasMeasure || !hasScope || wrongScope) {
      throw new Error(`LLM ${label} omits the protection measure's year, ETAK forest-land scope or projected-area qualification`);
    }
    return true;
  }
  if (["forest-area", "forest-area-method", "forest-covered-area"].includes(answerIntent?.kind)) {
    const hasAreaConcept = /\b(?:metsamaa\w*|metsaga\s+kaetud|metsasus\w*|metsa\s+pindala|metsade\s+pindala)\b/iu.test(text);
    const hasAreaMeasurement = numberOccurrences(text)
      .some((occurrence) => occurrence.units.has("area") || occurrence.units.has("percent"));
    if (!hasAreaConcept || !hasAreaMeasurement) {
      throw new Error(`LLM ${label} does not give the requested forest-area measurement`);
    }
    if (answerIntent.kind === "forest-area-method") {
      if (!hasNationalSampleMethod(text)) {
        throw new Error(`LLM ${label} does not explain the requested national sample method`);
      }
      return true;
    }
    // A cover question is answered by naming the forest area and its measured
    // share; it does not have to repeat the question's words "osa" or "kaetud".
    if (answerIntent.kind === "forest-covered-area") return true;
  }
  if (answerIntent?.kind === "forest-species-share") {
    // "Millised puuliigid metsades kasvavad?" is answered by naming the species
    // and their shares; it does not have to repeat the verb "kasvavad".
    const namesSpecies = /\b(?:kask|man[dn]|kuusk|haab|lepp|tamm|saar|vaher|pihlak|okaspuu|lehtpuu|enamusp(uu)?liik)\w*/u.test(answer);
    const namesShare = numberOccurrences(text).some((occurrence) => occurrence.units.has("percent"));
    if (!namesSpecies || !namesShare) {
      throw new Error(`LLM ${label} does not name the forest species with their shares`);
    }
    return true;
  }
  if (answerIntent?.kind === "climate-impact") {
    // The question names a climate driver and asks for its effect on forests.
    // Demanding the literal verb "mõjutab" rejected correct answers in the
    // model's own words, so the check follows the claim instead of the wording:
    // a driver, a forest effect and a direction.
    const namesDriver = /\b(?:kliima\w*|pou\w*|kuiv(?!end)\w*|soojen\w*|urask\w*|torm\w*|sadem\w*)\b/u.test(answer);
    const namesEffect = /\b(?:juurdekasv\w*|kasv\w*|kahjust\w*|suremus\w*|seisund\w*|tervis\w*|stress\w*|viljakus\w*|kadu\w*)\b/u.test(answer);
    // "muut" is deliberately absent: the noun "kliimamuutus" already satisfies
    // the driver test, so it would also satisfy the direction test and let a
    // hedge such as "kliimamuutuse mõju ei ole kirjeldatud" through.
    const statesDirection = /\b(?:suuren\w*|vahen\w*|kahan\w*|lang\w*|paran\w*|halven\w*|mojut\w*|ohust\w*|kannat\w*|nouab\w*)\b/u.test(answer);
    if (!namesDriver || !namesEffect || !statesDirection) {
      throw new Error(`LLM ${label} does not connect the climate driver to a forest effect`);
    }
    return true;
  }
  if (answerIntent?.kind === "forest-data-sources") {
    const mentionsSmi = /\b(?:smi|statistilise\s+metsainvent\w*)/iu.test(text);
    const mentionsDataSource = /\b(?:metsa|metsandus|metsainventeerimis)andm\w*|metsaregis\w*/iu.test(text);
    const saysEquivalent = splitTextPassages(text).some((sentence) => {
      const equivalence = /\b(?:sünonüüm\w*|üks\s+ja\s+sama|sama\s+asi|ei\s+ole\s+vahet|on\s+samad?\s+metsaandm\w*|tähendavad?\s+sama)\b/iu.test(sentence);
      const negated = /\b(?:ei\s+ole|pole)(?:\s+[a-zõäöüšž-]+){0,4}\s+(?:sünonüüm\w*|üks\s+ja\s+sama|sama\s+asi)\b/iu.test(sentence);
      return equivalence && !negated;
    });
    const hasSmiRole = /\b(?:valikuuring\w*|proovitükk\w*|statistilis\w*|üleriigil\w*|riiklik\w*)/iu.test(text);
    const hasOtherDataRole = /\b(?:mitmel\s+viisil|katusmõiste\w*|eri\s+allik\w*|metsaregis\w*|kinnistu\w*|eraldis\w*|registr\w*)/iu.test(text);
    if (!mentionsSmi || !mentionsDataSource || saysEquivalent || !hasSmiRole || !hasOtherDataRole) {
      throw new Error(`LLM ${label} does not distinguish the requested forestry data sources`);
    }
    return true;
  }
  if (answerIntent?.kind === "forest-depletion") {
    const addressesDepletion = /\b(?:otsa\s+(?:saam\w*|saada|saavat)|saaks\s+(?:(?:peagi|lahiajal)\s+)?otsa|kadum\w*|kao\w*|havi\w*)\b/u.test(answer);
    const usesStateIndicator = /\b(?:metsamaa\w*|pindala\w*|tagavara\w*|vanus\w*|elurikk\w*|kahjust\w*)\b/u.test(answer);
    const boundsTheConclusion = /\b(?:praegu\w*|praegus\w*|hetkeseis\w*|ei\s+viita|ei\s+naita|ei\s+toesta|mitte\s+(?:kindel|tuleviku)|tulevikuprognoos\w*)\b/u.test(answer);
    if (!addressesDepletion || !usesStateIndicator || !boundsTheConclusion) {
      throw new Error(`LLM ${label} does not answer the bounded forest-depletion question`);
    }
    // The intent-specific checks above cover the idiom and its factual scope.
    // Do not run the generic stem matcher afterwards: Estonian "saab" and
    // "saada" are forms of the same verb but do not share its naive stem.
    return true;
  }
  const hasDirection = CHANGE_DIRECTION.test(answer);
  const ageWords = asked.split(" ");
  // A young recipient of damage is not an age trend. Conversely, an
  // explicit younger-direction request remains a trend even when an adverb
  // prevents the typed intent classifier from recognizing the sentence.
  const youngerTrend = answerIntent?.kind === "forest-age-trend"
    || ageWords.some((word) => (word.startsWith("noorem") && word.endsWith("ks")) || word.startsWith("nooren"));
  const middleAgeTrend = answerIntent?.kind === "forest-age-trend"
    || ageWords.some((word) => word.startsWith("keskeal"));
  if (youngerTrend && roots.includes("noor") && roots.includes("muutus")
    && (!/\bnoor\w*/u.test(answer) || !hasDirection)) {
    throw new Error(`LLM ${label} does not state the requested younger-forest direction`);
  }
  if (middleAgeTrend && roots.includes("vanus") && roots.includes("osakaal") && roots.includes("muutus")
    && (!/\bkeskeal\w*/u.test(answer) || !/\bosakaal\w*/u.test(answer) || !hasDirection)) {
    throw new Error(`LLM ${label} does not explain the requested middle-aged forest share direction`);
  }
  if (hasConditionalDifference) return true;
  const comparison = comparisonSubjectCoverage(query, splitTextPassages(text));
  if (comparison.subjects.length) {
    if (!comparison.missing.length) return true;
    if (!allowPartialComparison || comparison.missing.length === comparison.subjects.length
      || COMPARISON_CONCLUSION.test(answer)) {
      throw new Error(`LLM ${label} does not answer the requested intent for both comparison subjects`);
    }
    // The omission note is presentation only. The remaining prose must
    // already be a grounded fact about one practice, never a comparative claim.
    const positions = comparison.missing.map((subject) => `nr ${comparison.subjects.indexOf(subject) + 1}`);
    return positions.length === 1
      ? `Võrdlus jäi osaliseks. Küsimuse osa ${positions[0]} jäi vastuseta.`
      : `Võrdlus jäi osaliseks. Küsimuse osad ${positions.join(", ")} jäid vastuseta.`;
  }
  if (synthesis) {
    const impact = coordinatedImpactCoverage(query, text);
    if (impact) {
      if (!impact.covered) throw new Error(`LLM ${label} does not answer the requested intent`);
      return impact.missing;
    }
  }
  const observationReason = observationReasonCoverage(text, query);
  if (observationReason !== null) {
    if (!observationReason) throw new Error(`LLM ${label} does not give a causal reason for the requested observation`);
    return true;
  }
  const matched = roots.filter((root) => answerHasQuestionRoot(answer, root, query)
    || answerUsesQueryWordBehindRoot(root, query, answer));
  // A synthesis explains the asked aspect instead of repeating its wording:
  // "metsaraie mõju loodusele" may answer with raie, metsade seisund and
  // elupaigad. The primary subject must still be named, and at least half of
  // the remaining roots must appear, so an answer about another topic fails.
  if (synthesis) {
    const primary = [...roots].sort((left, right) => right.length - left.length)[0];
    if (primary && !answerHasQuestionRoot(answer, primary, query)) {
      failCheck(rejectionWithText(
        `LLM ${label} does not name the question's subject (${primary})`,
        `missing subject root: ${primary}`,
      ));
    }
  }
  const required = synthesis
    ? Math.max(1, Math.ceil(roots.length / 2))
    : roots.length <= 3 ? roots.length : Math.ceil(roots.length * 0.75);
  if (matched.length < required && !provePropositions?.()) {
    const error = rejectionWithText(
      `LLM ${label} does not answer the requested intent (${matched.length}/${roots.length})`,
      `missing roots: ${roots.filter((root) => !matched.includes(root)).join(", ")}`,
    );
    error.code = ROOT_COVERAGE_MISS;
    failCheck(error);
  }
  return true;
}
function independentQuestionCoverage(text, query, provePropositions) {
  const questions = splitIndependentQuestions(query);
  if (!questions) return null;
  let onlyRootMisses = true;
  const missing = questions.flatMap((question, index) => {
    try {
      answerCoverageResult(text, question);
      return [];
    } catch (error) {
      onlyRootMisses &&= error?.code === ROOT_COVERAGE_MISS;
      return [`nr ${index + 1}`];
    }
  });
  if (!missing.length) return true;
  // Never use a partial response to sidestep a missing amount, date, duration
  // or legal permission. Each independent clause still crosses the full check.
  if (missing.length === questions.length || asksForPreciseQuantity(query)
    || asksForDuration(query) || /\b(?:19|20)\d{2}\b/u.test(normalize(query))
    || /\b(?:tohib|tohi|voib|voivad|lubat\w*|keelat\w*)\b/u.test(normalize(query))) {
    if (onlyRootMisses && provePropositions?.()) return true;
    throw new Error("LLM answer does not answer the requested intent");
  }
  return missing.length === 1
    ? `Selles vastuses jäi lahtiseks küsimuse osa ${missing[0]}.`
    : `Selles vastuses jäid lahtiseks küsimuse osad ${missing.join(", ")}.`;
}

function recoverIntroSentences(text, citations, draft, query, evidencePack) {
  // An amount or date needs its intact binding. A different, nonnumeric
  // statement may survive a bad lead only if it answers on its own.
  if (!citations.length || asksForPreciseQuantity(query)) return [];
  const sentences = splitTextPassages(text)
    .filter((sentence) => sentence !== text && hasCompleteSentenceEnding(sentence)
      && !glossaryAvoidHits(sentence, evidencePack.entries).length)
    .slice(0, 5);
  if (!sentences.length) return [];
  const drafted = new Set([draft.answer.intro, ...(draft.answer.parts || []).map((part) => part.text)]
    .flatMap(splitTextPassages).map(normalize));
  const questionTokens = claimTokens(query);
  return sentences.flatMap((sentence) => {
    if (drafted.has(normalize(sentence)) || numberOccurrences(spelledCountsAsDigits(sentence)).length) return [];
    try {
      independentQuestionCoverage(sentence, query) ?? assertAnswerAddressesQuery(sentence, query);
    } catch {
      return [];
    }
    // Topic words alone can make a vague restatement look grounded. Require
    // an actual detail beyond the question in one intact cited source passage.
    const details = claimTokens(sentence).filter((token) => !questionTokens.some((root) => tokensShareStem(root, token)));
    if (!details.length) return [];
    const witnesses = citations.filter((citation) => {
      const source = evidencePack.entries.find((entry) => entry.citation === citation);
      return splitTextPassages(source?.content).some((passage) => {
        const tokens = claimTokens(passage);
        return details.every((detail) => tokens.some((token) => tokensShareStem(token, detail)));
      });
    });
    return witnesses.length ? [{ title: "Põhivastus", _presentationHeading: true, text: sentence, citations: witnesses }] : [];
  });
}


function answerPartAddressesQuery(part, query) {
  const roots = queryTerms(query).slice(0, 6);
  if (!roots.length) return true;
  const text = String(part?.text || "");
  const comparison = comparisonSubjectCoverage(query, splitTextPassages(text));
  if (comparison.subjects.length) return comparison.missing.length < comparison.subjects.length;
  const intent = forestEvidenceIntent(query);
  return (["forest-area", "forest-area-method"].includes(intent?.kind) && hasNationalSampleMethod(text))
    || roots.some((root) => textHasQueryRoot(text, root));
}

const PROCEDURE_ITEM = /^(?:(?<heading>[^:]+):\s+)?\((?<number>[1-9]\d?)\)\s+(?<text>.+)$/u;
const PROCEDURE_HEADING = /\b(?:sammud|toimingud|jarjekord|juhis)\b/u;
const PROCEDURE_ACTION = /^(?:ava|alusta|logi|vali|taida|lisa|kontrolli|sisesta|salvesta|esita|kinnita|laadi|klopsa|vajuta|mine|saada|taotle|registreeri|jargi|lopeta)\b/u;

function contextualProcedureSteps(query, citations, evidencePack) {
  const stepsByCitation = new Map();
  if (!citations.size) return stepsByCitation;
  const subject = queryTerms(query)
    .filter((root) => !QUESTION_FORM_ROOTS.has(root))
    .reduce((longest, root) => root.length > longest.length ? root : longest, "");
  if (!subject) return stepsByCitation;
  for (const entry of evidencePack.entries) {
    if (!citations.has(entry.citation)) continue;
    const items = new Map();
    const passages = splitTextPassages(entry.content);
    const procedureHeading = passages
      .map((passage) => passage.match(PROCEDURE_ITEM)?.groups)
      .find((item) => item?.number === "1" && item.heading && PROCEDURE_HEADING.test(normalize(item.heading)))?.heading || "";
    let hasAmbiguousNumbering = false;
    for (const passage of passages) {
      const item = passage.match(PROCEDURE_ITEM)?.groups;
      if (!item) continue;
      if (items.has(item.number)) {
        hasAmbiguousNumbering = true;
        break;
      }
      items.set(item.number, item.text);
    }
    if (!procedureHeading) continue;
    // A numbered list on the same page is not necessarily the requested task.
    // Keep an empty entry when its identity or numbering is ambiguous so the
    // generic topic-overlap fallback cannot promote its steps instead.
    stepsByCitation.set(entry.citation, []);
    if (hasAmbiguousNumbering) continue;

    // Packed passages are ranked, not necessarily in their original order.
    // Only use the contiguous numbered action list opened by the heading;
    // a same-page sentence elsewhere is not evidence that it is a step.
    const steps = [];
    for (let number = 1; items.has(String(number)); number += 1) {
      const text = items.get(String(number));
      if (!PROCEDURE_ACTION.test(normalize(text))) break;
      steps.push(text);
    }
    const heading = normalize(procedureHeading);
    const namesFilingPurpose = /\b(?:esita\w*|taotlus\w*|taotle\w*)\b/u.test(heading);
    if (steps.length && namesFilingPurpose && (textHasQueryRoot(procedureHeading, subject)
      || steps.some((text) => textHasQueryRoot(text, subject)))) stepsByCitation.set(entry.citation, steps);
  }
  return stepsByCitation;
}

function procedureStepIndex(text, steps) {
  const words = normalize(text).split(" ");
  if (words.length < 2) return -1;
  return steps.findIndex((step) => {
    const sourceWords = normalize(step).split(" ");
    let position = 0;
    for (const word of words) {
      if (sourceWords[position] === "oma" && word !== "oma") position += 1;
      if (sourceWords[position] !== word) return false;
      position += 1;
    }
    return true;
  });
}

function preserveReviewedDefinitions(intro, parts, draft) {
  const generatedText = [intro, ...parts.map((part) => part.text)].filter(Boolean).join(" ");
  const generatedTokens = new Set(claimTokens(generatedText));
  const reviewedParts = draft.answer?.parts || [];
  const missingDefinitions = [];
  for (const part of reviewedParts) {
    const text = String(part.text || "");
    for (const match of text.matchAll(/\b([A-ZÕÄÖÜŠŽ]{2,10})\s+(?:tähendab|ehk)\s+([^:;.!?]{3,120})/gu)) {
      const acronym = match[1];
      const definitionTokens = claimTokens(match[2]).slice(0, 3);
      if (!new RegExp(`\\b${acronym}\\b`, "u").test(generatedText)) continue;
      if (definitionTokens.length && definitionTokens.every((token) => generatedTokens.has(token))) continue;
      missingDefinitions.push(part);
    }
  }
  if (!missingDefinitions.length) return parts;
  const merged = [...missingDefinitions, ...parts];
  return merged.filter((part, index) => merged.findIndex((candidate) => candidate.text === part.text) === index).slice(0, 5);
}

function requiredRoleWitnessCitations(evidencePack) {
  const witnesses = Object.values(evidencePack?.roleWitnesses || {});
  if (!witnesses.length) return [];
  const citationByWitnessKey = new Map();
  for (const [citation, binding] of Object.entries(evidencePack.bindings || {})) {
    if (!binding?.witnessKey || citationByWitnessKey.has(binding.witnessKey)) continue;
    const number = Number(citation);
    if (Number.isInteger(number) && number > 0) citationByWitnessKey.set(binding.witnessKey, number);
  }
  return [...new Set(witnesses.map((witness) => citationByWitnessKey.get(witness.witnessKey)).filter(Number.isInteger))];
}

// A law list item ends without a full stop ("… tuleohutusnõudeid järgides").
// Copied word for word as a whole source line it is complete, so it gets the
// full stop; any other unterminated text stays incomplete and is rejected.
function closedEvidenceLine(text, evidencePack) {
  const value = String(text || "").trim();
  if (!value || hasCompleteSentenceEnding(value) || value.length < 40) return value;
  const copiesWholeLine = (evidencePack?.entries || []).some((entry) => String(entry?.content || "")
    .split(/\n+/u)
    .map((line) => line.trim())
    // The subsection number "(1)" is a locator, not part of the rule.
    .some((line) => line === value || line.replace(/^\(\d+\p{L}?\)\s*/u, "") === value));
  return copiesWholeLine ? `${value}.` : value;
}

// The directly matched current source keeps the lead unless the deployment
// runs the lenient practice mode, the lead cites a law section, or the model
// cites that same source. Lenient mode still grounds every sentence against
// the evidence pack; it only stops the lead from being pinned to the
// top-ranked current page.
export function acceptsIntroLead({
  lenient = false,
  proposedIntroChanged = false,
  directDraftCitations = [],
  introCitations = [],
  citesLawSection = false,
} = {}) {
  if (!proposedIntroChanged || directDraftCitations.length === 0) return true;
  if (lenient === true || citesLawSection === true) return true;
  return directDraftCitations.some((citation) => introCitations.includes(citation));
}

function validateGroundedProposal(rawPayload, draft, query, evidencePack) {
  const isProcedure = analyzeQueryIntent(query).intent === "procedure";
  const payload = isProcedure ? rawPayload : joinListLead(rawPayload);
  const validationContext = groundingValidationContext(evidencePack);
  const suppliedParts = Array.isArray(payload?.parts) ? payload.parts : [];
  const joinedFirstPart = payload !== rawPayload && Array.isArray(rawPayload?.parts) ? rawPayload.parts[0] : null;
  const suppliedIntro = String(payload?.intro || draft.answer.intro || "");
  const suppliedAnswerLength = [suppliedIntro, ...suppliedParts.map((part) => String(part?.text || ""))]
    .filter(Boolean)
    .join("\n").length;
  if (suppliedAnswerLength > MAX_ANSWER_TOTAL_CHARS) {
    throw new Error("LLM answer exceeds the configured character limit");
  }
  assertAnswerNumericWorkload([
    suppliedIntro,
    ...suppliedParts.slice(0, 5).map((part) => String(part?.text || "")),
  ]);
  const sourceCount = draft.sources.length;
  const suppliedIntroCitations = validCitations(payload?.intro_citations, sourceCount);
  const introCitations = suppliedIntroCitations.length
    ? suppliedIntroCitations
    : (sourceCount === 1 ? [1] : []);
  const directDraftCitations = validCitations(draft.answer?.introCitations, sourceCount);
  const proposedIntro = closedEvidenceLine(
    cleanGeneratedText(payload?.intro || draft.answer.intro || "", MAX_ANSWER_INTRO_CHARS),
    evidencePack,
  );
  let introPreflightError = glossaryAvoidHits(proposedIntro, evidencePack?.entries).length
    ? new Error("LLM used a forestry term the glossary marks as a mistranslation")
    : null;
  const protectedIntro = protectedDirectIntro(draft, query, sourceCount);
  // A directly extracted, year-specific measurement is the shortest answer to
  // the user's question. Keep it as the lead even when the model prefers a
  // secondary statistic from the same evidence.
  const evaluatedIntro = protectedIntro?.intro || proposedIntro;
  const effectiveIntroCitations = protectedIntro?.citations
    || (introCitations.length ? introCitations : draft.answer.introCitations || []);
  if (proposedIntro !== String(draft.answer.intro || "").trim() && !introCitations.length) {
    introPreflightError ||= new Error("LLM changed the introduction without citations");
  }
  // The law in force is the rule itself, so a lead taken from a current law
  // section may replace another matched page; its wording is still checked
  // against the section below like any other claim.
  const citesLawSection = introCitations.length
    && introCitations.every((citation) => /riigiteataja\.ee\/.*#para/u.test(draft.sources[citation - 1]?.url || ""));
  const proposedIntroChanged = proposedIntro !== String(draft.answer.intro || "").trim();
  if (!acceptsIntroLead({
    lenient: process.env.ANSWER_EVIDENCE_LENIENT === "true",
    proposedIntroChanged,
    directDraftCitations,
    introCitations,
    citesLawSection,
  })) {
    introPreflightError ||= rejectionWithText("LLM introduction bypasses the directly matched current source", proposedIntro);
  }
  if (protectedIntro && proposedIntroChanged) {
    // A changed protected lead must ground in its own citations before the
    // model can contribute. On rejection the caller keeps the verified draft.
    if (introPreflightError) throw introPreflightError;
    assertClaimGrounding(
      proposedIntro,
      introCitations,
      draft,
      "proposed introduction",
      query,
      validationContext,
    );
  }
  const parts = [...(joinedFirstPart ? [joinedFirstPart] : []), ...suppliedParts]
    .slice(0, 5)
    .map((part, index) => {
      const suppliedCitations = validCitations(part?.citations, sourceCount);
      const citations = suppliedCitations.length
        ? suppliedCitations
        : (sourceCount === 1 ? [1] : []);
      const reviewedTitle = (draft.answer.parts || []).find((candidate) => {
        const candidateCitations = validCitations(candidate.citations, sourceCount);
        return candidateCitations.length && candidateCitations.every((citation) => citations.includes(citation));
      })?.title;
      return {
        title: cleanGeneratedText(reviewedTitle || (index === 0 ? "Põhivastus" : "Oluline täpsustus"), 120),
        // Only this server-created fallback heading is presentation metadata.
        // Provider fields and inherited draft headings do not confer this trust.
        ...(!reviewedTitle ? { _presentationHeading: true } : {}),
        text: closedEvidenceLine(cleanGeneratedText(part?.text || "", MAX_ANSWER_PART_CHARS), evidencePack),
        citations,
        joinedFallback: Boolean(joinedFirstPart) && index === 0,
      };
    })
    .filter((part) => part.text && part.citations.length && !glossaryAvoidHits(part.text, evidencePack?.entries).length);
  if (!parts.length && !introCitations.length) throw new Error("LLM answer has no grounded claims");

  let groundedIntro = false;
  let groundedIntroCitations = [];
  let introError;
  try {
    if (introPreflightError && !protectedIntro) throw introPreflightError;
    groundedIntroCitations = rebindGroundedCitations(
      evaluatedIntro,
      effectiveIntroCitations,
      draft,
      "introduction",
      query,
      evidencePack,
      validationContext,
    );
    if (!groundedIntroCitations.length) {
      throw new Error("LLM introduction has no individually attributable citations");
    }
    if (!protectedIntro && !acceptsIntroLead({
      lenient: process.env.ANSWER_EVIDENCE_LENIENT === "true",
      proposedIntroChanged: proposedIntro !== String(draft.answer.intro || "").trim(),
      directDraftCitations,
      introCitations: groundedIntroCitations,
    })) {
      throw new Error("LLM introduction loses the directly matched current source after citation binding");
    }
    groundedIntro = true;
  } catch (error) {
    if (error?.code === "LLM_GROUNDING_WORK_LIMIT") throw error;
    introError = error;
    if (reviewTraceState.shadowTraceIntro) reviewTraceState.shadowTraceIntro.error = error;
  }
  const introProcedureSteps = isProcedure && groundedIntro
    && answerPartAddressesQuery({ text: evaluatedIntro }, query)
    ? contextualProcedureSteps(query, new Set(groundedIntroCitations), evidencePack)
    : null;
  const bindTerseProcedureStep = (part) => {
    const phrase = normalize(part.text);
    if (!hasCompleteSentenceEnding(part.text) || !/^[a-z]+ [a-z]+$/u.test(phrase)) return null;
    for (const citation of part.citations) {
      const sourceStep = introProcedureSteps?.get(citation)?.find((step) => normalize(step).startsWith(`${phrase} `));
      if (!sourceStep) continue;
      const bound = rebindGroundedCitations(sourceStep, [citation], draft, "procedure step", query, evidencePack, validationContext);
      if (bound.length) return { ...part, text: sourceStep, citations: bound };
    }
    return null;
  };
  const recoveredIntro = groundedIntro ? []
    : recoverIntroSentences(proposedIntro, introCitations, draft, query, evidencePack);
  const candidates = [
    ...recoveredIntro,
    ...parts.filter((part) => !part.joinedFallback || !groundedIntro)
      .map(({ joinedFallback: _joinedFallback, ...part }) => part),
  ].slice(0, 5);
  const groundedParts = candidates.flatMap((part) => {
    try {
      const citations = rebindGroundedCitations(part.text, part.citations, draft, "part", query, evidencePack, validationContext);
      if (citations.length) return [{ ...part, citations }];
      const sourceStep = bindTerseProcedureStep(part);
      return sourceStep ? [sourceStep] : [];
    } catch (error) {
      if (error?.code === "LLM_GROUNDING_WORK_LIMIT") throw error;
      return [];
    }
  });
  // A citation proves provenance, not relevance. A side statistic from the
  // direct source must still answer the user's actual question before it can
  // enter the public response.
  const directlyRelevantParts = groundedParts.filter((part) => answerPartAddressesQuery(part, query));
  const promotableParts = directlyRelevantParts.filter((part) => (
    !directDraftCitations.length || directDraftCitations.some((citation) => part.citations.includes(citation))
  ));
  if (!groundedIntro && !promotableParts.length) throw introError || new Error("LLM answer has no supported claims");
  const proposedTitle = String(draft.answer.title || query).trim().slice(0, 180);
  const promotedPart = groundedIntro ? null : promotableParts[0];
  const finalIntro = groundedIntro ? evaluatedIntro : promotedPart.text;
  const finalIntroCitations = groundedIntro ? groundedIntroCitations : promotedPart.citations;
  const contextualSteps = isProcedure ? contextualProcedureSteps(query, new Set([
    ...(answerPartAddressesQuery({ text: finalIntro }, query) ? finalIntroCitations : []),
    ...directlyRelevantParts.flatMap((part) => part.citations),
  ]), evidencePack) : null;
  const procedureOrder = (part) => {
    for (const citation of part.citations) {
      const steps = contextualSteps?.get(citation);
      if (!steps) continue;
      const index = procedureStepIndex(part.text, steps);
      if (index >= 0) return index;
    }
    return -1;
  };
  const queryRelevantParts = contextualSteps?.size
    ? groundedParts.filter((part) => procedureOrder(part) >= 0)
    : directlyRelevantParts;
  const definitionExpansion = namesDefinitionTerm(query, finalIntro) ? "" : citedDefinitionExpansion(query, finalIntro, evidencePack.entries
    .filter((entry) => finalIntroCitations.includes(entry.citation)).map((entry) => entry.content));
  if (!definitionExpansion && !namesDefinitionTerm(query, finalIntro)) {
    throw new Error("LLM introduction does not name the defined term");
  }
  const remainingGroundedParts = promotedPart
    ? queryRelevantParts.filter((part) => part !== promotedPart)
    : queryRelevantParts;
  const groundRetainedPart = (part) => {
    try {
      const citations = rebindGroundedCitations(part.text, part.citations, draft, "retained part", query, evidencePack, validationContext);
      if (!citations.length) return [];
      const { _presentationHeading: _untrustedHeading, ...retainedPart } = part;
      return [{ ...retainedPart, citations }];
    } catch (error) {
      if (error?.code === "LLM_GROUNDING_WORK_LIMIT") throw error;
      return [];
    }
  };
  const fallbackParts = groundedIntro && !remainingGroundedParts.length
    ? (draft.answer.parts || []).filter((part) => answerPartAddressesQuery(part, query)).flatMap(groundRetainedPart)
    : [];
  const candidateParts = remainingGroundedParts.length ? remainingGroundedParts : fallbackParts;
  const retainedParts = preserveReviewedDefinitions(finalIntro, candidateParts, draft)
    .flatMap((part) => candidateParts.includes(part) ? [part] : groundRetainedPart(part));
  const finalParts = contextualSteps?.size
    ? retainedParts.filter((part) => procedureOrder(part) >= 0)
      .sort((left, right) => procedureOrder(left) - procedureOrder(right))
    : retainedParts;
  // Query coverage belongs to the complete independently grounded answer.
  // A measured lead need not repeat a method that its retained part explains;
  // rejected fields, headings and notes cannot supply the missing facet.
  const synthesis = draft?.evidence?.answerIntent === "multi-source-synthesis";
  const answerText = [definitionExpansion, finalIntro, ...finalParts.map((part) => part.text)].join(" ");
  const citedFields = [{ text: finalIntro, citations: finalIntroCitations }, ...finalParts];
  const conditionalDifference = conditionalDifferenceCoverage(query, citedFields, evidencePack);
  if (conditionalDifference === false) {
    throw new Error("LLM answer changes a cited subtraction relationship or its condition");
  }
  const provePropositions = () => citedPropositionCoverage(query, citedFields, evidencePack);
  const coverage = independentQuestionCoverage(answerText, query, provePropositions)
    ?? answerCoverageResult(answerText, query, "answer", {
      synthesis,
      allowPartialComparison: synthesis,
      hasConditionalDifference: conditionalDifference === true,
      provePropositions,
    });
  if ((coverage === true || (Array.isArray(coverage) && !coverage.length))
    && openAnswerOnlyRepeatsRequestedFunction(query, answerText)) {
    throw new Error("LLM answer only repeats the requested role without naming it");
  }
  if ([finalIntro, ...finalParts.map((part) => part.text)].filter(Boolean).join("\n").length > MAX_ANSWER_TOTAL_CHARS) {
    throw new Error("LLM final answer exceeds the configured character limit");
  }
  const answerParts = isProcedure
    ? finalParts.map((part, index) => ({ ...part, role: "step", step: index + 1 }))
    : finalParts;
  const missingFacets = Array.isArray(coverage) ? coverage : [];
  const scopeNote = typeof coverage === "string" ? coverage
    : missingFacets.length === 1 ? `Selles vastuses jäi lahtiseks küsimuse osa ${missingFacets[0]}.`
      : missingFacets.length ? `Selles vastuses jäid lahtiseks küsimuse osad ${missingFacets.join(", ")}.` : "";
  const answer = {
    eyebrow: "Allikapõhine kokkuvõte",
    title: proposedTitle,
    ...(isProcedure ? { format: "procedure" } : {}),
    intro: finalIntro,
    introCitations: finalIntroCitations,
    parts: answerParts,
    note: [scopeNote, String(draft.answer.note || "").trim()].filter(Boolean).join(" ").slice(0, 700),
  };
  const acceptedClaims = [
    ...(groundedIntro && !protectedIntro ? [acceptedClaim(finalIntro, finalIntroCitations, evidencePack)] : []),
    ...(promotedPart ? [acceptedClaim(promotedPart.text, promotedPart.citations, evidencePack)] : []),
    ...remainingGroundedParts.map((part) => acceptedClaim(part.text, part.citations, evidencePack)),
  ].filter(Boolean).slice(0, 6);
  // A planner-required role witness is the admission proof for a facet the
  // deterministic answer already covers. If the model drops that source
  // entirely, the caller must keep the deterministic multi-part answer
  // instead of publishing a model synthesis that lost a required facet.
  const answerCitations = new Set([
    ...finalIntroCitations,
    ...finalParts.flatMap((part) => part.citations),
  ]);
  if (requiredRoleWitnessCitations(evidencePack).some((citation) => !answerCitations.has(citation))) {
    return { answer: null, acceptedClaims: [], rejectionReason: "local-rejected" };
  }
  return { answer, acceptedClaims, rejectionReason: acceptedClaims.length ? null : "no-new-contribution" };
}

function specificTopicMismatch(query, payload) {
  const cleanQuery = normalize(query);
  const intro = normalize(payload?.intro || "");
  if (!intro) return false;
  if (/(?:metsa)?poleng|tulekahju|tuleoht/u.test(cleanQuery)
    && /(?:hoida|valtida|ennetada|kaitsta|ennetus|torje)/u.test(cleanQuery)) {
    return !/(?:poleng|tulekahju|tuleoht)/u.test(intro);
  }
  if (/eraldis/u.test(cleanQuery) && /(?:taotle|taotlus|taotlemine)/u.test(cleanQuery)) {
    return !(/(?:eraldis|raie|metsateatis)/u.test(intro) && /taotl/u.test(intro));
  }
  if (/radoon/u.test(cleanQuery) && /(?:ohtlik|tervis|risk|piirnorm)/u.test(cleanQuery)) {
    return /(?:seminar|konverents|koolitus|toimub|korraldab|registreeru|külasta)/u.test(intro)
      || !/(?:tervis|ohtlik|risk|piirnorm|radoonioht)/u.test(intro);
  }
  return false;
}

// One bounded diagnostic pass checks what happens after the first failed rule.
// It does not rerun the full validator once for each later rejection.
function traceShadowReview(payload, draft, query, evidencePack, firstError) {
  const steps = [];
  const skipped = new Set();
  let error = firstError;
  let shadowAnswer = null;
  let shadowHitCount = 0;
  let introFailure = /\b(?:proposed\s+)?introduction\b/iu.test(String(error?.message || ""))
    ? error
    : null;
  if (error) {
    const check = checkCodeFromMessage(error.message);
    steps.push(reviewRejectionShape(check, error));
    if (SHADOW_CHECK_PATTERN.test(check)) {
      skipped.add(check);
      reviewTraceState.shadowSkippedChecks = Object.assign(new Set(skipped), { hits: [], hitCount: 0 });
      reviewTraceState.shadowTraceIntro = {};
      try {
        shadowAnswer = validateGroundedProposal(payload, draft, query, evidencePack).answer;
        steps.push(...reviewTraceState.shadowSkippedChecks.hits);
        shadowHitCount = reviewTraceState.shadowSkippedChecks.hitCount;
        error = null;
      } catch (nextError) {
        error = nextError;
      } finally {
        introFailure ||= reviewTraceState.shadowTraceIntro?.error || null;
        reviewTraceState.shadowSkippedChecks = null;
        reviewTraceState.shadowTraceIntro = null;
      }
    }
  }
  const queryShape = reviewTextShape(query);
  const proposedShape = reviewAnswerShape(payload);
  const draftShape = reviewAnswerShape(draft?.answer);
  const evidenceShape = reviewEvidenceShape(evidencePack);
  const shadowShape = shadowAnswer ? reviewAnswerShape(shadowAnswer) : null;
  const introShape = introFailure
    ? reviewRejectionShape(checkCodeFromMessage(introFailure.message), introFailure)
    : null;
  console.warn(JSON.stringify({
    event: "review-trace",
    queryChars: queryShape.chars,
    querySha256: queryShape.sha256,
    stepCount: steps.length,
    steps,
    shadowPasses: !error,
    shadowHitCount,
    proposedChars: proposedShape.chars,
    proposedSha256: proposedShape.sha256,
    proposedIntroChars: proposedShape.introChars,
    proposedPartCount: proposedShape.partCount,
    draftChars: draftShape.chars,
    draftSha256: draftShape.sha256,
    draftIntroChars: draftShape.introChars,
    draftPartCount: draftShape.partCount,
    sourceCount: Array.isArray(draft?.sources) ? draft.sources.length : 0,
    evidenceChars: evidenceShape.chars,
    evidenceSha256: evidenceShape.sha256,
    evidenceEntryCount: evidenceShape.entryCount,
    ...(shadowShape ? {
      shadowAnswerChars: shadowShape.chars,
      shadowAnswerSha256: shadowShape.sha256,
      shadowAnswerIntroChars: shadowShape.introChars,
      shadowAnswerPartCount: shadowShape.partCount,
    } : {}),
    ...(introShape ? {
      introFailureCheck: introShape.check,
      introFailureClaimChars: introShape.claimChars,
      introFailureClaimSha256: introShape.claimSha256,
      introFailureSourceChars: introShape.sourceChars,
      introFailureSourceSha256: introShape.sourceSha256,
    } : {}),
  }));
}

export function validateGroundedAnswer(payload, draft, query, evidencePack) {
  if (specificTopicMismatch(query, payload)) {
    return { answer: null, acceptedClaims: [], rejectionReason: "specific-topic-mismatch" };
  }
  if (!evidencePackMatchesSources(evidencePack, draft?.sources)) {
    return { answer: null, acceptedClaims: [], rejectionReason: "evidence-insufficient" };
  }
  try {
    return validateGroundedProposal(payload, draft, query, evidencePack);
  } catch (error) {
    // The parenthesis can quote evidence words, so only the fixed text leaves.
    const rejectionDetail = [
      String(error?.message || "").replace(/\s*\(.*$/su, "").slice(0, 120),
      ...(error?.rejectedText ? [`claim: ${error.rejectedText}`] : []),
      ...(error?.evidenceText ? [`source: ${error.evidenceText}`] : []),
    ].join(" | ");
    if (reviewTraceEnabled()) traceShadowReview(payload, draft, query, evidencePack, error);
    return { answer: null, acceptedClaims: [], rejectionReason: "local-rejected", rejectionDetail };
  }
}
