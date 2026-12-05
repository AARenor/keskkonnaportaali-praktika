import { createHash } from "node:crypto";
import { statesAskedTime } from "./answer_coverage.mjs";
import { EU_FOREST_GUIDANCE_SCOPE, reviewedEuForestDescriptions } from "./eu_forest_guide.mjs";
import { comparisonSubjects } from "./comparison_query.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";
import { analyzeQueryIntent, stripAnswerStyleHints, supportsIntentConcept } from "./query_intent.mjs";
import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { essiveRoleOptions } from "./proposition-grounding.mjs";
import { answersAskedDuration, asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, passageDisclaimsEvidence, splitTextPassages } from "./search_evidence.mjs";
import { FOREST_VOCABULARY_PATTERN, forestEvidenceIntent, normalize, queryTerms, STOP_WORDS, textHasQueryRoot } from "./search_query_terms.mjs";
import { tokensShareStem } from "./llm_claim_grounding.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { sourceWitnessKey } from "./source-identity.mjs";
import { asksForBindingOrSiteDecision, guidanceEvidenceAppliesToClaim, guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, SOURCE_EVIDENCE_COPY_CHARS, sourceCanSupportPublicCitation, sourceCopyPermission } from "./source-registry.mjs";

const QUESTION_START = /^(?:kas|kuidas|kui|kust|kus|miks|mis|mida|mille|millal|millist|millise\w*|mitu)\b/u;
const CLASSIFICATION_NOUN = /^(?:lugemisel|lugemiseks)$/u;
const COUNTED = /\b(?:voetakse(?: [a-z]+){0,4} arvesse|arvesse voetakse)\b/u;
const CLAUSE_END = /^(?:kui|voi|ja|ning|et)$/u;
const CONDITION = /\b(?:kui|juhul|tingimus\w*|vahemalt|arvesse)\b/u;
const DEFINITION_LINK = /^(?:loeb|loetakse|nimetatakse|peetakse|arvatakse|arvestatakse|tunnistatakse)$/u;
const NEGATIVE_LINK = /^(?:loeta|nimetata|peeta|arvata|arvestata|tunnistata)$/u;
const DEFINITION_QUESTION = /^(?:mis|mida|millised)$/u;
const ELABORATION_WORD = /^(?:tapselt|tapsemalt|tapsemini|konkreetsemalt|lahemalt|oigupoolest|siis|palun)$/u;
const CRITERION_FRAME_WORD = /^(?:tingimus\w*|kriteerium\w*|tunnus\w*|jargi)$/u;
const DEFINITION_BOUNDARY = /^(?:ei|pole|mitte|kui|juhul|et|kas|mis|mida|mille\w*)$/u;
const DIMENSION = /^kui (lai|pikk|korg|sugav|vana|kaua|suur|palju)/u;
const DETAIL_NUMBER = /\b\d+ +\p{L}/u;
const RATE_QUESTION = /^kui (?:kiiresti|kiirelt|ruttu|aeglaselt) /u;
const RATE_PROCESS_ENDING = /(?:mi(?:ne|st|se)|da|ta|takse|(?<=[aeiou])(?:b|vad|s|sid|nud))$/u;
const RATE_ADVERB = /^(?:kiiresti|kiiremini|kiirelt|ruttu|rutem|aeglaselt|aeglasemalt|tasapisi)$/u;
const RATE_CHANGE = /^(?:kiiren(?:eb|es|evad)|aeglustu(?:b|s|vad))$/u;
const RATE_CAUSE = /^(?:kiirend|aeglust)(?:ab|avad|as|asid)$/u;
const PROCESS_ENDING = /(?:misele|miseks|misel|misest|mise|mist|mine|nuks|nud|takse|ma|da)$/u;
const CASE_ENDING = /(?:desse|tesse|dest|test|dega|tega|tele|dele|ide|id|ks|lt|st|le|ga|te|de|d|l|t|s|e)$/u;
const BROAD_WORDS = new Set([
  ...REVIEWED_QUERY_WORD_FORMS.mets, ...REVIEWED_QUERY_WORD_FORMS.raie,
  "andmeid", "arusaam", "arusaada", "poolest", "erineb", "erinevad", "erineda",
  "peaksin", "tohib", "tohivad", "teatud", "olema", "parast",
]);
const BACKGROUND_SITE = /^(?:lank|langi(?:le|lt|l|s|st|ga|d)?)$/u;
const ROLE_QUESTION = /^(?:millist|mis) rolli? (?:taidab|omab|mangib)\b/u;
const SIGNIFICANCE = /\b(?:tahtis|tahtsa\w*|oluli\w*|kasuli\w*|vajali\w*)\b/u;
const EXPLANATION_LIMIT = /\d|\b(?:ainult|aasta\w*|kevad\w*|suvel|sugisel|talvel|kui|kas|mitu|mitme|mitte|ei|tohi\w*|keela\w*|lubat\w*|kinnistu\w*|kaitseala\w*|hoiuala\w*|maastikukaitseala\w*|looduskaitseala\w*)\b/u;
const ROLE_PREDICATE = /\b(?:omab|taidab|mangib)\b/u;
const EXPLANATION_LINK = /\b(?:sest|kuna|pakkudes|andes|luues|tagades|voimaldades|toetades|aidates)\b/u;
const MAX_EXPLANATION_SOURCES = 12;
const OPEN_PROSE = /^(?:miks|kuidas|mis|mida|millest|millele|millega)\b/u;
const OPEN_SCOPE_LIMIT = /\b(?:koik\w*|iga\w*|kogu\w*|terve\w*|alati|kunagi|pole|noud\w*|kohustus\w*|seadus\w*|eeskiri\w*|luba\w*|peab|pean|tuleb|eraldise\w*|maatuk\w*|omanik\w*)\b/u;
const CONSIDERATION = /^mida (?:peaks )?(?:arvestada|arvestama)\b/u;
const EXPLANATORY_RELATION = /\b(?:pohjust\w*|soltub|soltuvad|parandab|parandavad|vahendab|vahendavad|soodustab|soodustavad|takistab|takistavad|aitab|aitavad)\b/u;
const DEPENDENCY_RELATION = /\b(?:soltub|soltuvad|oleneb|olenevad|arvestatakse)\b/u;
const DIRECTED_CAUSE = /\b(?:pohjust(?:ab|avad|as|asid|anud|atud)|tingitud)\b/u;
const NOMINAL_CAUSE = /\b(?:pohjus|pohjuseks|tagajarg|tagajarjeks)\b/u;
const CAUSAL_PROCESS_CASE = /[a-z]{3}mi(ne|se|st|sest)$/u;
const CAUSAL_AUXILIARY = /\b(?:on|oli)(?: (?:toenaoliselt|ilmselt|arvatavasti|vahest))?$/u;
const CAUSAL_MECHANISM = /\b(?:kaudu|teel|sellega|mistottu|seetottu|tottu)\b/u;
const CONTINUED_SUBJECT = /^(?:see|selle|seda|need|nende|ta|tema|nad)\b/u;
const OPEN_EXTRACT_LIMIT = /\b(?:ei|pole|mitte|tohi\w*|keela\w*|lubat\w*|esita(?:ge)?|raiu(?:ge)?|langeta(?:ge)?)\b/u;
const DAMAGE_REDUCTION = /^(?:vahendada|leevendada|ennetada|valtida)$/u;
const DAMAGE_NOUN = /^(?:kahju\w*|surve\w*|oht\w*|risk\w*)$/u;
const ENABLES = /\b(?:voimaldab|voimaldavad)\b/u;
const BENEFICIAL_OUTCOME = /\b(?:areneda|kasvada|taastuda|paraneda|sailida|pusida)\b/u;
const MAX_OPEN_PASSAGE_CHARS = 540;
// Subject terminology only. The broad dead-tree expression includes material
// outside the reviewed passage, so its relation to lagupuit is partial.
const EXPLANATION_SUBJECT_TERMS = [
  [/\b(?:kodunev|lagunev|pehkiv)(?:a|ad|at|ast|ale|al|aid)? (?:puit|puidu|puitu|puidust)\b/gu, "lagupuit"],
];
const BROAD_DEAD_WOOD_SUBJECT = /\bsurnud (?:puu|puud|puid|puude|puit|puidu|puitu|puidust)\b/gu;
function explanationSubjectTerms(value) {
  const specific = EXPLANATION_SUBJECT_TERMS.reduce((text, [pattern, term]) => text.replace(pattern, term), value);
  const narrowed = specific.replace(BROAD_DEAD_WOOD_SUBJECT, "lagupuit");
  return { text: narrowed, partial: narrowed !== specific };
}

