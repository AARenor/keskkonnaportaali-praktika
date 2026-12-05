import { queryNeedsFreshness } from "./corpus_query.mjs";
import { claimTokens, numberOccurrences, tokensShareStem } from "./llm_claim_grounding.mjs";
import { assertAnswerAddressesQuery } from "./llm_answer_validation.mjs";
import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { openSourcePermission } from "./open_question_alignment.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { normalize, queryTerms } from "./search_query_terms.mjs";
import { guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { SOURCE_EVIDENCE_COPY_CHARS } from "./source-registry.mjs";

// This is an inclusion relation, not a subject or a source-specific vocabulary.
const INCLUSION_FRAME = /\b(?:sees|hulk\w*|sisald\w*|kuulu\w*|arvesta\w*|kaas\w*)\b/u;
const CLASS_FRAME = /^(?:hulk\w*|sisald\w*|kuulu\w*|arvesta\w*|kaas\w*)$/u;
const CONNECTED_CLASS = /^see\s+(?:ei\s+)?(?:sisalda\w*|holma\w*)\b/u;
const RESTRICTED_REQUEST = /(?:seadus|eeskiri|oigus|luba)|\b(?:maarus|paragrahv|kehtest|minu|meie|sinu|teie|oma|ei|mitte|pole)\w*\b/u;

function preparedQuestion(query) {
  const text = String(query || "").normalize("NFC").trim();
  const match = /^(.*?)\s+(?:ja|ning)\s+(kas\s+.+?)\??$/iu.exec(text);
  if (!match || text.length > 240 || queryNeedsFreshness(text) || asksForDuration(text)
    || analyzeQueryIntent(text).intent !== "quantitative"
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(text).kind)
    || RESTRICTED_REQUEST.test(normalize(text))) return null;
  const amountQuery = `${match[1].trim()}?`;
  if (!asksForPreciseQuantity(amountQuery) || !INCLUSION_FRAME.test(normalize(match[2]))) return null;
  const years = [...text.matchAll(/\b(?:19|20)\d{2}\b/gu)].map(([year]) => year);
  if (years.length !== 1) return null;
  const roots = queryTerms(amountQuery);
  const subjects = claimTokens(amountQuery).filter((word) => word.length >= 5
    && queryTerms(word).some((root) => roots.includes(root)));
  const classes = claimTokens(match[2]).filter((word) => word.length >= 5 && !CLASS_FRAME.test(normalize(word)));
  if (!subjects.length || !classes.some((word) => !subjects.some((subject) => tokensShareStem(word, subject)))) return null;
  return { amountQuery, year: years[0], subjects, classes };
}

function coversTokens(text, required) {
  const available = claimTokens(text);
  return required.every((word) => available.some((candidate) => tokensShareStem(word, candidate)));
}

function subjectBoundToMeasurement(figure, subjects, measurement) {
  const words = [...figure.matchAll(/\p{L}+/gu)];
  const offsets = subjects.map((subject) => words
    .filter((match) => match.index < measurement.index
      && claimTokens(match[0]).some((word) => tokensShareStem(word, subject)))
    .at(-1)?.index);
  if (offsets.some((offset) => offset === undefined)) return false;
  const lead = figure.slice(Math.min(...offsets), measurement.index);
  return !/[,;:]/u.test(lead)
    && !/\b(?:ja|ning|aga|kuid|seevastu|ei|mitte|pole)\b/u.test(normalize(lead));
}

// Source sentences, not topical matches, are the only evidence in this lane.
// A semicolon may link a measurement to an inclusion, so preserve the entire
// original sentence while checking the two clauses independently.
export function selectNumericInclusionReading(query, candidates, { now = Date.now() } = {}) {
  const question = preparedQuestion(query);
  if (!question) return null;
  let partial = null;
  for (const document of candidates) {
    if (document.evidenceScope != null || !guidanceEvidenceAppliesToQuery(document, query, { now })) continue;
    const permission = openSourcePermission(document, now);
    if (!permission) continue;
    const body = String(document.content || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
    const passages = splitTextPassages(body);
    for (let index = 0; index + 1 < passages.length; index += 1) {
      const figure = passages[index];
      const following = passages[index + 1];
      if (hasCompleteSentenceEnding(figure) || !hasCompleteSentenceEnding(following)) continue;
      const sentence = `${figure}; ${following}`;
      if (sentence.length > Math.min(permission.limit ?? SOURCE_EVIDENCE_COPY_CHARS, SOURCE_EVIDENCE_COPY_CHARS)
        || !body.includes(sentence) || sanitizeLlmEvidenceText(sentence).replace(/\s+/gu, " ").trim() !== `${figure} ${following}`
        || !coversTokens(figure, question.subjects)) continue;
      const numbers = numberOccurrences(figure);
      const measurements = numbers.filter(({ number, units }) => number !== question.year
        && ["area", "volume", "mass", "percent"].some((unit) => units.has(unit)));
      if (numbers.length !== 2 || numbers.filter(({ number }) => number === question.year).length !== 1
        || measurements.length !== 1 || !subjectBoundToMeasurement(figure, question.subjects, measurements[0])) continue;
      try {
        assertAnswerAddressesQuery(`${figure}.`, question.amountQuery);
      } catch {
        continue;
      }
      const classification = CONNECTED_CLASS.test(normalize(following))
        && !/\b(?:kuid|aga|seevastu|vaid|mitte|puudu\w*|valja|erand\w*)\b/u.test(normalize(following))
        && !numberOccurrences(following).length && coversTokens(following, question.classes);
      const reading = { document, sentence, text: classification ? sentence : `${figure}.`, classification };
      if (classification) return reading;
      partial ||= reading;
    }
  }
  return partial;
}
