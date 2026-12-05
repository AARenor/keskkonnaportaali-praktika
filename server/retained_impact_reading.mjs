import { containsAnswerDirective } from "./evidence-pack.mjs";
import { coordinatedImpactFacets, isImpactProcessNoun } from "./llm_answer_validation.mjs";
import { atomicTokensShareInflection } from "./llm_claim_grounding.mjs";
import { allowsGeneralReading, openSourcePermission, retainedImpactOperands } from "./open_question_alignment.mjs";
import { hasCompleteSentenceEnding, passageDisclaimsEvidence, splitTextPassages } from "./search_evidence.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { normalize, queryTerms, textHasQueryRoot } from "./search_query_terms.mjs";
import { containsUnsafeInstruction } from "./search_query_safety.mjs";
import { SOURCE_EVIDENCE_BODY_CHARS } from "./source-registry.mjs";

const MAX_IMPACT_PASSAGE_CHARS = 540;
const NEGATION_OR_CONTRAST = /\b(?:ei|pole|mitte|kuid|ent|seevastu)\b|\baga\b(?! ka\b)/u;

const SCOPE_REFERENCE = /\b(?:allpool|(?:all)?jargnev\w*|seos|moju|tulemus\w*|jareldu\w*)\b/u;
const SCOPE_LIMIT = /\b(?:ainult|uksnes|vaid|kehti(?:b|vad)?|piirdub|piirduvad)\b/u;
const PAST_SCOPE = /^(?:eelmine|eelnev|varasem)\b/u;
const PROSPECTIVE_SCOPE = /^(?:(?:all)?jargnev|allpool kirjeldatud) (?:seos|moju|tulemus|jareldus) kehtib (?:(?:ainult|uksnes|vaid) )?/u;
const INLINE_LOCATIVE_PREFIX = /^(?:[a-z]+tud )?[a-z]+(?:des|tes) /u;

function sameProperty(requested, actual) {
  // Compare whole normalized words, including the end of a compound. Joining
  // adjacent words handles split compounds; se/seme is a noun case alternation.
  const left = requested.replaceAll(" ", "").replace(/seme$/u, "se");
  const right = actual.replaceAll(" ", "").replace(/seme$/u, "se");
  if (atomicTokensShareInflection(left, right)) return true;
  // The plural elative can name causes, as in "tingitud põudadest".
  // Match the inflected whole operand, not its broader catalogue topic.
  return atomicTokensShareInflection(left.replace(/[aeiou]dest$/u, ""), right.replace(/[aeiou]dest$/u, ""));
}

function effectNames(effect, relative) {
  const boundary = effect.lastIndexOf(" ");
  if (relative || boundary < 1 || !isImpactProcessNoun(effect.slice(boundary + 1))) return [effect];
  const property = effect.slice(0, boundary);
  const setting = INLINE_LOCATIVE_PREFIX.exec(property);
  // The setting constrains the quoted claim but is not part of the name of
  // the affected property. Only matching sees the shorter phrase.
  return setting ? [effect, property, property.slice(setting[0].length)] : [effect, property];
}

function namesCause(relation, head, causeRoots) {
  const phrase = head.split(" ").filter((word) => queryTerms(word).some((root) => causeRoots.includes(root))).join(" ");
  if (!relation.relative) return sameProperty(phrase, relation.cause);
  return relation.cause.split(/ (?:ja|ning|aga ka) /u).some((term) => term.endsWith("st") && sameProperty(phrase, term));
}

function missingCauseFacets(impact, relation, precedingScopes) {
  if (relation.effects.length !== 1) return null;
  const [effect] = relation.effects;
  if (!effectNames(effect, relation.relative).some((name) => sameProperty(impact.effect, name))) return null;
  const factorCount = impact.conditionIndex ? impact.conditionIndex - 1 : impact.targets.length;
  const factors = impact.targets.slice(0, factorCount);
  const covered = new Set();
  for (const term of relation.cause.split(/ (?:ja|ning|aga ka) /u)) {
    const index = factors.findIndex((factor) => sameProperty(factor, term));
    if (index >= 0 && (!relation.relative || term.endsWith("st"))) covered.add(index + 1);
    // Unknown active conjunctions may join independent clauses. Do not let
    // a known cause elsewhere in that sentence turn them into one witness.
    else if (!relation.relative) return null;
  }
  if (!covered.size) return null;
  if (impact.conditionIndex && precedingScopes.length === 1) {
    const scope = normalize(precedingScopes[0]);
    const next = PROSPECTIVE_SCOPE.exec(scope);
    if (next && scope.slice(next[0].length) === impact.condition) covered.add(impact.conditionIndex);
  }
  return impact.facets.flatMap((_, index) => covered.has(index + 1) ? [] : [index + 1]);
}