const rankedExplanationPlans = new WeakMap();

// A bounded token-level variation, not substring search. Keep the inflected
// word too: two distinct terms must not be made equal just by sharing an ending.
function forms(word) {
  const process = word.replace(PROCESS_ENDING, "");
  if (process !== word && process.length >= 5) return [word, process];
  const stem = word.replace(CASE_ENDING, "");
  if (stem === word || stem.length < 5) return [word];
  const second = stem.replace(CASE_ENDING, "");
  return second !== stem && second.length >= 8 ? [word, stem, second] : [word, stem];
}

function factorTarget(asked) {
  return asked.replace(CONSIDERATION, "").replace(/ hindamisel$/u, "").trim();
}

function relationWords(text) {
  return text.split(" ").filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
}

function containsRelationWords(text, words, wordForms = forms) {
  const formsInText = new Set(relationWords(text).flatMap(wordForms));
  return words.length > 0 && words.every((word) => (
    wordForms(word).some((form) => formsInText.has(form))
    || (word.length >= 6 && word.endsWith("le") && formsInText.has(word.slice(0, -1)))
  ));
}

function processCase(word) {
  return CAUSAL_PROCESS_CASE.exec(word)?.[1];
}

function objectCase(ending) {
  return ending === "se" || ending === "st";
}

function orderedCausalSides(left, right, causeFirst) {
  if (!left || !right) return null;
  return causeFirst ? { cause: left, effect: right } : { cause: right, effect: left };
}

function consecutiveCausalSides(text, nominalPredicate) {
  const words = text.split(" ");
  const tail = processCase(words.at(-1));
  if (nominalPredicate ? tail !== "se" : tail !== "ne" && !objectCase(tail)) return null;
  // In verb-first questions, either operand can come first. The action
  // nouns must mark one subject and one object with an unambiguous split.
  // A nominal relation has a subject followed by a genitive complement.
  let boundary = 0;
  for (let at = 0; at < words.length - 1; at += 1) {
    const ending = processCase(words[at]);
    if (tail === "ne" ? !objectCase(ending) : ending !== "ne") continue;
    if (boundary) return null;
    boundary = at + 1;
  }
  if (!boundary) return null;
  const causeFirst = nominalPredicate ? nominalPredicate.startsWith("pohjus") : tail !== "ne";
  return orderedCausalSides(words.slice(0, boundary).join(" "), words.slice(boundary).join(" "), causeFirst);
}

function causalSides(value) {
  const text = value.replace(/^(?:on|oli) /u, "");
  const verb = DIRECTED_CAUSE.exec(text);
  if (!verb) {
    const noun = NOMINAL_CAUSE.exec(text);
    return noun && noun.index + noun[0].length === text.length
      ? consecutiveCausalSides(text.slice(0, noun.index).trim(), noun[0]) : null;
  }
  const left = text.slice(0, verb.index).trimEnd().replace(CAUSAL_AUXILIARY, "").trimEnd();
  const right = text.slice(verb.index + verb[0].length).trim();
  const passive = verb[0] === "pohjustatud" || verb[0] === "tingitud";
  if (!left) return passive ? null : consecutiveCausalSides(right);
  const leftCase = processCase(left.split(" ").at(-1));
  return orderedCausalSides(left, right, passive ? leftCase === "sest" : !objectCase(leftCase));
}

// Exact extracts need an identifiable subject and bounded objects, not all
// words to the right of a causal verb. Reuse the same case-aware direction
// check as ordinary explanations; decline uncertain active constructions.
export function retainedImpactOperands(value) {
  const marker = DIRECTED_CAUSE.exec(value);
  if (!marker) return null;
  const before = value.slice(0, marker.index).trimEnd();
  const after = value.slice(marker.index + marker[0].length).trim();
  if (DIRECTED_CAUSE.test(before) || DIRECTED_CAUSE.test(after)) return null;
  const sides = causalSides(value);
  if (!sides) return null;
  if (marker[0] === "tingitud") {
    // “X has changed, which is probably due to Y.” Only the subject of
    // the antecedent is a proved effect, not another topic in the clause.
    const antecedent = before.replace(CAUSAL_AUXILIARY, "").trimEnd();
    const verb = antecedent.indexOf(" on ");
    if (verb < 1 || !antecedent.endsWith(" mis") || /\b(?:ja|ning)\b/u.test(antecedent)) return null;
    return { cause: sides.cause, effects: [antecedent.slice(0, verb)], relative: true };
  }
  if (!/^pohjust(?:ab|avad|as|asid)$/u.test(marker[0])) return null;
  const effects = sides.effect.split(/ (?:ja|ning) /u);
  if (effects.some((effect) => {
    const last = effect.split(" ").at(-1);
    return processCase(last) !== "st" && !/(?:[aeiou]t|ust)$/u.test(last);
  })) return null;
  return { cause: sides.cause, effects, relative: false };
}

function requestedCausalSides(asked) {
  if (!asked.startsWith("miks ") || !(DIRECTED_CAUSE.test(asked) || NOMINAL_CAUSE.test(asked))) return undefined;
  return causalSides(asked.slice(5));
}

function causalWordForms(word) {
  const ending = processCase(word);
  if (ending) return [word, word.slice(0, -ending.length - 2)];
  const variants = forms(word);
  const comparative = word.replace(/([aeu]m)(?:ast|at|a)$/u, "$1");
  if (comparative !== word && comparative.length >= 5) variants.push(comparative);
  return variants;
}

function causalSidesMatch(target, sentence) {
  const relation = causalSides(sentence);
  return relation && containsRelationWords(relation.cause, relationWords(target.cause), causalWordForms)
    && containsRelationWords(relation.effect, relationWords(target.effect), causalWordForms);
}

export function openAnswerProvidesOnlyCausalAttribution(query, text) {
  const target = requestedCausalSides(stripAnswerStyleHints(normalize(query)));
  if (!target) return false;
  const passages = splitTextPassages(text);
  if (passages.length !== 1 || /[,;:]/u.test(passages[0])) return false;
  const statement = normalize(passages[0]);
  return !EXPLANATION_LINK.test(statement) && !CAUSAL_MECHANISM.test(statement)
    && Boolean(causalSidesMatch(target, statement));
}

function dependencySubject(text) {
  const predicate = DEPENDENCY_RELATION.exec(text);
  if (!predicate) return "";
  const left = text.slice(0, predicate.index).trim();
  if (predicate[0] === "arvestatakse") return left;
  const right = text.slice(predicate.index + predicate[0].length).trim().split(" ");
  const firstFactor = right.findIndex((word) => word.length >= 5 && word.endsWith("st"));
  // “X sõltub Y-st” and “sõltub X Y-st” name the affected thing
  // before the first elative factor. A word only on the factor side cannot
  // make the same extract answer how to assess that factor itself.
  return firstFactor >= 0 ? `${left} ${right.slice(0, firstFactor).join(" ")}`.trim() : "";
}

