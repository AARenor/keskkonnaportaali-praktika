import { splitIndependentQuestions } from "./compound_questions.mjs";
import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";

const MAX_TERMS = 16;
const TERM_FORMS = new Map(
  Object.entries(REVIEWED_QUERY_WORD_FORMS)
    .flatMap(([canonical, forms]) => forms.map((form) => [form, canonical])),
);

for (const form of ["lageraiks"]) TERM_FORMS.set(form, "lageraie");
export const REVIEWED_RAIETEATIS_FORMS = Object.freeze([
  "raieteatis", "raieteatise", "raieteatist", "raieteatisel", "raieteatisele",
  "raieteatisest", "raieteatisega", "raieteatiseta", "raieteatiste", "raieteatistel",
]);
for (const form of REVIEWED_RAIETEATIS_FORMS) TERM_FORMS.set(form, "metsateatis");
for (const form of [
  "esitamine", "esitamise", "esitamist", "esitamisel", "esitamiseks", "esitamiste",
  "esitamisega", "esitada", "esita", "esitan", "esitad", "esitab", "esitame", "esitate",
  "esitavad", "esitage", "esitas", "esitasin", "esitasid", "esitatud",
]) {
  TERM_FORMS.set(form, "esitamine");
}

const QUESTION_WORDS = new Set([
  "mis", "mida", "millal", "milline", "millised", "millise", "millist", "milliste",
  "milliseks", "mille", "millest", "millega", "kuidas", "kuhu", "kus", "kes", "kas",
  "kui", "palju", "suur", "suure", "on", "oli", "oleks", "olema", "ja", "ning", "või",
  "see", "seda", "loetakse", "arvatakse", "peetakse", "tähendab", "tähendus", "mõiste",
  "mõistet", "mõisteks", "definitsioon", "määratlus", "palun", "selgita", "selgitage",
  "seleta", "seletage", "kirjelda", "defineeri", "defineerige", "mulle", "meile",
  "räägi", "rääkige", "raagi", "raagige", "ütle", "öelge", "utle", "oelge",
  "eesti", "eestis", "jaoks", "kohta", "puhul", "vaja", "nii", "praegu", "hetkel", "täna", "homme",
]);

const PERMISSION_WORDS = new Set([
  "lubatud", "lubata", "lubatakse", "lubama", "lubada", "lubab", "luban", "lubad", "lubame",
  "lubate", "lubavad", "lubaks", "lubaksin", "lubaksid", "lubaksite", "lubatav", "lubatava",
  "lubatavat", "lubatavaks", "lubatavus", "lubatavuse", "lubatavust", "lubatavuses",
  "lubatavusest", "tohib", "tohin", "tohid", "tohime", "tohite", "tohivad", "tohtida",
  "tohtima", "tohiks", "tohiksin", "tohiksid", "võib", "võivad", "võin", "võid", "võime",
  "võite", "võiks", "võiksin", "võiksid", "võiksite", "tingimus", "tingimuse", "tingimust",
  "tingimused", "tingimustel", "tingimustega", "tingimusel", "tingimusteta", "eeldus", "eelduse",
  "eeldust", "eeldused", "eeldustel",
]);

const PROCEDURE_WORDS = new Set([
  "vormistamine", "vormistada", "täitmine", "täita", "menetlemine", "menetleda",
  "menetlus", "toiming", "toimingud",
  // "Kuidas taotleda metsateatist?" asks for the filing steps, not a general
  // overview. The procedure frame only applies once the topic is forest_notice.
  "taotlema", "taotleda", "taotleb", "taotlen", "taotledes", "taotlemine",
  "taotlemise", "taotlus", "taotluse",
  // The passive form is how the portal phrases the same request
  // ("Kuidas metsateatist esitatakse?").
  "esitatakse", "esitata", "esitati",
]);

const QUANTITY_WORDS = new Set([
  "mitu", "mitmes", "mitmendal", "arv", "arvu", "arvud", "kogus", "koguse", "kogust",
  "maht", "mahu", "mahtu", "pindala", "pindalaga", "hektar", "hektarit", "hektari",
  "hektaritest", "protsent", "protsenti", "protsendi", "osakaal", "osakaalu",
  "suurus", "suuruse",
]);

