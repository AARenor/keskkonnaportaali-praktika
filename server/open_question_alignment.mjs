import { comparisonSubjects } from "./comparison_query.mjs";
import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";
import { analyzeQueryIntent, stripAnswerStyleHints, supportsIntentConcept } from "./query_intent.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { FOREST_VOCABULARY_PATTERN, normalize, STOP_WORDS } from "./search_query_terms.mjs";
import { SOURCE_EVIDENCE_BODY_CHARS, SOURCE_EVIDENCE_COPY_CHARS, sourceCanSupportPublicCitation, sourceCopyPermission } from "./source-registry.mjs";

const QUESTION_START = /^(?:kas|kuidas|kui|kust|kus|miks|mis|mida|mille|millal|millise\w*|mitu)\b/u;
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
const PROCESS_ENDING = /(?:misele|miseks|misel|misest|mise|mist|mine|nuks|nud|takse|ma|da)$/u;
const CASE_ENDING = /(?:desse|tesse|dest|test|dega|tega|tele|dele|ide|id|ks|lt|st|le|ga|te|de|d|l|t|s|e)$/u;
const BROAD_WORDS = new Set([
  ...REVIEWED_QUERY_WORD_FORMS.mets, ...REVIEWED_QUERY_WORD_FORMS.raie,
  "andmeid", "arusaam", "arusaada", "poolest", "erineb", "erinevad", "erineda",
  "peaksin", "tohib", "tohivad", "teatud", "olema", "parast",
]);
const BACKGROUND_SITE = /^(?:lank|langi(?:le|lt|l|s|st|ga|d)?)$/u;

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
  const question = normalize(clauses.slice(firstQuestion).join(" "));
  const words = stripAnswerStyleHints(question).split(" ").filter((word) => !ELABORATION_WORD.test(word));
  const classification = queryClassification(words);
  const result = classification?.result;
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
    for (const passage of splitTextPassages(document.content.slice(0, SOURCE_EVIDENCE_BODY_CHARS))) {
      if (passage.normalize("NFKC").length > limit) continue;
      best = Math.max(best, scorePassage(passage));
      if (best === 4) break;
    }
    return best;
  }

  return { scoreDocument, scorePassage };
}