function answersAskedRate(asked, text) {
  const terms = relationWords(asked.replace(RATE_QUESTION, ""));
  const processes = terms.filter((word) => RATE_PROCESS_ENDING.test(word));
  if (processes.length !== 1) return false;
  const [process] = processes;
  const stem = process.replace(RATE_PROCESS_ENDING, "");
  const subjectWords = terms.filter((word) => word !== process);
  const subject = subjectWords.join(" ");
  if (stem.length < 4 || !subject) return false;
  return splitTextPassages(text).some((passage) => !passage.includes("?") && !passageDisclaimsEvidence(passage)
    && passage.split(/[,;:]|\s+(?:ja|ning|aga|kuid|kus|mis|et)\s+/iu).some((clause) => {
      const statement = normalize(clause);
      if (!` ${statement} `.includes(` ${subject} `)) return false;
      const words = statement.split(" ");
      return words.some((word, at) => {
        if (word !== process && word.replace(RATE_PROCESS_ENDING, "") !== stem) return false;
        const noun = processCase(word);
        const next = words[at + 1] || "";
        if (noun) {
          // A change verb targets the partitive object, not a subject that
          // causes something else to speed up or slow down.
          const subjectStart = at - subjectWords.length;
          if (subjectStart < 0 || words.slice(subjectStart, at).join(" ") !== subject) return false;
          if (noun === "st") return RATE_CAUSE.test(words[subjectStart - 1] || "") || RATE_CAUSE.test(next);
          if (noun !== "ne") return false;
          if (RATE_CHANGE.test(next) || (next === "on" && /^(?:kiire|aeglane)$/u.test(words[at + 2] || ""))) return true;
        } else if (words.some((candidate, index) => Math.abs(index - at) <= 3 && RATE_ADVERB.test(candidate)
          && !words.slice(Math.min(index, at) + 1, Math.max(index, at)).some((between) => RATE_PROCESS_ENDING.test(between)))) return true;
        return answersAskedDuration(`Kui kaua ${word}`, words.slice(at).join(" "));
      });
    }));
}

export function openAnswerRelationMatches(query, text) {
  const asked = stripAnswerStyleHints(normalize(query));
  if (RATE_QUESTION.test(asked)) return answersAskedRate(asked, text);
  if (CONSIDERATION.test(asked) || asked.startsWith("millest soltub ")) {
    const target = CONSIDERATION.test(asked) ? factorTarget(asked) : asked.slice("millest soltub ".length);
    const topics = relationWords(target);
    return splitTextPassages(text).some((passage) => containsRelationWords(dependencySubject(normalize(passage)), topics));
  }
  const target = requestedCausalSides(asked);
  return target === undefined || Boolean(target && splitTextPassages(text)
    .some((passage) => causalSidesMatch(target, normalize(passage))));
}

// This only compares two already grounded answers. It does not admit a source
// or prove that a new claim is correct.
export function openAnswerShowsRequestedRelation(query, text) {
  const asked = stripAnswerStyleHints(normalize(query));
  if (!asked.startsWith("miks ") && !asked.startsWith("kuidas ") && !ROLE_QUESTION.test(asked)
    && !DIRECTED_CAUSE.test(asked) && !DEPENDENCY_RELATION.test(asked)) return null;
  return splitTextPassages(text).some((passage) => {
    const statement = normalize(passage);
    return EXPLANATION_LINK.test(statement) || EXPLANATORY_RELATION.test(statement)
      || DIRECTED_CAUSE.test(statement) || DEPENDENCY_RELATION.test(statement) || CAUSAL_MECHANISM.test(statement);
  });
}

const IMPACT_ACTION = /\b(mojuta|pohjusta|tekita|soodusta|ohusta|paranda|halvenda|suurenda|vahenda)(?:da|b|vad)\b/u;
const INFLUENCE_NOUN = / (?:mojur|mojutaja) on /u;
const POSSIBILITY = /\b(?:voib|voivad|voiks|voiksid|saab|saavad)\b/u;
const SHARED_ROLE_SUBJECT = / (?:ja|ning) (?=(?:taida|oma|mangi)(?:b|vad)\b)/u;
const ASKED_KIND = /^(?:mis|millist|milliseid|missugust|missuguseid) /u;
const FUNCTION_NOUN = /^(?:rolli?|rolle|funktsiooni?|funktsioone|ulesannet|ulesandeid)$/u;
const FUNCTION_PREDICATE = /^(?:taida|oma|mangi)(?:b|vad)$/u;
const FUNCTION_STATEMENT = /(?<!\p{L})(?:toimi|tegutse|täida|taida|oma|mängi|mangi)(?:b|vad)(?!\p{L})/giu;
const SHARED_KIND = / (?:ja|ning) (?=(?:millist|milliseid|missugust|missuguseid) )/u;
const FINITE_ACTION = /^[a-z]{3,}(?:b|vad)$/u;
const STATED_ACTION = /(?<!\p{L})\p{L}{3,}(?:b|vad|des)(?!\p{L})/gu;
const COMPLEMENT_BOUNDARY = /([,;:]|\s+(?:ja|ning)\s+)/iu;
const OTHER_CLAUSE_HEAD = /^(?:on|oli|olid|oleks|kes|mis|mille|mida|kus|et|[a-z]{3,}(?:takse|ti))$/u;
const UNBOUND_RELATION = /\b(?:ei|ega|mitte|ainult|uksnes|kui|juhul|kuid|aga|ning\s+et)\b/u;
const SHARED_SUBJECT_PRONOUN = /^(?:nad|need|ta|see)$/u;

function sameRelationWord(left, right) {
  if (left === right) return true;
  const rightForms = causalWordForms(right);
  return causalWordForms(left).some((form) => rightForms.includes(form));
}

function sameRelationPhrase(left, right) {
  const first = left.split(" ");
  const second = right.split(" ");
  return first.length === second.length && first.every((word, at) => sameRelationWord(word, second[at]));
}

function impactProposition(value) {
  const statement = value.split(SHARED_ROLE_SUBJECT, 1)[0];
  const noun = INFLUENCE_NOUN.exec(statement);
  if (noun) {
    const effect = statement.slice(0, noun.index)
      .replace(/^(?:uks|uhe) /u, "").replace(/ (?:tahtis|oluline|peamine)$/u, "");
    const cause = statement.slice(noun.index + noun[0].length);
    return effect && cause ? { cause, effect, action: "mojuta" } : null;
  }
  const verb = IMPACT_ACTION.exec(statement);
  if (!verb) return null;
  let head = statement.slice(0, verb.index).trimEnd();
  let tail = statement.slice(verb.index + verb[0].length).trimStart();
  const modal = POSSIBILITY.exec(head);
  if (modal) {
    const medialObject = head.slice(modal.index + modal[0].length).trim();
    if (medialObject && tail) return null;
    tail ||= medialObject;
    head = head.slice(0, modal.index).trimEnd();
  }
  // An object before the finite verb cannot be used as evidence in the
  // opposite direction. Otherwise keep the two ordered arguments intact.
  const objectFirst = !modal && /(?:[aeiou]t|mist)$/u.test(head);
  const sides = orderedCausalSides(head, tail, !objectFirst);
  return sides && { ...sides, action: verb[1] };
}

function withLocation(value) {
  const words = value.split(" ");
  const location = words.length > 1 && /(?:[aeiu]s|des)$/u.test(words.at(-1)) ? words.pop() : "";
  return { subject: words.join(" "), location };
}

export function requestsFunction(value) {
  return ASKED_KIND.test(value) && FUNCTION_NOUN.test(value.replace(ASKED_KIND, "").split(" ", 1)[0]);
}

function requestedFunction(value) {
  const [noun, ...rest] = value.replace(ASKED_KIND, "").split(" ");
  if (!ASKED_KIND.test(value) || !FUNCTION_NOUN.test(noun)) return null;
  const verb = rest.findIndex((word) => FUNCTION_PREDICATE.test(word));
  if (verb < 0 || (verb > 0 && verb !== rest.length - 1)) return null;
  const actor = (verb === 0 ? rest.slice(1) : rest.slice(0, verb)).join(" ");
  return actor ? withLocation(actor) : null;
}

