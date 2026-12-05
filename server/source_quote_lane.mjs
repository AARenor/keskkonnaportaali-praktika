import { extractAnswersQuery } from "./answer_coverage.mjs";
import { comparisonSubjects } from "./comparison_query.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { containsAnswerDirective } from "./evidence-pack.mjs";
import { EU_FOREST_GUIDANCE_SCOPE, isReviewedEuForestGuidePassage } from "./eu_forest_guide.mjs";
import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { guidanceEvidenceAppliesToClaim, guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { sourceEvidenceBinding } from "./source-identity.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_COPY_CHARS, sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { FOREST_VOCABULARY_PATTERN, normalize, STOP_WORDS } from "./search_query_terms.mjs";

// This path quotes, never paraphrases. It is intentionally limited to the
// checked, non-binding guide until another producer has equivalent scope rules.
const DENIED_QUERY_WORDS = new Set([
  "ei", "mitte", "pole", "ainult", "uksnes", "kui", "enne", "parast", "ajal",
  "minu", "meie", "sinu", "teie", "oma", "see", "selle", "need", "nende",
]);
const NEGATION_WORDS = new Set(["ei", "mitte", "pole"]);
const NEGATIVE_OBJECT_QUESTIONS = new Set(["mida", "millist", "milliseid", "missugust", "missuguseid"]);
const SUBORDINATE_CLAUSE_WORDS = new Set(["kui", "juhul", "et", "mis", "kes", "kus", "kuhu", "millal", "sest", "kuna"]);
const CASE_ENDINGS = ["desse", "tesse", "dest", "test", "dega", "tega", "tele", "dele", "ide", "id", "ks", "lt", "st", "le", "ga", "te", "de", "d", "l", "t", "s", "e"];
const CAUSAL_STARTS = new Set(["seetottu", "selleparast", "seeparast", "therefore", "thus"]);
const CLAUSE_JOINS = new Set(["ja", "ning", "aga", "kuid", "voi"]);
const RELATION_GLUE = new Set(["seotud"]);
// Only this grammatical auxiliary is ignored. Every other question word,
// including frequency, time and scope modifiers, must be witnessed.
const QUESTION_GRAMMAR_FILLERS = new Set(["on"]);

function words(value) {
  return normalize(value).split(" ").filter(Boolean);
}

// Compare whole words and explicit case endings. A shared prefix is not a
// synonym, and a short substring inside an unrelated compound is not a match.
function forms(word) {
  const result = new Set([word]);
  for (const ending of CASE_ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= 5) {
      result.add(word.slice(0, -ending.length));
    }
  }
  return result;
}

function sameWord(left, right) {
  const rightForms = forms(right);
  return [...forms(left)].some((form) => rightForms.has(form));
}

function negativePredicates(tokens) {
  const predicates = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (!NEGATION_WORDS.has(tokens[index])) continue;
    if (tokens[index] === "mitte" && tokens[index + 1] === "ei") continue;
    let predicate = index + 1;
    if (tokens[predicate] === "ole") predicate += 1;
    if (!tokens[predicate]) return null;
    predicates.push(tokens[predicate]);
  }
  return predicates;
}

// Only a direct question for the object of a negative action requires this
// witness. A statement, reason question or subordinate missing-data condition
// can be answered by an explanation that does not repeat the negative wording.
export function sourceCoversQuestionNegation(query, answer) {
  const firstClause = String(query || "").split(/[,;:.!?]/u, 1)[0];
  const asked = words(firstClause);
  if (!NEGATIVE_OBJECT_QUESTIONS.has(asked[0]) || splitIndependentQuestions(query)) return true;
  const firstNegation = asked.findIndex((word) => NEGATION_WORDS.has(word));
  if (firstNegation < 0 || asked.slice(1, firstNegation).some((word) => SUBORDINATE_CLAUSE_WORDS.has(word))) return true;
  const predicates = negativePredicates(asked);
  if (!predicates?.length) return false;
  const clauses = splitTextPassages(answer)
    .flatMap((sentence) => sentence.split(/[,;:]|\b(?:aga|kuid|ent|ja|ning|v[õo]i)\b/iu));
  return predicates.every((predicate) => clauses.some((clause) => {
    if (!(negativePredicates(words(clause)) || []).some((candidate) => sameWord(predicate, candidate))) return false;
    return extractAnswersQuery(query, clause);
  }));
}

function appearsAsWord(word, tokens) {
  return tokens.some((token) => sameWord(word, token));
}

function allowedQuestion(query) {
  const raw = String(query || "").trim();
  if (!raw || raw.length > 180 || /\d|[,;:!]/u.test(raw)
    || (raw.match(/\?/gu) || []).length > 1 || /\.(?:\s|$)/u.test(raw)) return null;
  const terms = words(raw);
  if (!terms.length || terms.some((term) => DENIED_QUERY_WORDS.has(term))
    || analyzeQueryIntent(raw).intent !== "general"
    || classifyForestryGeographyScope(raw).kind !== "national-default"
    || asksForPreciseQuantity(raw) || asksForDuration(raw) || queryNeedsFreshness(raw)
    || splitIndependentQuestions(raw) || comparisonSubjects(raw).length) return null;
  return terms;
}

