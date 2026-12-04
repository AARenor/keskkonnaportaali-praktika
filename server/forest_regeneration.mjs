import { analyzeQueryIntent } from "./query_intent.mjs";
import { analyzePublicSearchQuery } from "./search_query_assessment.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { forestEvidenceIntent, normalize, queryTerms, rootIsDomain, textHasQueryRoot } from "./search_query_terms.mjs";

// This route only selects a legal condition about one named practice. It does
// not turn other forestry questions or empirical impacts into legal answers.
export function shelterwoodRegenerationQuestion(query) {
  const text = normalize(query);
  if (!textHasQueryRoot(text, "turberaie") || /\d/u.test(text) || forestEvidenceIntent(query)) return null;
  if (analyzePublicSearchQuery(query).hasLocation) return null;
  const namedPractices = analyzeQueryIntent(query).terms.map(normalize)
    .filter((term) => /^[a-z]{3,}rai(?:e|d)/u.test(term));
  if (namedPractices.some((term) => !textHasQueryRoot(term, "turberaie"))) return null;
  if (queryTerms(query).some((root) => rootIsDomain(root) && !["mets", "raie", "lubatavus"].includes(root))) return null;
  const regeneration = /\b(?:uuen|uuenda)\w*/u.test(text);
  const nextStage = /\braiejarg\w*/u.test(text) && /\bjargmi\w*/u.test(text)
    && /\b(?:millal|kaua|aeg\w*|ajavahemik\w*|tingimus\w*)\b/u.test(text);
  if (!regeneration && !nextStage) return null;
  const clauses = nextStage && regeneration ? splitIndependentQuestions(query) : null;
  const ecology = regeneration && (!nextStage || Boolean(clauses?.some((clause) =>
    /\b(?:uuen|uuenda)\w*/u.test(normalize(clause))
      && /\b(?:kuidas|miks|moju\w*|seos\w*|seotud)\b/u.test(normalize(clause)))));
  return { nextStage, regeneration, ecology };
}