function actionStem(value) {
  // Finite and converb forms can differ by consonant length, e.g.
  // "pakub" and "pakkudes".
  return normalize(value).replace(/(?:vad|b|des)$/u, "").replace(/([a-z])\1+/gu, "$1");
}

function sharedKindRequests(value) {
  const slots = value.split(SHARED_KIND);
  if (slots.length !== 2 || !slots.every((slot) => ASKED_KIND.test(slot))) return null;
  const first = slots[0].replace(ASKED_KIND, "");
  const second = slots[1].replace(ASKED_KIND, "").split(" ");
  const verb = second.findIndex((word) => FINITE_ACTION.test(word));
  if (!first || verb < 1 || verb === second.length - 1) return null;
  const actor = withLocation(second.slice(verb + 1).join(" "));
  return [first, second.slice(0, verb).join(" ")].map((object) => ({
    kind: "kind", action: actionStem(second[verb]), object, ...actor,
  }));
}

function propositionalRequests(query) {
  const raw = String(query || "").trim();
  const text = stripAnswerStyleHints(normalize(raw));
  if (!raw || raw.length > 240 || /\d|§/u.test(raw) || OPEN_SCOPE_LIMIT.test(text) || UNBOUND_RELATION.test(text)
    || asksForBindingOrSiteDecision(raw) || asksForPreciseQuantity(raw) || asksForDuration(raw)
    || queryNeedsFreshness(raw) || !statesAskedTime(raw, "") || forestEvidenceIntent(raw)
    || comparisonSubjects(raw).length
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(raw).kind)) return null;
  const sentences = raw.split(/(?<=[.!])\s+/u);
  const asked = sentences.pop();
  const clauses = splitIndependentQuestions(asked);
  if (!clauses && !/^kas\b/iu.test(asked)) return sentences.length ? null : sharedKindRequests(text);
  const normalized = (clauses || [asked]).map((clause) => stripAnswerStyleHints(normalize(clause)));
  const effectAt = normalized.findIndex((clause) => clause.startsWith("kas "));
  if (effectAt < 0 || (!clauses && !POSSIBILITY.test(normalized[effectAt]))) return null;
  const impact = impactProposition(normalized[effectAt].slice(4));
  const role = clauses ? requestedFunction(normalized[1 - effectAt]) : null;
  if (!impact || (clauses && !role)) return null;
  // Resolve only the referring subject of the second question. A restricted
  // actor in the first question stays restricted on both sides.
  if (effectAt === 0 && role && SHARED_SUBJECT_PRONOUN.test(role.subject)) role.subject = impact.cause;
  if (effectAt === 1 && SHARED_SUBJECT_PRONOUN.test(impact.cause)) impact.cause = role.subject;
  if (SHARED_SUBJECT_PRONOUN.test(impact.cause) || SHARED_SUBJECT_PRONOUN.test(role?.subject || "")) return null;
  const topics = [impact.cause, impact.effect, role?.subject, role?.location].filter(Boolean).join(" ").split(" ");
  if (sentences.some((sentence) => normalize(sentence).split(" ").some((word) => word !== "on"
    && !topics.some((topic) => sameRelationWord(word, topic))))) return null;
  const requests = [{ kind: "impact", ...impact }];
  if (role) requests.push({ kind: "role", ...role });
  return requests;
}

function namesBoundLocation(statement, location) {
  return !location || ` ${statement} `.includes(` ${location} `);
}

function contiguousClauseHead(value) {
  const head = normalize(value.split(COMPLEMENT_BOUNDARY, 1)[0]);
  const words = head.split(" ");
  const boundary = words.findIndex((word) => CLAUSE_END.test(word));
  return boundary < 0 ? head : words.slice(0, boundary).join(" ");
}

// Keep list punctuation but stop at a new predicate or clause boundary.
// Adjacent statements in the same source sentence are not shared arguments.
function boundPredicateTail(value) {
  const pieces = value.split(COMPLEMENT_BOUNDARY);
  for (let at = 0; at < pieces.length; at += 2) {
    if (pieces[at - 1] === ";" || pieces[at - 1] === ":"
      || normalize(pieces[at]).split(" ").some((word) => FINITE_ACTION.test(word) || OTHER_CLAUSE_HEAD.test(word))) {
      return pieces.slice(0, Math.max(0, at - 1)).join("");
    }
  }
  return value;
}

function functionComplement(passage, request) {
  for (const verb of passage.matchAll(FUNCTION_STATEMENT)) {
    const before = normalize(passage.slice(0, verb.index));
    const previous = / (?:ja|ning)$/u.test(before) && impactProposition(before.slice(0, before.lastIndexOf(" ")));
    const actor = previous ? { subject: previous.cause, location: "" } : withLocation(before);
    if (!sameRelationPhrase(actor.subject, request.subject)) continue;
    const after = passage.slice(verb.index + verb[0].length);
    // A later coordinated phrase can change subjects even without a verb
    // shape we recognize. Only an unbroken local qualifier binds the role.
    if (request.location && actor.location !== request.location
      && !namesBoundLocation(contiguousClauseHead(after), request.location)) continue;
    const complement = boundPredicateTail(after);
    return { complement, hasOtherClause: complement !== after };
  }
  return null;
}

function describedKinds(value, object) {
  const required = object.split(" ").length;
  return value.split(/[,;:]|\s+(?:ja|ning)\s+/iu).map(normalize).filter((group) => {
    const words = group.split(" ");
    const head = words.at(-1);
    return (words.length === required + 1 && /[aeiou](?:[dt])?$/u.test(words[0])
      && sameRelationPhrase(words.slice(1).join(" "), object))
      // Only a bare compound is a type witness, not a clause ending in it.
      || (words.length === 1 && required === 1 && object.length >= 5
        && head.length >= object.length + 3 && head.endsWith(object));
  });
}

function propositionKeys(passage, request) {
  const statement = normalize(passage);
  if (passage.includes("?") || UNBOUND_RELATION.test(statement) || passageDisclaimsEvidence(passage)) return [];
  if (request.kind === "impact") {
    const witness = impactProposition(statement);
    return witness && (request.action === "mojuta" || witness.action === request.action)
      && sameRelationPhrase(witness.cause, request.cause) && sameRelationPhrase(witness.effect, request.effect)
      ? [witness.action] : [];
  }
  if (request.kind === "role") {
    const binding = functionComplement(passage, request);
    const options = binding && essiveRoleOptions(binding.complement);
    return options?.size ? [[...options].sort().join(" ")] : [];
  }
  for (const verb of passage.matchAll(STATED_ACTION)) {
    if (actionStem(verb[0]) !== request.action) continue;
    const before = passage.slice(0, verb.index).trimEnd();
    const lead = normalize(before);
    const action = normalize(verb[0]);
    const dependent = action.endsWith("des");
    const roleVerb = dependent && ROLE_PREDICATE.exec(lead);
    if (dependent && (!EXPLANATION_LINK.test(action) || !before.endsWith(",") || /[,;:]/u.test(before.slice(0, -1))
      || !roleVerb || !lead.slice(roleVerb.index + roleVerb[0].length).split(" ").some((word) => FUNCTION_NOUN.test(word)))) continue;
    const actor = withLocation(roleVerb ? lead.slice(0, roleVerb.index).trimEnd() : lead);
    if (!sameRelationPhrase(actor.subject, request.subject) || !namesBoundLocation(lead, request.location)) continue;
    const kinds = describedKinds(boundPredicateTail(passage.slice(verb.index + verb[0].length)), request.object);
    if (kinds.length) return kinds;
  }
  return [];
}

function couldElaborateFunction(passage, role, followsRole) {
  const head = contiguousClauseHead(passage);
  const words = head.split(" ");
  const verb = words.findIndex((word) => FINITE_ACTION.test(word));
  if (verb < 1 || verb === words.length - 1 || passage.includes("?") || UNBOUND_RELATION.test(head)) return false;
  const actor = withLocation(words.slice(0, verb).join(" "));
  return (sameRelationPhrase(actor.subject, role.subject) || (followsRole && SHARED_SUBJECT_PRONOUN.test(actor.subject)))
    && namesBoundLocation(head, role.location);
}

