import { extractAnswersQuery } from "./answer_coverage.mjs";
import { comparisonSubjects } from "./comparison_query.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { containsAnswerDirective, evidencePackMatchesSources } from "./evidence-pack.mjs";
import { assertAnswerAddressesQuery } from "./llm_answer_validation.mjs";
import { assertClaimGrounding, groundingValidationContext } from "./llm_claim_grounding.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { guidanceEvidenceAppliesToClaim, guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, passageDisclaimsEvidence, splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";

// This route quotes qualitative source statements. Negation, conditional
// scope, dates and legal decisions need their own evidence contracts instead.
const UNSAFE_QUESTION = /\b(?:ei|mitte|pole|puudub|puuduvad|kui|enne|parast|ainult|uksnes|tohib|tohi|voib|voivad|peab|tuleb)\b|\b(?:luba|lubat|keelat|oigus|seadus|eeskiri|kohustus)\w*/u;
const NEGATIVE_PASSAGE = /\b(?:ei|mitte|pole|puudub|puuduvad)\b/u;
const DEPENDENT_OPENING = /^(?:see|need|nende|selle|selleks|selleparast|seetottu|seeparast|nad|tema|ta|selline|aga|kuid|seega)\b/u;
const QUESTION_REPORT = /\b(?:selgit\w*|kasitle\w*|kirjel\w*|tutvusta\w*|uurit\w*|vaatle\w*|analuusi\w*)\b(?:\s+\w+){0,6}\s+(?:mis|mida|miks|kuidas|milline|millised)\b/u;

function safeClause(clause) {
  const text = normalize(clause);
  return !/^kas\b/u.test(text) && !UNSAFE_QUESTION.test(text) && !/\d/u.test(text)
    && !queryNeedsFreshness(clause) && !asksForDuration(clause) && !asksForPreciseQuantity(clause)
    && !comparisonSubjects(clause).length && ["general", "definition"].includes(analyzeQueryIntent(clause).intent);
}

/** Select each independent answer from its own intact, admitted source span. */
export function independentQuestionEvidence(query, draft, evidencePack) {
  const clauses = splitIndependentQuestions(query);
  if (!clauses || !evidencePackMatchesSources(evidencePack, draft?.sources)) return null;
  const validationContext = groundingValidationContext(evidencePack);
  const claims = [];
  const missing = [];
  for (const [index, clause] of clauses.entries()) {
    let claim = null;
    if (safeClause(clause)) {
      for (const entry of evidencePack.entries) {
        const source = draft.sources.find((item) => item.citation === entry.citation);
        if (!source || source.sourceTier !== "official" || source._lawSection
          || !sourceCanSupportPublicCitation(source).eligible
          || !guidanceEvidenceAppliesToQuery(source, clause)
          || /(?:^|\.)riigiteataja\.ee$/iu.test(new URL(source.url).hostname)) continue;
        for (const passage of splitTextPassages(entry.content)) {
          const text = passage.trim();
          const normalized = normalize(text);
          if (text.length < 35 || text.includes("?") || !hasCompleteSentenceEnding(text)
            || DEPENDENT_OPENING.test(normalized) || NEGATIVE_PASSAGE.test(normalized) || QUESTION_REPORT.test(normalized)
            || passageDisclaimsEvidence(text) || containsAnswerDirective(text)
            || !guidanceEvidenceAppliesToClaim(source.evidenceScope, text)
            || !extractAnswersQuery(clause, text)) continue;
          try {
            assertAnswerAddressesQuery(text, clause, "source extract");
            assertClaimGrounding(text, [entry.citation], draft, "source extract", clause, validationContext);
            claim = { text, citation: entry.citation };
            break;
          } catch {
            // A word match without independent claim and source grounding is
            // not an answer to this clause.
          }
        }
        if (claim) break;
      }
    }
    if (claim) {
      if (!claims.some((item) => item.text === claim.text && item.citation === claim.citation)) claims.push(claim);
    } else {
      missing.push(index + 1);
    }
  }
  return { claims, missing, clauses };
}
