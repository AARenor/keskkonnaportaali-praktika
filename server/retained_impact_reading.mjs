import { containsAnswerDirective } from "./evidence-pack.mjs";
import { coordinatedImpactFacets } from "./llm_answer_validation.mjs";
import { causalPropositions } from "./llm_claim_grounding.mjs";
import { allowsGeneralReading, openSourcePermission } from "./open_question_alignment.mjs";
import { hasCompleteSentenceEnding, passageDisclaimsEvidence, splitTextPassages } from "./search_evidence.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { normalize, textHasQueryRoot } from "./search_query_terms.mjs";
import { containsUnsafeInstruction } from "./search_query_safety.mjs";
import { SOURCE_EVIDENCE_BODY_CHARS } from "./source-registry.mjs";

const MAX_IMPACT_PASSAGE_CHARS = 540;
const NEGATION_OR_CONTRAST = /\b(?:ei|pole|mitte|kuid|ent|seevastu)\b|\baga\b(?! ka\b)/u;

function coversOperand(words, roots) {
  return words.some((_, index) => roots.every((root, offset) => {
    const word = words[index + offset]?.word;
    return word !== undefined && textHasQueryRoot(word, root);
  }));
}

// Read a whole factual sentence, with its source's caveats. Merely naming the
// requested subject or having the right words on the wrong side of a causal
// relation never supplies a facet.
export function selectRetainedImpactReading(query, retained, { now = Date.now() } = {}) {
  if (!allowsGeneralReading(query)) return null;
  const impact = coordinatedImpactFacets(query, { verbFirst: true });
  if (!impact || impact.facets.length > 3) return null;
  const { head, predicate, causeRoots, targets, facets } = impact;
  let best = null;
  let bestCount = 0;
  for (const document of retained) {
    if (document.evidenceScope != null || typeof document.content !== "string") continue;
    const permission = openSourcePermission(document, now);
    if (!permission) continue;
    const limit = Math.min(permission.limit ?? MAX_IMPACT_PASSAGE_CHARS, MAX_IMPACT_PASSAGE_CHARS);
    const body = document.content.slice(0, SOURCE_EVIDENCE_BODY_CHARS).normalize("NFKC").replace(/\s+/gu, " ").trim();
    for (const text of splitTextPassages(body)) {
      if (text.length > limit || !hasCompleteSentenceEnding(text) || !body.includes(text)
        || text.includes("?") || passageDisclaimsEvidence(text) || containsUnsafeInstruction(text)
        || containsAnswerDirective(text) || sanitizeLlmEvidenceText(text) !== text
        || NEGATION_OR_CONTRAST.test(normalize(text))) continue;
      const bindings = causalPropositions(text);
      if (bindings.length !== 1) continue;
      const [binding] = bindings;
      if (!binding || binding.negated || !coversOperand(binding.cause, causeRoots)) continue;
      const covered = facets.map((roots) => coversOperand(binding.effect, roots));
      const count = covered.filter(Boolean).length;
      if (count <= bestCount) continue;
      bestCount = count;
      best = {
        document, text, passages: [text], exact: true, impactReading: true,
        coverageQuery: `${head} ${predicate} ${targets.filter((_, index) => covered[index]).join(" ja ")}`,
        missingFacets: facets.flatMap((_, index) => covered[index] ? [] : [index + 1]),
      };
      if (count === facets.length) return best;
    }
  }
  return best;
}