// An explicit role frame filled only with the question's own generic words
// is not detail. A separate fact about a different actor cannot fill it.
export function openAnswerOnlyRepeatsRequestedFunction(query, text) {
  if (!ROLE_REQUEST.test(normalize(query))) return false;
  const [impact, role] = propositionalRequests(query) || [];
  if (impact?.kind !== "impact" || role?.kind !== "role") return false;
  let echo = false;
  let followsRole = false;
  for (const passage of splitTextPassages(text)) {
    const binding = functionComplement(passage, role);
    if (!binding) {
      if (couldElaborateFunction(passage, role, followsRole) && !propositionKeys(passage, impact).length) return false;
      followsRole = false;
      continue;
    }
    if (binding.hasOtherClause) return false;
    const words = normalize(binding.complement).split(" ");
    const generic = words.some((word) => FUNCTION_NOUN.test(word))
      && words.every((word) => FUNCTION_NOUN.test(word) || SIGNIFICANCE.test(word) || word === role.location);
    if (!generic) return false;
    echo = true;
    followsRole = true;
  }
  return echo;
}

// Coverage is independent of claim admission. Only a delivered statement and
// an intact passage in one of that field's citations can witness a request.
export function citedPropositionCoverage(query, fields, evidencePack) {
  const requests = propositionalRequests(query);
  if (!requests) return false;
  const passages = new Map(evidencePack.entries.map(({ citation, content }) => [citation, splitTextPassages(content)]));
  const claims = fields.map(({ text, citations }) => ({ text: splitTextPassages(text), citations }));
  return requests.every((request) => claims.some(({ text, citations }) => {
    const stated = text.flatMap((passage) => propositionKeys(passage, request));
    return stated.length > 0 && citations.some((citation) => passages.get(citation)?.some((passage) => (
      propositionKeys(passage, request).some((key) => stated.some((claim) => sameRelationPhrase(claim, key)))
    )));
  }));
}

function damageIntervention(asked) {
  const words = asked.split(" ");
  if (words[0] !== "kuidas") return null;
  const action = words.findIndex((word, index) => index > 0 && index < 6 && DAMAGE_REDUCTION.test(word));
  if (action < 0) return null;
  const object = words.slice(action + 1);
  const harm = object.findIndex((word) => DAMAGE_NOUN.test(word));
  if (harm < 1) return null;
  const actor = relationWords(object.slice(0, harm).join(" "));
  const affected = relationWords(object.slice(harm + 1).join(" "));
  return actor.length && affected.length ? {
    actor, harm: forms(object[harm]), affected,
    unverifiedActionPrefix: queryTerms(words.slice(0, action).join(" ")).length > 0,
  } : null;
}

function scopedProtectivePractice(document, passages, body, limit, intervention) {
  // Keep the condition as evidence for synthesis. The exact fallback only
  // quotes what the approach enables, not a local prescription or a claim
  // that this measure alone solves the damage.
  for (let index = 1; index < passages.length; index += 1) {
    const condition = passages[index - 1];
    const text = passages[index];
    const context = normalize(condition);
    const method = normalize(text);
    const action = ENABLES.exec(method);
    if (!action || relationWords(method.slice(0, action.index)).length < 2
      || !containsRelationWords(context, intervention.actor)
      || !intervention.harm.some((word) => textHasQueryRoot(context, word))
      || !containsRelationWords(method, intervention.actor)
      || OPEN_EXTRACT_LIMIT.test(method) || !guidanceEvidenceAppliesToClaim(document.evidenceScope, text)) continue;
    const outcome = method.slice(action.index + action[0].length).split(" ja ", 1)[0].trim();
    const result = BENEFICIAL_OUTCOME.exec(outcome);
    if (!result || !containsRelationWords(outcome.slice(0, result.index).trim(), intervention.affected)) continue;
    const selected = `${condition} ${text}`;
    if (selected.length > limit || !body.includes(selected) || !hasCompleteSentenceEnding(text)
      || sanitizeLlmEvidenceText(selected).replace(/\s+/gu, " ") !== selected) continue;
    return {
      text, passages: [condition, text], exact: true, scopedPartial: true,
      unverifiedActionPrefix: intervention.unverifiedActionPrefix,
      coverage: intervention.actor.length + intervention.affected.length,
    };
  }
  return null;
}

export function openSourcePermission(document, now) {
  if (document.sourceTier !== "official" || document.evidencePolicy !== "versioned" || !document.content
    || document._lawSection || document._focusedLawTerm || document._focusedLawTopic
    || document.routeClasses?.includes("official_legal_context")
    || !sourceWitnessKey(document) || !sourceCanSupportPublicCitation(document, { now }).eligible) return null;
  const permission = sourceCopyPermission(document, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS, strict: true });
  if (!permission.permitted) return null;
  if (permission.binding) {
    // Technical access to a fetched body is not a recorded rights decision.
    return permission.policy?.rightsReview?.status === "reviewed" ? permission : null;
  }
  // These producers already verified their own reviewed snapshot. A directory
  // link or a federated result cannot make a body reviewed.
  return ["reviewed-catalogue-source", "official-service-directory"].includes(document.retrieval) ? permission : null;
}

const DESCRIPTIVE_TRAIT = /\btunnus(?:e|ed|te)?\b/gu;
const MODEL_READING_SCOPE_LIMIT = /(?:seadus|eeskiri|oigus|luba)|\b(?:maarus|paragrahv|kehtest)|\b(?:loetakse|arvatakse|peetakse|minu|meie|sinu|teie|oma)\b/u;

function generalReadingEligible(raw, asked, modelOnly = false) {
  if (!asked || raw.length > 240 || /\d/u.test(raw) || EXPLANATION_LIMIT.test(asked) || OPEN_SCOPE_LIMIT.test(asked)
    || comparisonSubjects(raw).length
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(raw).kind)) return false;
  const intent = analyzeQueryIntent(raw);
  if (intent.intent === "general") return intent.topic !== "forest_notice";
  if (!modelOnly || intent.topic !== "other" || !["definition", "criteria"].includes(intent.intent)
    || forestEvidenceIntent(raw)) return false;
  const text = stripAnswerStyleHints(normalize(raw));
  if (raw.includes("§") || EXPLANATION_LIMIT.test(text) || OPEN_SCOPE_LIMIT.test(text)
    || MODEL_READING_SCOPE_LIMIT.test(text)) return false;
  if (intent.intent === "definition") return !intent.hasDistinctDefinitionClauses;

  // The classifier checks criteria before permission and quantity. Remove
  // the descriptive noun and check that it was not hiding another request.
  const withoutTrait = intent.normalizedQuery.replace(DESCRIPTIVE_TRAIT, "");
  return withoutTrait !== intent.normalizedQuery
    && ["general", "definition"].includes(analyzeQueryIntent(withoutTrait).intent);
}


export function allowsGeneralReading(query) {
  const raw = String(query || "");
  const asked = stripAnswerStyleHints(normalize(raw.split(/(?<=[.!])\s+/u).at(-1)));
  return generalReadingEligible(raw, asked, true);
}

