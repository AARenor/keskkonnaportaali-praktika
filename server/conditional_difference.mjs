import { atomicTokensShareInflection } from "./llm_claim_grounding.mjs";
import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";
import { normalize } from "./search_query_terms.mjs";
import { splitTextPassages } from "./search_evidence.mjs";

const FOREST_FORMS = new Set(REVIEWED_QUERY_WORD_FORMS.mets);

// This is an evidence witness for a bounded comparison frame, not an alias
// for a measurement. It keeps result, minuend and removed quantity in their
// own positions and admits no extra condition from the model.
function questionFrame(query) {
  const words = normalize(query).split(" ");
  if (words.length < 9 || words[0] !== "mis" || words[1] !== "juhtub"
    || words[3] !== "ja" || !/^vordlus\w*$/u.test(words[5]) || words[6] !== "kui") return null;
  if (words[2].length < 4 || words[4].length < 4 || words[7] !== "osa"
    || words.slice(7).length < 3 || words.slice(7).length > 8) return null;
  return { subjects: [words[2], words[4]], condition: words.slice(7) };
}

function sourceDifference(sentence) {
  const words = normalize(sentence).split(" ");
  if (words.length < 9 || words[1] !== "saadakse" || words[2] !== "kui"
    || !words[3].endsWith("st") || words[4] !== "arvatakse" || words[5] !== "maha") return null;
  let removed = words.slice(6);
  const alternative = removed.indexOf("ehk");
  if (alternative >= 0) {
    // A single adverb plus participle after "ehk" restates the preceding
    // participle; the following two words are the same removed quantity.
    const rest = removed.slice(alternative + 1);
    if (alternative < 1 || rest.length !== 4 || !rest[0].endsWith("lt")
      || !/(?:nud|tud)$/u.test(rest[1]) || !/(?:nud|tud)$/u.test(removed[alternative - 1])) return null;
    removed = [...removed.slice(0, alternative), ...rest.slice(-2)];
  }
  return { result: words[0], minuend: words[3], removed };
}

function proposedDifference(text) {
  const words = normalize(text).split(" ");
  if (words[0] !== "kui") return null;
  const resultAt = words.indexOf("saadakse", 1);
  const actionAt = words.findIndex((word, index) => index > resultAt + 1
    && ["lahutamisega", "liitmisega", "korrutamisega", "jagamisega"].includes(word));
  if (resultAt < 2 || actionAt < resultAt + 4 || actionAt !== words.length - 2) return null;
  return {
    condition: words.slice(1, resultAt), result: words[resultAt + 1],
    removed: words.slice(resultAt + 2, actionAt), action: words[actionAt], minuend: words.at(-1),
  };
}

function sameQuantityWord(source, proposed, isHead) {
  if (atomicTokensShareInflection(source, proposed)) return true;
  // A bounded final consonant-to-vowel form is only used for the last word of
  // an otherwise matched quantity phrase, never for a subject or an operand.
  return isHead && source.length >= 4 && source.length === proposed.length
    && source.slice(0, -1) === proposed.slice(0, -1)
    && /[td]$/u.test(source) && /u$/u.test(proposed);
}

function eventStem(word) {
  for (const suffix of ["atakse", "etakse", "avate", "evate", "atud", "etud", "takse", "nud", "tud", "eb", "ab", "ib", "ub", "vad", "b"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) return word.slice(0, -suffix.length);
  }
  return "";
}

function sameSubjectInflection(left, right) {
  if (atomicTokensShareInflection(left, right)) return true;
  const forms = (word) => {
    const values = new Set([word]);
    for (const suffix of ["eid", "id", "de", "te", "d", "i", "e"]) {
      if (word.endsWith(suffix) && word.length - suffix.length >= 3) values.add(word.slice(0, -suffix.length));
    }
    return values;
  };
  const candidates = forms(right);
  if ([...forms(left)].some((form) => candidates.has(form))) return true;
  // Two-letter stems are accepted only in the bounded plural ending pair
  // where the source has the corresponding doubled final vowel.
  return left.length === 4 && left.endsWith("id") && right.endsWith("de")
    && right.slice(0, -2) === `${left.slice(0, -2)}${left[1]}`;
}

