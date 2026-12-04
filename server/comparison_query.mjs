import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";
import { analyzeQueryIntent, stripAnswerStyleHints } from "./query_intent.mjs";
import { forestEvidenceIntent, normalize, queryTerms, rootIsDomain, textHasQueryRoot } from "./search_query_terms.mjs";

// Several specific nouns may be collapsed to one general retrieval root. Keep
// those nouns separate when the question explicitly compares them, rather
// than treating every source on the general topic as a source on both sides.
const COMPARISON_FRAME = /\b(?:vahe|erine\w*|erist\w*|vordl\w*|vordle\w*|vs)\b/u;

const FELLING_TYPES = new Map(
  ["lage", "uuendus", "valgustus", "harvendus"].flatMap((prefix) =>
    REVIEWED_QUERY_WORD_FORMS.raie.map((form) => [`${prefix}${form}`, `${prefix}raie`])),
);
const FELLING_COMPARISON_CUE = /^(?:vahe(?:d|t|ga)?|erine\w*|erist\w*|vord\w*|vs|(?:see)?sama\w*|sunonuum\w*|kuulu\w*|holm\w*|suhest\w*|liigitu\w*|laheb|loetakse|peetakse)$/u;
const FELLING_TYPE_WORDS = new Set([
  ...REVIEWED_QUERY_WORD_FORMS.raie,
  "kas", "mis", "mida", "milles", "mille", "millest", "millele", "millel", "millega", "milleta", "millesse", "milleni",
  "kuidas", "milline", "millised",
  "on", "ole", "pole", "ei", "ja", "ning", "voi", "aga", "kuid", "kui", "ka", "vaid",
  "uks", "uhe", "uht", "kaks", "kolm", "need", "neid", "nende", "neil", "neist", "nendest", "nendega",
  "see", "seda", "selle", "sellega", "sellest", "teine", "teisest", "teineteisest", "viimane",
  "asi", "asjad", "all", "alla", "hulka", "hulgast", "osa", "poolest", "omavahel", "molemad",
  "ikka", "uldse", "tegelikult", "taiesti", "sisuliselt", "tapselt", "pigem", "palun", "mulle", "kohta",
  "utle", "raagi", "utleb", "kirjeldab", "selgita", "seleta", "tahendab", "tahendavad",
  "nimetatakse", "nimetada", "metsanduses", "metsaseadus", "metsaseaduse", "seaduses",
  "seaduse", "jargi", "kohaselt",
]);
const FELLING_CONCEPT_WORD = /^(?:liig\w*|liik\w*|alaliig\w*|alaliik\w*|vorm\w*|termin\w*|moist\w*|raie(?:liig|liik|viis)\w*|laiem\w*|kitsam\w*)$/u;
const FELLING_PURPOSE = /\beesmar[kg]\w*\b/u;
const FELLING_MEMBERSHIP_LINK = /^(?:on|pole|ei ole)(?: (?:uks|ikka|tegelikult|sisuliselt|samuti))?$/u;

export function asksForFellingComparisonPurpose(query) {
  return FELLING_PURPOSE.test(normalize(query));
}

// For this legal comparison, every content word must refer to the practices
// or their relationship. A place, date, restriction or effect needs its own
// evidence; don't replace such questions with a comparison of legal types.
export function plainFellingTypeComparisonSubjects(query) {
  const text = String(query || "");
  if (!text || text.length > 180) return [];
  const words = stripAnswerStyleHints(normalize(text)).split(/\s+/u);
  const subjects = new Set();
  let compares = false;
  let previousSubject = -1;
  for (const [index, word] of words.entries()) {
    const type = FELLING_TYPES.get(word);
    if (type) {
      subjects.add(type);
      if (previousSubject >= 0 && FELLING_MEMBERSHIP_LINK.test(words.slice(previousSubject + 1, index).join(" "))) compares = true;
      previousSubject = index;
    } else if (FELLING_COMPARISON_CUE.test(word)) {
      compares = true;
    } else if (!FELLING_TYPE_WORDS.has(word) && !FELLING_CONCEPT_WORD.test(word) && !FELLING_PURPOSE.test(word)) {
      return [];
    }
  }
  return compares && subjects.size >= 2 ? [...subjects] : [];
}