// Model context is not an extract or a citation. This permits descriptive
// possibility across sentence orders, while ambiguous requests for a human
// action remain on the existing permission or procedure paths.
export function allowsGeneralModelReading(query) {
  const raw = String(query || "").trim();
  const text = stripAnswerStyleHints(normalize(raw));
  if (!text || raw.length > 240 || /\d|§/u.test(raw) || !statesAskedTime(raw, "")
    || queryNeedsFreshness(raw) || asksForPreciseQuantity(raw) || asksForDuration(raw)
    || comparisonSubjects(raw).length
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(raw).kind)
    || asksForBindingOrSiteDecision(raw)
    || /\b(?:minu|meie|sinu|teie|oma|kinnistu\w*|eraldise\w*|maatuk\w*|omanik\w*|kaitseala\w*|hoiuala\w*)\b/u.test(text)) return false;
  const intent = analyzeQueryIntent(raw);
  if (intent.topic === "forest_notice" || !["general", "definition", "criteria", "conditions"].includes(intent.intent)) return false;
  const modal = /\b(?:voib|voivad|voiks)\b/u.test(text);
  if (intent.intent === "conditions" && !modal) return false;
  if (modal && (forestEvidenceIntent(raw)
    || /\b(?:isik\w*|inimes\w*|asutus\w*|ettevot\w*|ametnik\w*|tootaja\w*)\b/u.test(text)
    || /\b(?:voib|voiks)\b(?: [a-z]+){0,12} [a-z]{2,}(?:da|ta|ma|ia)\b/u.test(text))) return false;
  return true;
}

// Operation words are not the subject. Specific modifiers must belong to the
// reviewed subject, not merely appear somewhere in its broader description.
const DESCRIPTION_REQUEST = /\b(?:tunnus\w*|omadus\w*|iseloomulik\w*|tunda|tundma|tundmine|tundmis\w*|kirjeld\w*)\b/u;
const ROLE_REQUEST = /\b(?:roll\w*|funktsioon\w*|ulesan\w*)\b/u;
const DESCRIPTION_FRAME = /^(?:kuidas|mis|mida|millis\w*|ara|olla|lubatavus|tunnus(?:e|ed|te|tega|t|i|eid|tel|tele|test|tena|ega)?|omadus(?:e|ed|te|tega|t|i|eid|tel|tele|test|tena|ega)?|iseloomulik(?:u|ule|us|ult)?|tunda|tundma|tundmine|tundmis\w*|kirjeld(?:a|age|ada|amine|amise|us|use|ust|used|uste)|roll\w*|funktsioon\w*|ulesan\w*|taida\w*)$/u;

export function prepareReviewedDescription(query) {
  const raw = String(query || "");
  const asked = stripAnswerStyleHints(normalize(raw.split(/(?<=[.!])\s+/u).at(-1)));
  if (!asked || raw.length > 240 || /\d/u.test(raw) || EXPLANATION_LIMIT.test(asked) || OPEN_SCOPE_LIMIT.test(asked)
    || /\b(?:minu|meie|sinu|teie|oma)\b/u.test(asked) || comparisonSubjects(raw).length
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(raw).kind)) return null;
  const intent = analyzeQueryIntent(raw);
  const traits = DESCRIPTION_REQUEST.test(asked);
  const role = ROLE_REQUEST.test(asked);
  if ((!traits && !role) || !["general", "criteria", "conditions"].includes(intent.intent)
    || intent.topic === "forest_notice") return null;
  const words = asked.split(" ");
  const roots = queryTerms(raw).filter((term) => !BROAD_WORDS.has(term) && !DESCRIPTION_FRAME.test(term));
  // Query normalization may collapse a compound to a broad root. Keep its
  // original word so a narrow context cannot disappear during that reduction.
  const compoundContext = words.filter((word) => word.length >= 5 && !BROAD_WORDS.has(word)
    && !DESCRIPTION_FRAME.test(word) && queryTerms(word).some((root) => BROAD_WORDS.has(root)));
  return {
    select(document, now) {
      const permission = openSourcePermission(document, now);
      if (!permission || !guidanceEvidenceAppliesToQuery(document, raw, { now })) return null;
      for (const fact of reviewedEuForestDescriptions(document, { now })) {
        const subjectText = normalize(fact.subject);
        const subjectWords = subjectText.split(" ");
        if (!subjectWords.every((subject) => words.some((word) => tokensShareStem(word, subject)))) continue;
        const subjectSentences = splitTextPassages(document.content)
          .filter((sentence) => normalize(sentence).includes(subjectText));
        const context = normalize([...subjectSentences, ...fact.spans].join(" "));
        if (!compoundContext.every((word) => textHasQueryRoot(context, word))) continue;
        const text = normalize([fact.subject, ...fact.spans].join(" "));
        if (!roots.every((root) => textHasQueryRoot(subjectText, root))
          || (traits && !/\b(?:omadus\w*|tunnus\w*|iseloomulik\w*|omane)\b/u.test(text))
          || (role && !/\b(?:roll\w*|funktsioon\w*|toimi\w*|ulesan\w*)\b/u.test(text))
          || !guidanceEvidenceAppliesToClaim(document.evidenceScope, fact.spans.join(" "))
          || [fact.subject, ...fact.spans].join("\n").length > Math.min(permission.limit ?? SOURCE_EVIDENCE_COPY_CHARS, SOURCE_EVIDENCE_COPY_CHARS)) continue;
        const label = `${fact.subject.charAt(0).toLocaleUpperCase("et")}${fact.subject.slice(1)}`;
        return { subject: fact.subject, passages: fact.spans, text: `${label}: ${fact.spans.join(" ")}`,
          exact: true, scopedPartial: true, reviewedDescription: true,
          contextLimited: compoundContext.some((word) => !textHasQueryRoot(text, word)) };
      }
      return null;
    },
  };
}

/**
 * One real passage can support an open question without matching its wording.
 * A coherent subject match gives the model context; a witnessed explanation
 * or dependency is required to copy it as the answer.
 */
export function prepareOrdinaryOpenEvidence(query) {
  const raw = String(query || "");
  const asked = stripAnswerStyleHints(normalize(raw.split(/(?<=[.!])\s+/u).at(-1)));
  if ((!OPEN_PROSE.test(asked) && !ROLE_QUESTION.test(asked)) || !generalReadingEligible(raw, asked)) return null;
  const consideration = CONSIDERATION.test(asked);
  const coverageQuery = consideration ? factorTarget(asked) : raw;
  const roots = queryTerms(coverageQuery).filter((term) => term.length >= 4
    && !BROAD_WORDS.has(term) && !SIGNIFICANCE.test(term) && !QUESTION_START.test(term)
    && !["eesti", "eestis", "puhul", "juures"].includes(term));
  if (!roots.length || roots.length > 10) return null;
  const anchors = asked.split(" ").filter((word) => word.length >= 5 && !STOP_WORDS.has(word) && !SIGNIFICANCE.test(word));
  const why = asked.startsWith("miks ") || ROLE_QUESTION.test(asked);
  const factors = consideration || asked.startsWith("millest ");
  const causalTarget = requestedCausalSides(asked);
  const intervention = damageIntervention(asked);

  function select(document, now) {
    const scoped = document.evidenceScope != null;
    if (scoped && (!intervention || !guidanceEvidenceAppliesToQuery(document, raw, { now }))) return null;
    const permission = openSourcePermission(document, now);
    if (!permission) return null;
    const limit = Math.min(permission.limit ?? SOURCE_EVIDENCE_BODY_CHARS, MAX_OPEN_PASSAGE_CHARS);
    const body = String(document.content).slice(0, SOURCE_EVIDENCE_BODY_CHARS).normalize("NFKC").replace(/\s+/gu, " ").trim();
    const passages = splitTextPassages(body);
    if (scoped) return scopedProtectivePractice(document, passages, body, limit, intervention);
    let best;
    const passageInfo = (text) => {
      if (text.length < 36 || text.length > limit || !hasCompleteSentenceEnding(text) || text.includes("?")
        || passageDisclaimsEvidence(text) || sanitizeLlmEvidenceText(text) !== text) return null;
      const normalized = normalize(text);
      const stems = new Set(queryTerms(normalized).flatMap(forms));
      const matched = roots.filter((root) => textHasQueryRoot(normalized, root) || forms(root).some((term) => stems.has(term)));
      return { text, normalized, matched };
    };
    const consider = (first, last) => {
      const pair = first !== last;
      const text = pair ? `${first.text} ${last.text}` : last.text;
      if (text.length > limit) return;
      const covered = pair ? new Set([...first.matched, ...last.matched]).size : last.matched.length;
      if (!covered) return;
      const relation = why ? EXPLANATION_LINK.test(last.normalized) || EXPLANATORY_RELATION.test(last.normalized)
        : factors && DEPENDENCY_RELATION.test(last.normalized);
      // When the second sentence supplies the relation, the preceding subject
      // has to be present in the question and linked to that same sentence.
      if (pair && (!why || !relation || !first.matched.length
        || (!CONTINUED_SUBJECT.test(last.normalized) && !anchors.some((word) => (
          textHasQueryRoot(first.normalized, word) && textHasQueryRoot(last.normalized, word)
        ))))) return;
      // Bind the operands, not the queried choice of verb or noun.
      const directCause = !pair && causalTarget && causalSidesMatch(causalTarget, last.normalized);
      // Conditional advice says what someone can do, not why the questioned
      // phenomenon occurs. Keep it as context unless the passage also states
      // an explicit causal explanation.
      const conditionalAdvice = why && CONDITION.test(normalize(text))
        && !EXPLANATION_LINK.test(normalize(text)) && !DIRECTED_CAUSE.test(normalize(text));
      const exact = Boolean((directCause || (relation && covered === roots.length))
        && !conditionalAdvice && !OPEN_EXTRACT_LIMIT.test(first.normalized) && !OPEN_EXTRACT_LIMIT.test(last.normalized)
        && !CONTINUED_SUBJECT.test(first.normalized) && (directCause || openAnswerRelationMatches(raw, text)));
      if ((pair && !exact) || !body.includes(text)) return;
      if (best && (Number(best.exact) > Number(exact) || (best.exact === exact
        && (best.coverage > covered || (best.coverage === covered && best.text.length <= text.length))))) return;
      best = { text, passages: pair ? [first.text, last.text] : [last.text], exact, coverage: covered };
    };
    let previous;
    for (const passage of passages) {
      const current = passageInfo(passage);
      if (current) {
        consider(current, current);
        if (previous) consider(previous, current);
      }
      previous = current;
    }
    return best || null;
  }

  return { select, coverageQuery, roots };
}