function conditionScopeMatches(context, source, sentence, previous) {
  if (!context.length) return true;
  const formula = normalize(sentence).split(" ");
  const preceding = normalize(previous).split(" ");
  const definesMinuend = preceding[1] === "on" && atomicTokensShareInflection(preceding[0], source.minuend);
  const boundWords = definesMinuend ? [...formula, ...preceding] : formula;
  return context.every((word) => {
    if (!FOREST_FORMS.has(word)) return boundWords.some((token) => atomicTokensShareInflection(word, token));
    // A forest stand can establish the ordinary forest scope when this
    // adjacent definition binds it to the very quantity being subtracted from.
    // Incidental compounds elsewhere in the entry cannot establish scope.
    return formula.some((token) => FOREST_FORMS.has(token))
      || preceding.some((token) => FOREST_FORMS.has(token))
      || (definesMinuend && preceding.some((token) => atomicTokensShareInflection("puistu", token)));
  });
}

function conditionsMatch(question, candidate, source, removedLength, sentence, previous) {
  const extra = source.removed.slice(0, source.removed.length - removedLength);
  const condition = [...candidate.condition];
  if (extra.length) {
    const at = condition.findIndex((_, index) => extra.every((word, offset) => condition[index + offset] === word));
    if (at < 0) return false;
    condition.splice(at, extra.length);
  }
  if (condition.length !== question.condition.length
    || condition.some((word, index) => word !== question.condition[index])) return false;
  const askedEvent = eventStem(question.condition.at(-1) || "");
  const askedSubject = question.condition.at(-2);
  const context = question.condition.slice(1, -2);
  return Boolean(askedEvent && candidate.removed.some((word) => eventStem(word) === askedEvent)
    && candidate.removed.slice(0, -1).some((word) => sameSubjectInflection(askedSubject, word))
    && conditionScopeMatches(context, source, sentence, previous));
}

function sameDifference(question, candidate, source, sentence, previous) {
  const [first, second] = question.subjects;
  const pairMatches = (atomicTokensShareInflection(first, source.result)
      && atomicTokensShareInflection(second, source.minuend))
    || (atomicTokensShareInflection(second, source.result)
      && atomicTokensShareInflection(first, source.minuend));
  if (!pairMatches || atomicTokensShareInflection(source.result, source.minuend)
    || candidate.action !== "lahutamisega" || candidate.result !== source.result || candidate.minuend !== source.minuend
    || candidate.removed.length < 2 || candidate.removed.length > source.removed.length) return false;
  const removed = source.removed.slice(-candidate.removed.length);
  if (!removed.every((word, index) => sameQuantityWord(word, candidate.removed[index], index === removed.length - 1))) return false;
  return conditionsMatch(question, candidate, source, removed.length, sentence, previous);
}

/** Return true only for the witnessed relation, false for a parsed mismatch. */
export function conditionalDifferenceCoverage(query, fields, evidencePack) {
  const question = questionFrame(query);
  if (!question) return null;
  let parsed = false;
  // A separate field cannot borrow this field's directional proof.
  if (fields.length !== 1) return fields.some((field) => proposedDifference(field.text)) ? false : null;
  for (const field of fields) {
    const candidate = proposedDifference(field.text);
    if (!candidate) continue;
    parsed = true;
    const citations = new Set(field.citations || []);
    for (const entry of evidencePack?.entries || []) {
      if (!citations.has(entry.citation)) continue;
      const passages = splitTextPassages(entry.content);
      for (const [index, sentence] of passages.entries()) {
        const source = sourceDifference(sentence);
        if (source && sameDifference(question, candidate, source, sentence, passages[index - 1])) return true;
      }
    }
  }
  return parsed ? false : null;
}
