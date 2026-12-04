// Split only explicitly framed questions. A bare conjunction is not a second
// question: it can instead name another subject or a condition on the first.
const QUESTION_START = /^(?:(?:palun|lühidalt)[,:]?\s+)?(?:mis|mida|kuidas|kuhu|kes|kas|millal|milline|millised|kui)\b/iu;
const QUESTION_BOUNDARY = /(?:\?\s*(?:(?:ja|ning)\s+)?|,?\s+(?:ja|ning)\s+)(?=(?:mis|mida|kuidas|kuhu|kes|kas|millal|milline|millised|kui)\b)/giu;
const COMPARISON = /(?<!\p{L})(?:vahe|erinev\p{L}*|erineb|võrd\p{L}*|vord\p{L}*)(?!\p{L})/iu;
const UNSPLIT_COORDINATION = /(?<!\p{L})(?:ja|ning|või)(?!\p{L})/iu;

export function splitIndependentQuestions(query) {
  const text = String(query || "").normalize("NFC").trim();
  if (!text || text.length > 180 || COMPARISON.test(text)) return null;
  const boundaries = [...text.matchAll(QUESTION_BOUNDARY)];
  if (boundaries.length !== 1) return null;
  const boundary = boundaries[0];
  const questions = [
    text.slice(0, boundary.index).trim(),
    text.slice(boundary.index + boundary[0].length).trim(),
  ];
  if (questions.some((question) => !QUESTION_START.test(question)
    || question.split(/\s+/u).length < 2
    || /[?!.;:]/u.test(question.replace(/[?!]$/u, ""))
    || UNSPLIT_COORDINATION.test(question)
    || /(?<!\p{L})kui(?!\p{L})/iu.test(question.replace(/^kui\b/iu, "")))) return null;
  return questions;
}