function explanationKey(query) {
  return createHash("sha256").update(String(query), "utf16le").digest("hex");
}

export function retainRankedExplanationPlan(ranking, alignment) {
  if (ranking.passageAlignment && alignment?.kind === "explicit-explanation") {
    rankedExplanationPlans.set(ranking, alignment);
  }
}

export function openQuestionAlignmentForSources(query, sources = []) {
  let key;
  for (const source of sources) {
    const plan = rankedExplanationPlans.get(source?._ranking);
    if (!plan) continue;
    key ||= explanationKey(query);
    if (plan.queryKey === key) return plan;
  }
  return prepareOpenQuestionAlignment(query);
}

// For an open qualitative question, the body must say what the subject
// does and state a concrete benefit. A title, a mention, a claimed rights
// string or a question about a different site does not provide that evidence.
function prepareExplicitExplanation(query, question, rawQuestion) {
  const role = ROLE_QUESTION.exec(question);
  if (!role && !(question.startsWith("miks ") && SIGNIFICANCE.test(question))) return null;
  const { kind: scope } = classifyForestryGeographyScope(rawQuestion);
  const subject = explanationSubjectTerms(question.slice(role?.[0].length || 5));
  const permittedScope = rawQuestion.length <= 180 && !EXPLANATION_LIMIT.test(question)
    && (!subject.partial || !/\b(?:koik\w*|iga\w*|kogu\w*|terve\w*)\b/u.test(question))
    && (scope === "national-default" || scope === "national-estonia");
  const terms = subject.text.split(" ")
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word) && !BROAD_WORDS.has(word) && !SIGNIFICANCE.test(word))
    .map(forms);
  const anchor = terms.find(([word]) => word.length >= 5)?.[0].slice(0, 5);
  if (!anchor || terms.length > 5) return null;
  const selected = new Map();
  const ordinary = prepareOrdinaryOpenEvidence(query);

  function scorePassage(passage) {
    if (!permittedScope || passage.length > SOURCE_EVIDENCE_COPY_CHARS || passage.includes("?")) return 0;
    const text = normalize(passage);
    const relation = EXPLANATION_LINK.exec(text);
    if (!relation) return 0;
    const lead = text.slice(0, relation.index).trimEnd();
    if (/\b(?:ei|mitte|pole)\b/u.test(lead)) return 0;
    const predicate = ROLE_PREDICATE.exec(lead);
    const namesRole = predicate && /\brolli?\b/u.test(lead.slice(predicate.index + predicate[0].length));
    if (!namesRole && (role || !SIGNIFICANCE.test(lead))) return 0;
    const subject = new Set((predicate ? lead.slice(0, predicate.index) : lead).trim().split(" ").flatMap(forms));
    if (!terms[0].some((word) => subject.has(word))) return 0;
    const topic = new Set(lead.split(" ").flatMap(forms));
    if (!terms.every((variants) => variants.some((word) => topic.has(word)))) return 0;
    const benefit = text.slice(relation.index + relation[0].length).trim().split(" ");
    return benefit.filter((word) => word.length >= 4 && !STOP_WORDS.has(word)).length >= 2 ? 4 : 0;
  }

  function projectEvidence(document, now) {
    if (document.evidenceScope !== EU_FOREST_GUIDANCE_SCOPE) {
      if (subject.partial) return null;
      const witness = ordinary?.select(document, now);
      if (!witness) return null;
      return projectSourceCopy({ ...document, summary: "", excerpt: "", answer: "", evidenceExcerpt: "" }, {
        purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS, strict: true,
        selector: () => witness.text,
      });
    }
    // The EU producer's licensed excerpt still needs its exact resource,
    // locator, bytes and permission.
    if (!permittedScope || document.sourceTier !== "official" || !document.content
      || !sourceCanSupportPublicCitation(document, { now }).eligible
      || !guidanceEvidenceAppliesToQuery(document, query, { now })) return null;
    const permission = sourceCopyPermission(document, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_COPY_CHARS, strict: true });
    const witness = sourceWitnessKey(document);
    if (!permission.permitted || !permission.binding || !witness) return null;
    const key = `${witness}\u0000${permission.binding}\u0000${document.content}`;
    if (selected.has(key)) return selected.get(key);
    if (selected.size >= MAX_EXPLANATION_SOURCES || !normalize(document.content).includes(anchor)) return null;
    const copy = projectSourceCopy({ ...document, summary: "", excerpt: "", answer: "", evidenceExcerpt: "" }, {
      purpose: "evidence", now, limit: SOURCE_EVIDENCE_COPY_CHARS, strict: true,
    });
    const content = copy.fields.content;
    const supported = content === document.content
      && splitTextPassages(sanitizeLlmEvidenceText(content)).some(scorePassage);
    const selectedCopy = supported ? copy : null;
    selected.set(key, selectedCopy);
    return selectedCopy;
  }

  return {
    kind: "explicit-explanation",
    queryKey: explanationKey(query),
    partialScope: subject.partial,
    partialCoverageQuery: subject.partial ? explanationSubjectTerms(normalize(query)).text : null,
    scorePassage,
    projectEvidence,
    scoreDocument: (document, fields, now) => (
      document.evidenceScope === EU_FOREST_GUIDANCE_SCOPE
      && fields?.content?.includes(anchor) && projectEvidence(document, now) ? 4 : 0
    ),
  };
}

function classificationResult(words, verb, direction) {
  for (let distance = 1; distance <= 5; distance += 1) {
    const token = words[verb + direction * distance];
    if (!token || CLAUSE_END.test(token)) return null;
    if (token.endsWith("ks") && token.length >= 6) return token;
  }
  return null;
}

function isClassification(word) {
  return DEFINITION_LINK.test(word) || NEGATIVE_LINK.test(word) || word === "loetud";
}

function isNegativeClassification(words, index) {
  const previous = words[index - 1];
  return NEGATIVE_LINK.test(words[index]) || previous === "ei" || previous === "pole" || previous === "mitte"
    || (previous === "ole" && words[index - 2] === "ei");
}