function objectQuestion(terms, previous, current) {
  if (terms[0] !== "mida") return false;
  const asked = terms.slice(1).filter((term) => !QUESTION_GRAMMAR_FILLERS.has(term));
  if (asked.length !== 3) return false;
  const earlier = words(previous);
  const later = words(current);
  if (earlier.length < 3 || earlier.length > 4 || earlier[1] !== "on") return false;
  for (const predicate of asked) {
    const at = later.indexOf(predicate);
    if (at < 1 || later[at - 1] !== "see") continue;
    const subject = asked.filter((term) => term !== predicate);
    // Both ordered components must make up the whole source subject. Merely
    // finding either component in a longer source word cannot establish it.
    if (subject.length !== 2 || earlier[0] !== subject.join("")) continue;
    const objects = later.slice(at + 1).filter((term) => term.length >= 4 && !STOP_WORDS.has(term));
    if (objects.length >= 2) return true;
  }
  return false;
}

function causalQuestion(terms, previous, current) {
  if (terms[0] !== "miks") return false;
  const asked = terms.slice(1).filter((term) => !QUESTION_GRAMMAR_FILLERS.has(term));
  if (asked.length < 3 || asked.length > 8) return false;
  const earlier = words(previous);
  const later = words(current);
  if (!CAUSAL_STARTS.has(later[0])) return false;
  const joinAt = later.findIndex((term, index) => index > 0 && CLAUSE_JOINS.has(term));
  const effect = joinAt < 0 ? later : later.slice(0, joinAt);
  const predicate = asked.find((term) => /(?:da|ta|ma|vad|b)$/u.test(term) && effect.includes(term));
  if (!predicate) return false;
  const objects = effect.slice(effect.indexOf(predicate) + 1)
    .filter((term) => term.length >= 4 && !STOP_WORDS.has(term) && !RELATION_GLUE.has(term));
  // The full object of the relation must be asked for. A source about a
  // subset cannot become an unqualified answer about the wider subject.
  if (!objects.length || objects.some((object) => !appearsAsWord(object, asked))) return false;
  let effectMatches = 0;
  for (const [index, term] of asked.entries()) {
    if (appearsAsWord(term, effect)) effectMatches += 1;
    // At most the leading forest subject may come from the reason. A time,
    // condition or other word there cannot qualify the consequence.
    else if (index !== 0 || !FOREST_VOCABULARY_PATTERN.test(term) || !sameWord(term, earlier[0])) return false;
  }
  // The target and its predicate must be in the same source clause, not
  // assembled from the reason, another clause or another source.
  return effectMatches >= 3;
}

export function hasUnresolvedCausalLead(query, answer = {}) {
  const sentences = splitTextPassages(answer.intro);
  return ["miks", "why"].includes(words(query)[0])
    && !answer.parts?.length && sentences.length === 1
    && CAUSAL_STARTS.has(words(sentences[0])[0]);
}

/** Select at most one exact, adjacent, source-bound explanation. */
export function selectSourceQuote(query, sources = [], { now = Date.now() } = {}) {
  const terms = allowedQuestion(query);
  if (!terms || !["mida", "miks"].includes(terms[0])) return null;
  for (const source of sources) {
    if (source?.sourceTier !== "official" || source.evidencePolicy !== "versioned"
      || source.evidenceScope !== EU_FOREST_GUIDANCE_SCOPE
      || !Number.isInteger(source.citation) || source.citation < 1
      || !sourceCanSupportPublicCitation(source, { now }).eligible
      || !isReviewedEuForestGuidePassage(source, { now })
      || !guidanceEvidenceAppliesToQuery(source, query, { now })) continue;
    const binding = sourceEvidenceBinding(source);
    if (!binding.witnessKey || !binding.version || !binding.snapshotHash) continue;
    const copy = projectSourceCopy({ ...source, summary: "", excerpt: "", answer: "", evidenceExcerpt: "" }, {
      purpose: "evidence", now, limit: SOURCE_EVIDENCE_COPY_CHARS, strict: true,
    });
    if (!copy.permitted || !copy.binding || !copy.fields.content) continue;
    const content = copy.fields.content.replace(/\s+/gu, " ").trim();
    const passages = splitTextPassages(content);
    for (let index = 0; index + 1 < passages.length; index += 1) {
      const previous = passages[index];
      const current = passages[index + 1];
      const quote = `${previous} ${current}`;
      if (!hasCompleteSentenceEnding(previous) || !hasCompleteSentenceEnding(current)
        || !content.includes(quote) || quote.length > SOURCE_EVIDENCE_COPY_CHARS
        || containsAnswerDirective(quote)
        || sanitizeLlmEvidenceText(quote).replace(/\s+/gu, " ") !== quote
        || !guidanceEvidenceAppliesToClaim(source.evidenceScope, quote)) continue;
      const kind = objectQuestion(terms, previous, current) ? "subject-reference"
        : causalQuestion(terms, previous, current) ? "cause-reference" : null;
      if (kind) return { citation: source.citation, quote, previous, current, kind };
    }
  }
  return null;
}