const CRITERIA_WORDS = new Set([
  "kriteerium", "kriteeriumi", "kriteeriumid", "kriteeriumide", "tunnus", "tunnuse", "tunnused",
  "tunnuste", "piiritlemine", "määratlemine", "määratlus", "määratluse", "liigitus", "liigituse",
]);

const DEFINITION_WORDS = new Set([
  "definitsioon", "definitsiooni", "mõiste", "mõistet", "mõisteks", "tähendus", "tähenduse",
  "tähendust", "defineeri", "defineerimine", "määratlus", "määratluse",
]);

function normalizeQuery(query) {
  return String(query ?? "")
    .normalize("NFC")
    .toLocaleLowerCase("et")
    .replace(/[’‘`]/gu, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

// These phrases describe how to present an answer, not what it must cover.
// Both intent and retrieval pass in their own lowercase, space-normalized text.
const ANSWER_STYLE_HINT = /(?<!\S)(?:(?:lihtsas|arusaadavas|tavalises)(?: eesti)? keeles|tavakeeles|(?:lihtsate|oma) s[õo]nadega|[üu]hes lauses|l[üu]hidalt|lihtsalt|arusaadavalt|kokkuv[õo]tlikult)(?: |$)/gu;

export function stripAnswerStyleHints(normalizedQuery) {
  return normalizedQuery.replace(ANSWER_STYLE_HINT, "").trim();
}

function canonicalTerm(word) {
  return TERM_FORMS.get(word) || word;
}

// The question can name a broad category before the verb. The translative
// after it is the requested label. A tail with qualifiers or more subjects
// is still a definition question, but cannot use the single-concept shortcut.
const NAMED_DEFINITION_FRAME = /^(?:palun )?(?:mida|mis|millist|milliseid|milline|millised)(?: (?:tegevust|n[äa]htust|raiet|raieviisi|meetodit|v[õo]tet|viisi|m[õo]istet|ala|maad|maat[üu]kki|metsa))? nimetatakse (\p{L}{3,}ks)(?: |$)/u;

function singleNamedDefinitionSubject(normalizedQuery, frame) {
  if (!frame || frame[0].length !== normalizedQuery.length || PERMISSION_WORDS.has(frame[1])) return null;
  const form = frame[1];
  return TERM_FORMS.get(form) || form.slice(0, -2);
}

export function namedDefinitionSubject(normalizedQuery) {
  return singleNamedDefinitionSubject(normalizedQuery, NAMED_DEFINITION_FRAME.exec(normalizedQuery));
}

function topicFor(words) {
  if (words.includes("metsateatis")) return "forest_notice";
  if (words.includes("lageraie")) return "clearcut";
  if (words.includes("mets") || words.includes("metsamaa")) return "forest";
  return "other";
}

function hasDefinitionFrame(query, words) {
  return /\b(?:mis\s+(?:see\s+)?on|(?:mis|mida)\s+(?:see\s+)?t[aä]hendab|mille\s+t[aä]hendus)\b/u.test(query)
    || words.some((word) => DEFINITION_WORDS.has(word));
}

function hasCriteriaFrame(query, words) {
  return /\b(?:mida|mis|millist|milliseid|milline|millised|millise|milliste)\s+(?:loetakse|arvatakse|peetakse)\b/u.test(query)
    || words.some((word) => CRITERIA_WORDS.has(word));
}

function hasPermissionFrame(query, words) {
  return words.some((word) => PERMISSION_WORDS.has(word))
    || /\b(?:millistel\s+tingimustel|mis\s+tingimustel|millal\s+tohib|kas\s+tohib)\b/u.test(query);
}

function hasProcedureFrame(words) {
  return words.some((word) => PROCEDURE_WORDS.has(word) || canonicalTerm(word) === "esitamine");
}

const NOTICE_REQUIREMENT_PATTERN = /\b(?:vaja(?:lik\w*|dus\w*)?|ei\s+pea|kohustus\w*|n[oõ]utav\w*|erand\w*)\b/u;
const NOTICE_TIMING_REQUIREMENT_PATTERN = /\b(?:millal|kas)\b[\s\S]{0,80}\b(?:peab|peavad|pean|pead|peame|peate|peaks\w*|tuleb|tulevad|tuleks\w*)\b/u;

export function isNoticeFeeQuestion(query) {
  return /\b(?:(?:menetlus|l[aä]bivaatamis)?tasu\p{L}*|riigil[oõ]iv\p{L}*|euro\p{L}*)\b/u.test(normalizeQuery(query));
}

// A duration question asks for processing time, not the notice's validity.
// The ordinary wording is "Kui kaua vaatab Keskkonnaamet metsateatist läbi?",
// where the verb "vaatab ... läbi" carries the review without the noun
// "läbivaatamine", so that phrasing has to match too.
export function isNoticeReviewDurationQuestion(query) {
  const text = normalizeQuery(query);
  return topicFor((text.match(/[\p{L}\p{N}']+/gu) || []).map(canonicalTerm)) === "forest_notice"
    && /\b(?:kaua|kest\p{L}*|menetlusaeg\p{L}*|menetlust[aä]htaeg\p{L}*)\b/u.test(text)
    && /\b(?:menetl\p{L}*|l[aä]bivaat\p{L}*|vaat\p{L}*(?:\s+\S+){0,4}\s+(?:l[aä]bi|[uü]le)|[uü]le\s+vaat\p{L}*)\b/u.test(text);
}

function hasNoticeRequirementFrame(query) {
  // "Millal metsateatist esitatakse?" asks which fellings need a notice,
  // not how the form is filed, so a bare time frame stays a conditions ask.
  return NOTICE_REQUIREMENT_PATTERN.test(query)
    || NOTICE_TIMING_REQUIREMENT_PATTERN.test(query)
    || /\bmillal\b/u.test(query)
    || isNoticeFeeQuestion(query);
}

function hasLegalAuthorityFrame(query) {
  return /\bkes\s+kehtest(?:ab|avad)\b/u.test(query);
}

function legalAuthoritySubjectTerms(query) {
  const subject = query.match(/\bkes\s+kehtest(?:ab|avad)\s+(.+)$/u)?.[1] || "";
  return termsFor(subject.match(/[\p{L}\p{N}']+/gu) || []);
}

// "sama palju" and "nii palju" compare or intensify; they do not ask how much.
const EQUATIVE_DEGREE = /(?<![\p{L}\p{N}'])(?:sama|niisama|nii)\s+palju\w*/gu;

export function withoutEquativeDegree(text) {
  return text.replace(EQUATIVE_DEGREE, " ").replace(/\s+/gu, " ").trim();
}

function hasQuantitativeFrame(query, words) {
  return words.some((word) => QUANTITY_WORDS.has(word))
    || /\b(?:palju\w*|kui\s+suur\w*)\b/u.test(withoutEquativeDegree(query));
}

function termsFor(words, ignoredWords) {
  const terms = [];
  for (const word of words) {
    if (QUESTION_WORDS.has(word) || PERMISSION_WORDS.has(word) || ignoredWords?.has(word)) continue;
    const term = canonicalTerm(word);
    if (!terms.includes(term)) terms.push(term);
    if (terms.length === MAX_TERMS) break;
  }
  return terms;
}

// SQL discovery can ignore conversational words before they consume a subject
// slot. The original wording still reaches intent, privacy and answer checks.
export function lexicalSubjectTerms(query, ignoredWords) {
  const text = stripAnswerStyleHints(normalizeQuery(query));
  const subject = namedDefinitionSubject(text);
  return subject ? [subject] : termsFor(text.match(/[\p{L}\p{N}']+/gu) || [], ignoredWords);
}

function definitionClauseSubject(clause) {
  const text = stripAnswerStyleHints(normalizeQuery(clause));
  const namedSubject = namedDefinitionSubject(text);
  if (namedSubject) return namedSubject;
  const words = text.split(" ");
  return hasDefinitionFrame(text, words) ? termsFor(words)[0] : null;
}

function hasDistinctDefinitionClauses(query) {
  const clauses = splitIndependentQuestions(query);
  if (!clauses) return false;
  const first = definitionClauseSubject(clauses[0]);
  const second = definitionClauseSubject(clauses[1]);
  return Boolean(first && second && first !== second);
}

const SUPPORTED_SUBJECT_TERMS = {
  clearcut: new Set(["lageraie", "raie", "mets"]),
  forest: new Set(["mets", "metsamaa"]),
};
const CONCEPT_CONTEXT_TERMS = new Set([
  "millistel", "teha", "tegemine", "seadus", "seaduse", "seaduses", "jargi", "järgi",
  "mõistes", "mottes", "kriteerium", "kriteeriumi", "kriteeriumid", "kriteeriumide",
  "fao", "fra", "smi", "statistika", "statistiline", "statistilise", "statistilist", "statistiliselt",
]);

export function supportsIntentConcept(analysis) {
  if (analysis?.hasDistinctDefinitionClauses) return false;
  const subjects = SUPPORTED_SUBJECT_TERMS[analysis?.topic];
  if (!subjects) return true;
  const terms = Array.isArray(analysis.terms) ? analysis.terms : [];
  if (!terms.some((term) => subjects.has(term))
    || !terms.every((term) => subjects.has(term) || CONCEPT_CONTEXT_TERMS.has(term))) return false;
  if (analysis.topic !== "clearcut" || !analysis.normalizedQuery
    || !terms.some((term) => term === "mets" || term === "raie")) return true;

  // "metsas" can describe where a clearcut happens, but "lageraie ja mets"
  // names two concepts. Do not select the single-definition route for both.
  const words = stripAnswerStyleHints(analysis.normalizedQuery).split(" ");
  return !words.some((word, index) => {
    if (word !== "ja" && word !== "ning" && word !== "või") return false;
    const left = canonicalTerm(words[index - 1]);
    const right = canonicalTerm(words[index + 1]);
    return left !== right && subjects.has(left) && subjects.has(right);
  });
}

export function analyzeQueryIntent(query) {
  const normalizedQuery = normalizeQuery(query);
  const routingQuery = stripAnswerStyleHints(normalizedQuery);
  const words = routingQuery.match(/[\p{L}\p{N}']+/gu) || [];
  const namedDefinition = NAMED_DEFINITION_FRAME.exec(routingQuery);
  const namedSubject = singleNamedDefinitionSubject(routingQuery, namedDefinition);
  const terms = namedSubject ? [namedSubject] : termsFor(words);
  const topic = topicFor(namedSubject ? terms : words.map(canonicalTerm));
  const hasNoticeRequirement = topic === "forest_notice" && hasNoticeRequirementFrame(normalizedQuery);
  const hasProcedure = topic === "forest_notice" && hasProcedureFrame(words);
  const hasQuantity = hasQuantitativeFrame(routingQuery, words);
  const hasCriteria = hasCriteriaFrame(routingQuery, words);
  const hasPermission = hasPermissionFrame(routingQuery, words);
  const hasAuthority = hasLegalAuthorityFrame(normalizedQuery);
  const authoritySubjectTerms = hasAuthority ? legalAuthoritySubjectTerms(routingQuery) : [];
  const hasDefinition = Boolean(namedDefinition) || hasDefinitionFrame(routingQuery, words)
    || ((topic === "clearcut" || topic === "forest")
      && /^(?:palun )?(?:selgita(?:ge)?|seleta(?:ge)?|defineeri(?:ge)?) /u.test(routingQuery)
      && supportsIntentConcept({ topic, terms }));

  let intent = "general";
  if (hasNoticeRequirement) intent = "conditions";
  else if (hasProcedure) intent = "procedure";
  else if (hasCriteria) intent = "criteria";
  else if (hasPermission) intent = "conditions";
  else if (hasAuthority) intent = "conditions";
  else if (hasQuantity) intent = "quantitative";
  else if (hasDefinition) intent = "definition";

  return {
    intent,
    topic,
    normalizedQuery,
    terms,
    authoritySubjectTerms,
    hasDistinctDefinitionClauses: intent === "definition" && terms.length > 1 && hasDistinctDefinitionClauses(query),
  };
}