function queryClassification(words) {
  for (let index = 0; index < words.length; index += 1) {
    if (!isClassification(words[index])) continue;
    const result = classificationResult(words, index, 1) || classificationResult(words, index, -1);
    if (!result) continue;
    // Either word order is fine. Any remaining subject, amount or
    // condition makes this more than an unqualified definition.
    const definition = DEFINITION_QUESTION.test(words[0]) && DEFINITION_LINK.test(words[index])
      && words.every((word, position) => position === 0 || position === index || word === result);
    return { result, definition, negative: isNegativeClassification(words, index) };
  }
  return null;
}

function hasClassificationQuantity(passage, countForms) {
  // A law subsection number is not an amount.
  const detail = normalize(passage.replace(/^\s*\(\d+\)\s*/u, ""));
  if (!countForms.length) return DETAIL_NUMBER.test(detail);
  for (const [, unit] of detail.matchAll(/\b\d+ ([a-z]+)/gu)) {
    if (forms(unit).some((term) => countForms.includes(term))) return true;
  }
  return false;
}

function statesClassificationDefinition(tokens, resultForms) {
  const start = /^\d+$/u.test(tokens[0]) ? 1 : 0;
  // An embedded question or negation is not an affirmative definition.
  let end = start;
  while (end < tokens.length && !DEFINITION_BOUNDARY.test(tokens[end])) end += 1;
  const isLabel = (index) => index >= start && index < end
    && forms(tokens[index]).some((form) => resultForms.includes(form));
  const namesMembers = (from, to) => {
    for (let index = from; index < to; index += 1) {
      const word = tokens[index];
      if (word.length >= 4 && !STOP_WORDS.has(word) && !BROAD_WORDS.has(word)
        && word !== "vaid" && word !== "ainult" && !/^\d/u.test(word) && !isLabel(index)) return true;
    }
    return false;
  };
  for (let index = start; index < end; index += 1) {
    if (!DEFINITION_LINK.test(tokens[index])) continue;
    if (isLabel(index - 1) && namesMembers(index + 1, end)) return true;
    if (isLabel(index + 1) && (namesMembers(index + 2, end)
      || (index + 2 === end && namesMembers(start, index)))) return true;
  }
  return false;
}

export function prepareOpenQuestionAlignment(query) {
  const raw = String(query || "");
  if (!FOREST_VOCABULARY_PATTERN.test(normalize(raw))) return null;
  const clauses = raw.split(/(?<=[.!?])\s+/u);
  const firstQuestion = clauses.findIndex((clause) => QUESTION_START.test(normalize(clause)));
  if (firstQuestion < 0) return null;
  // In an ordinary question after a short account of what happened, the facts
  // in that account may describe a different practice from the thing asked.
  const rawQuestion = clauses.slice(firstQuestion).join(" ");
  const question = normalize(rawQuestion);
  const words = stripAnswerStyleHints(question).split(" ").filter((word) => !ELABORATION_WORD.test(word));
  const classification = queryClassification(words);
  const result = classification?.result;
  const explanation = !result && prepareExplicitExplanation(raw, question, rawQuestion);
  if (explanation) return explanation;
  if (firstQuestion === 0 && !result) return null;
  // Reviewed concept cards and named comparisons can need several passages.
  // Do not discard those witnesses by making any one of them answer the whole question.
  const intent = analyzeQueryIntent(raw);
  if (((intent.intent === "definition" || intent.intent === "criteria")
    && (intent.topic === "clearcut" || intent.topic === "forest")
    && supportsIntentConcept(intent)) || comparisonSubjects(raw).length) return null;
  const resultForms = result ? forms(result) : [];
  const qualifiers = classification && !classification.definition && DEFINITION_QUESTION.test(words[0])
    ? words.slice(1).filter((word) => word !== result && !isClassification(word) && !STOP_WORDS.has(word)
      && !CLAUSE_END.test(word) && !CRITERION_FRAME_WORD.test(word)).map(forms)
    : [];
  const dimension = DIMENSION.exec(question)?.[1];
  const seen = new Set();
  const terms = [];
  for (const word of words) {
    if (word.length < 5 || (dimension && word === words[1]) || STOP_WORDS.has(word) || BROAD_WORDS.has(word)
      || QUESTION_START.test(word) || BACKGROUND_SITE.test(word) || /^\d/u.test(word)) continue;
    const variants = forms(word);
    if (variants.some((token) => seen.has(token))) continue;
    for (const token of variants) seen.add(token);
    terms.push(variants);
    if (terms.length === 16) break;
  }
  const countedAt = words[0] === "mitu" ? 1 : words[0] === "kui" && words[1] === "mitu" ? 2 : 0;
  const quantity = Boolean(dimension || countedAt);
  const counted = countedAt && words[countedAt];
  const countForms = result && counted && !isClassification(counted) ? forms(counted) : [];
  const minimum = quantity ? 1 : 2;
  if (!result && terms.length < minimum) return null;

  function scorePassage(passage) {
    const text = normalize(passage);
    if (text.length < 24 || passage.endsWith("?")) return 0;
    const tokens = text.split(" ");
    if (result) {
      if (classification.definition) return statesClassificationDefinition(tokens, resultForms) ? 4 : 0;
      if (!CONDITION.test(text) || (quantity && !hasClassificationQuantity(passage, countForms))) return 0;
      if (qualifiers.length) {
        const body = new Set(tokens.flatMap(forms));
        if (!qualifiers.every((variants) => variants.some((word) => body.has(word)))) return 0;
      }
      let related = 0;
      for (let index = 0; index < tokens.length; index += 1) {
        const finite = isClassification(tokens[index]);
        // A mention of the threshold can be incidental. A nominal use only
        // qualifies when this very passage says what counts toward the result.
        if (finite ? isNegativeClassification(tokens, index) !== classification.negative
          : classification.negative || !CLASSIFICATION_NOUN.test(tokens[index]) || !COUNTED.test(text)) continue;
        const candidate = classificationResult(tokens, index, 1) || classificationResult(tokens, index, -1);
        if (!candidate || !forms(candidate).some((form) => resultForms.includes(form))) continue;
        if (finite) return 4;
        related = 3;
      }
      return related;
    }
    if (quantity && (!DETAIL_NUMBER.test(text)
      || (dimension && !["suur", "palju", "kaua"].includes(dimension) && !tokens.some((token) => token.startsWith(dimension))))) return 0;
    const body = new Set(tokens.flatMap(forms));
    let matched = 0;
    for (const variants of terms) if (variants.some((token) => body.has(token))) matched += 1;
    return matched >= minimum ? Math.min(4, matched + 1) : 0;
  }

  function scoreDocument(document, fields, now) {
    // These are prefilters only. Evidence comes from the same body passage,
    // regardless of the rank, words in the heading, or tags on the card.
    const body = fields?.content || "";
    if (!body) return 0;
    if (result) {
      if (!resultForms.some((word) => body.includes(word))) return 0;
    } else {
      let possible = 0;
      for (const variants of terms) {
        if (variants.some((word) => body.includes(word)) && ++possible === minimum) break;
      }
      if (possible < minimum) return 0;
    }
    if (!sourceCanSupportPublicCitation(document, { now }).eligible) return 0;
    const permission = sourceCopyPermission(document, { purpose: "evidence", now, strict: true });
    if (!permission.permitted) return 0;
    const limit = Math.min(permission.limit ?? SOURCE_EVIDENCE_COPY_CHARS, SOURCE_EVIDENCE_COPY_CHARS);
    let best = 0;
    const content = document.content.slice(0, SOURCE_EVIDENCE_BODY_CHARS);
    for (const passage of splitTextPassages(content)) {
      if (passage.normalize("NFKC").length > limit) continue;
      best = Math.max(best, scorePassage(passage));
      if (best === 4) break;
    }
    return best;
  }

  return { scoreDocument, scorePassage };
}