/** Missing positions for one already witnessed impact sentence, or null if none is proved. */
export function retainedImpactMissingFacets(impact, text, precedingScopes = []) {
  if (!impact || impact.facets.length > (impact.conditionIndex ? 4 : 3)) return null;
  const normalized = normalize(text);
  if (NEGATION_OR_CONTRAST.test(normalized)) return null;
  const relation = retainedImpactOperands(normalized);
  if (!relation) return null;
  if (impact.direction === "causes") return missingCauseFacets(impact, relation, precedingScopes);
  if (!namesCause(relation, impact.head, impact.causeRoots)) return null;
  const covered = new Set();
  for (const effect of relation.effects) {
    const names = effectNames(effect, relation.relative);
    const matches = impact.targets.flatMap((target, index) => names.some((name) => sameProperty(target, name)) ? [index] : []);
    if (matches.length > 1) return null;
    if (matches.length) {
      covered.add(matches[0]);
    } else {
      // Another nominal property of the same broad topic can be quoted
      // verbatim without counting it as the requested effect. An unbounded
      // clause (e.g. a second observation) cannot become part of this quote.
      const words = effect.split(" ");
      if (relation.relative || words.length !== 2 || !impact.facets.some((roots) => (
        roots.length === 1 && textHasQueryRoot(words[0], roots[0])
      ))) return null;
    }
  }
  return covered.size ? impact.facets.flatMap((_, index) => covered.has(index) ? [] : [index + 1]) : null;
}

function scopePrecedes(passage) {
  const text = normalize(passage);
  return !PAST_SCOPE.test(text) && SCOPE_REFERENCE.test(text) && SCOPE_LIMIT.test(text);
}

function safePassage(text) {
  return hasCompleteSentenceEnding(text) && !text.includes("?") && !passageDisclaimsEvidence(text)
    && !containsUnsafeInstruction(text) && !containsAnswerDirective(text) && sanitizeLlmEvidenceText(text) === text;
}

function coveredImpactQuery(impact, missingFacets) {
  if (impact.direction === "causes") {
    const factors = impact.targets.filter((_, index) => index + 1 !== impact.conditionIndex
      && !missingFacets.includes(index + 1));
    const condition = impact.conditionIndex && !missingFacets.includes(impact.conditionIndex) ? ` ${impact.condition}` : "";
    return `kuidas ${factors.join(" ja ")} ${factors.length === 1 ? "mojutab" : impact.predicate} ${impact.effect}${condition}`;
  }
  const targets = impact.targets.filter((_, index) => !missingFacets.includes(index + 1));
  return `${impact.head} ${impact.predicate} ${targets.join(" ja ")}`;
}

// Read a whole factual sentence, with its source's caveats. Merely naming the
// requested subject or having the right words on the wrong side of a causal
// relation never supplies a facet.
export function selectRetainedImpactReading(query, retained, { now = Date.now() } = {}) {
  if (!allowsGeneralReading(query)) return null;
  const impact = coordinatedImpactFacets(query, { verbFirst: true });
  if (!impact) return null;
  const { facets } = impact;
  let best = null;
  let bestCount = 0;
  for (const document of retained) {
    if (document.evidenceScope != null || typeof document.content !== "string") continue;
    const permission = openSourcePermission(document, now);
    if (!permission) continue;
    const limit = Math.min(permission.limit ?? MAX_IMPACT_PASSAGE_CHARS, MAX_IMPACT_PASSAGE_CHARS);
    const body = document.content.slice(0, SOURCE_EVIDENCE_BODY_CHARS).normalize("NFKC").replace(/\s+/gu, " ").trim();
    const passages = splitTextPassages(body);
    for (const [index, passage] of passages.entries()) {
      if (passage.length > limit || !safePassage(passage)) continue;
      let start = index;
      while (start > 0 && scopePrecedes(passages[start - 1])) start -= 1;
      const missingFacets = retainedImpactMissingFacets(impact, passage, passages.slice(start, index));
      if (!missingFacets) continue;
      const count = facets.length - missingFacets.length;
      if (count <= bestCount) continue;
      const witness = passages.slice(start, index + 1);
      const text = witness.join(" ");
      if (text.length > limit || !body.includes(text) || !witness.every(safePassage)) continue;
      bestCount = count;
      best = {
        document, text, passages: witness, exact: true, impactReading: true,
        coverageQuery: coveredImpactQuery(impact, missingFacets),
        factorReading: impact.direction === "causes", conditionIndex: impact.conditionIndex,
        missingFacets,
      };
      if (count === facets.length) return best;
    }
  }
  return best;
}