function linkedComparisonSubjects(sentence, subjects) {
  const words = normalize(sentence).split(" ");
  const positions = subjects.map((subject) => words.findIndex((word) =>
    word === subject || (subject.length >= 5 && word.startsWith(subject.slice(0, 5))
      && textHasQueryRoot(word, subject))));
  if (positions.some((position) => position < 0)) return false;
  const linked = positions.slice(1).every((position, index) => position > positions[index]
    && words.slice(positions[index] + 1, position).some((word) =>
      ["ja", "ning", "voi", "vs"].includes(word) || /^(?:erine|erist|vordl)/u.test(word)));
  if (linked) return true;
  // An imperative can compare two adjacent subjects without a conjunction.
  // A different domain subject between the verb and this pair means the
  // pair instead contains a qualifier, not the two comparison operands.
  if (subjects.length !== 2 || positions[1] !== positions[0] + 1) return false;
  // In "erineb A B" the second operand follows the first without a
  // conjunction. Limit this shape to the complete pair, not a trailing
  // place, year, or other qualifier.
  if (/^erine(?:b|vad)$/u.test(words[positions[0] - 1] || "")
    && positions[1] === words.length - 1) return true;
  const imperative = words.findIndex((word) => /^vordle/u.test(word));
  return imperative >= 0 && imperative < positions[0]
    && !words.slice(imperative + 1, positions[0]).some((word) => queryTerms(word).some(rootIsDomain));
}

export function comparisonSubjects(query) {
  const fellingTypes = plainFellingTypeComparisonSubjects(query);
  for (const sentence of String(query || "").split(/[?!.]+/u)) {
    if (!COMPARISON_FRAME.test(normalize(sentence)) || forestEvidenceIntent(sentence)) continue;
    const groups = new Map();
    for (const term of analyzeQueryIntent(sentence).terms) {
      const subject = normalize(term);
      const roots = queryTerms(subject).filter(rootIsDomain);
      if (roots.length !== 1) continue;
      const group = groups.get(roots[0]) || [];
      if (!group.some((existing) => textHasQueryRoot(subject, existing) && textHasQueryRoot(existing, subject))) {
        group.push(subject);
      }
      groups.set(roots[0], group);
    }
    const comparison = [...groups.values()].find((group) =>
      group.length >= 2 && linkedComparisonSubjects(sentence, group));
    if (comparison && comparison.length >= fellingTypes.length) return comparison;
  }
  return fellingTypes;
}

const GENERIC_COMPARISON_WORDS = new Set([
  "raie", "raieviis", "raieviisid", "raieliik", "raieliigid", "uuendusraie",
  "hooldusraie", "metsaraie", "metsanduslik", "metsa", "mets", "puud",
  "liik", "viis", "meetod", "tegevus", "selles", "sellest", "molemad",
  "mone", "kohta", "puhul", "nende", "sama", "erinevus", "vahe",
]);
const INFORMATION_ONLY = /\b(?:lisateav\w*|lisainfo\w*|rohkem\s+teavet|loe\s+lisaks)\b/u;

function isPredicate(word) {
  return ["on", "oli", "olid", "oleks", "toob", "annab", "saab"].includes(word)
    || (word.length >= 5 && ["b", "vad", "takse", "dakse"].some((ending) => word.endsWith(ending)));
}

function isSubstantiveForSubject(passage, subject, subjects) {
  const text = normalize(passage);
  if (!text || INFORMATION_ONLY.test(text)) return false;
  const words = text.split(" ");
  const position = words.findIndex((word) => textHasQueryRoot(word, subject));
  if (position < 0) return false;
  const nextSubject = words.findIndex((word, index) => index > position
    && subjects.some((other) => other !== subject && textHasQueryRoot(word, other)));
  const end = nextSubject < 0 ? words.length : nextSubject;
  const relevant = words.slice(position + 1, end);
  const predicate = relevant.findIndex((word) => word === "tehakse" || isPredicate(word));
  const meaningful = (word) => word.length >= 4 && !GENERIC_COMPARISON_WORDS.has(word)
    && !subjects.some((item) => textHasQueryRoot(word, item));
  if (predicate >= 0) return relevant.slice(predicate + 1).some(meaningful);
  // A passive statement can name the practice as its object after the verb.
  const prefix = words.slice(0, position);
  const purposeSubject = String(passage || "").match(/\(([^()]*)\)\s*[.!?]?\s*$/u)?.[1];
  const namesPurpose = prefix.includes("tehakse") && purposeSubject && textHasQueryRoot(purposeSubject, subject);
  return nextSubject < 0 && (prefix.some(isPredicate) || namesPurpose) && prefix.some(meaningful);
}

// Headings, source-navigation phrases and a shared category alone do not
// establish how either practice works. The caller supplies complete sentences
// from actual answer fields, never titles or citation metadata.
export function comparisonSubjectCoverage(query, passages = []) {
  const subjects = comparisonSubjects(query);
  const statements = Array.isArray(passages) ? passages : [];
  return {
    subjects,
    missing: subjects.filter((subject) => !statements.some((passage) =>
      isSubstantiveForSubject(passage, subject, subjects))),
  };
}
