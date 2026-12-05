import { queryNeedsFreshness } from "./corpus_query.mjs";
import { numberOccurrences } from "./numeric_occurrences.mjs";
import { measurementPeriodMatches } from "./measurement_period.mjs";
import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { openSourcePermission } from "./open_question_alignment.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { normalize, queryRootVariants } from "./search_query_terms.mjs";
import { guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { SOURCE_EVIDENCE_COPY_CHARS } from "./source-registry.mjs";

// Only a complete total question followed by an explicit question about a
// component is eligible. The source must state that relationship itself.
function prepareQuestion(query, now) {
  const text = String(query || "").normalize("NFC").trim();
  const withoutYears = text.replace(/\b(?:19|20)\d{2}\b/gu, " ");
  if (text.length > 240 || queryNeedsFreshness(withoutYears)
    || !["national-default", "national-estonia"].includes(classifyForestryGeographyScope(text).kind)) return null;
  const match = /^mitu\s+(\p{L}{5,})\b([^?]*)\?\s*mitu\s+neist\s+(?:põhjustas|põhjustasid|oli|olid)\s+(\p{L}{4,})\s*\?$/iu.exec(text);
  if (!match) return null;
  const qualifier = normalize(match[2]).trim();
  if (!/^(?:(?:registreeriti|oli|toimus|esitati|leiti|kokku|eestis|aastal|aasta|19\d{2}|20\d{2})\s*)*$/u.test(qualifier)) return null;
  const years = [...text.matchAll(/\b(?:19|20)\d{2}\b/gu)].map(([year]) => year);
  if (years.length !== 1 || Number(years[0]) >= new Date(now).getUTCFullYear()) return null;
  return { subject: normalize(match[1]), component: normalize(match[3]), year: years[0],
    requiresEstonia: /\beestis\b/u.test(qualifier) };
}

function commonSuffixLength(left, right) {
  let length = 0;
  while (length < left.length && length < right.length
    && left[left.length - length - 1] === right[right.length - length - 1]) length += 1;
  return length;
}

export function selectCountedComponentReading(query, candidates, { now = Date.now() } = {}) {
  const question = prepareQuestion(query, now);
  if (!question) return null;
  for (const document of candidates || []) {
    if (document.evidenceScope != null || !guidanceEvidenceAppliesToQuery(document, query, { now })) continue;
    const permission = openSourcePermission(document, now);
    if (!permission) continue;
    const body = String(document.content || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
    for (const sentence of splitTextPassages(body)) {
      if (!hasCompleteSentenceEnding(sentence)
        || sentence.length > Math.min(permission.limit ?? SOURCE_EVIDENCE_COPY_CHARS, SOURCE_EVIDENCE_COPY_CHARS)
        || !body.includes(sentence) || sanitizeLlmEvidenceText(sentence).replace(/\s+/gu, " ").trim() !== sentence) continue;
      const sourceScope = classifyForestryGeographyScope(sentence);
      if (!["national-default", "national-estonia"].includes(sourceScope.kind)
        || (question.requiresEstonia && !/\beesti\w*\b/u.test(normalize(sentence)))) continue;
      const numbers = numberOccurrences(sentence);
      if (numbers.length !== 3 || numbers[0].number !== question.year
        || !measurementPeriodMatches(sentence, question.year)
        || numbers[1].units.size || numbers[2].units.size) continue;
      const totalPart = normalize(sentence.slice(numbers[1].end, numbers[2].index));
      const association = /\b(?:sealhulgas|sh)\b/u.exec(totalPart);
      if (!association || !queryRootVariants(question.subject).some((term) => totalPart.slice(0, association.index).includes(normalize(term)))) continue;
      const componentPart = normalize(sentence.slice(numbers[2].end)).trim().split(/\s+/u)[0] || "";
      if (!componentPart.startsWith(question.component)
        || commonSuffixLength(componentPart, question.subject) < 6) continue;
      return { document, sentence, text: sentence, classification: true };
    }
  }
  return null;
}
