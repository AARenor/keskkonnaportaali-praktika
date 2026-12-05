import { splitIndependentQuestions } from "./compound_questions.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { evidencePackMatchesSources } from "./evidence-pack.mjs";
import { assertAnswerAddressesQuery } from "./llm_answer_validation.mjs";
import { assertClaimGrounding, groundingValidationContext } from "./llm_claim_grounding.mjs";
import { guidanceEvidenceAppliesToClaim, guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";

// The fallback states exactly what the source says. These exclusions keep a
// general explanation out of legal, conditional, current and negative asks.
const UNSAFE_SCOPE = /\b(?:ei|mitte|pole|puudub|puuduvad|voib|voivad|tohib|tohi|kui|enne|parast|ainult|uksnes)\b|\b(?:luba|keelat|oigus|seadus|eeskiri|nout|nouab|kohustus|peab|tuleb|kinnistu|maatukk|eraldise|omanik)\w*/u;
const CASE_ENDINGS = ["desse", "tesse", "dest", "test", "dega", "tega", "tele", "dele", "ide", "id", "ks", "lt", "st", "le", "ga", "te", "de", "d", "l", "t", "s", "e"];
const EFFECT_VERB = /^(?:mojutab|mojutavad|takistab|takistavad|soodustab|soodustavad|suurendab|suurendavad|vahendab|vahendavad|pohjustab|pohjustavad|parandab|parandavad|halvendab|halvendavad)$/u;
const EFFECT_WORD = /\b(?:mojuta|takista|soodusta|suurenda|vahenda|pohjusta|paranda|halvenda)\w*/u;
const INTENSITY = /^(?:suur|tugev|korge)$/u;
const ADVERB = /^(?:usna|vaga|liiga)$/u;
const OBJECT_MODIFIER = /^(?:[a-z]{3,}likku|ja|ning)$/u;

function words(text) {
  return text.split(" ").filter(Boolean);
}

function forms(word) {
  const result = new Set([word]);
  for (const ending of CASE_ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= 5) result.add(word.slice(0, -ending.length));
  }
  return result;
}

function sameWord(left, right) {
  const rightForms = forms(right);
  return [...forms(left)].some((form) => rightForms.has(form));
}

// One compound in a publisher's wording may correspond to two consecutive
// question words. No other word can be skipped inside the subject phrase.
function findPhrase(haystack, needle) {
  for (let start = 0; start < haystack.length; start += 1) {
    let at = start;
    let requested = 0;
    while (at < haystack.length && requested < needle.length) {
      if (sameWord(haystack[at], needle[requested])) requested += 1;
      else if (requested + 1 < needle.length
        && sameWord(haystack[at], `${needle[requested]}${needle[requested + 1]}`)) requested += 2;
      else break;
      at += 1;
    }
    if (requested === needle.length) return { start, end: at };
  }
  return null;
}

function questionRelation(query) {
  const text = normalize(query);
  const factor = /^(?:(?:millised|milliseid|milline|millist)\s+tegur(?:id|eid)?\s+|mis\s+)mojut(?:ab|avad)\s+(.+)$/u.exec(text);
  if (factor) {
    const target = words(factor[1]);
    return target.length ? { kind: "factors", target } : null;
  }
  const effect = /^(?:kuidas|mil moel)\s+mojut(?:ab|avad)\s+(.+)$/u.exec(text);
  if (!effect) return null;
  const terms = words(effect[1]);
  if (terms.length < 2) return null;
  return { kind: "effect", actor: terms.slice(0, -1), target: [terms.at(-1)] };
}

function factorCandidate(relation, terms) {
  const verb = terms.indexOf("mojutavad");
  if (verb < 1) return false;
  const target = findPhrase(terms.slice(0, verb), relation.target);
  if (!target || target.end !== verb) return false;
  let at = verb + 1;
  if (terms[at] === "erinevad") at += 1;
  return terms[at] === "tegurid" && ["sealhulgas", "naiteks"].includes(terms[at + 1])
    && terms.length > at + 3;
}

function effectCandidate(relation, terms) {
  const actor = findPhrase(terms, relation.actor);
  if (!actor) return false;
  let at = actor.end;
  // A relative clause can refer to the named subject when the only words
  // between them are a copula and a bounded intensity qualifier.
  if (terms[at] === "on" || terms[at] === "oli") at += 1;
  if (ADVERB.test(terms[at] || "")) at += 1;
  if (INTENSITY.test(terms[at] || "")) at += 1;
  if (terms[at] === "mis") at += 1;
  else if (at !== actor.end) return false;
  if (!EFFECT_VERB.test(terms[at] || "")) return false;
  const following = terms.slice(at + 1);
  const target = findPhrase(following, relation.target);
  if (!target || target.start > 4) return false;
  return following.slice(0, target.start).every((term) => OBJECT_MODIFIER.test(term));
}

function relatedSentence(relation, terms, normalized) {
  if (!EFFECT_WORD.test(normalized)) return false;
  if (relation.kind === "factors") return Boolean(findPhrase(terms, relation.target));
  const actor = findPhrase(terms, relation.actor);
  return Boolean(actor && findPhrase(terms.slice(actor.end), relation.target));
}

/** A unique exact source relation, never rejected model wording. */
export function exactSourceRelationFallback(query, draft, evidencePack) {
  const normalizedQuery = normalize(query);
  const relation = questionRelation(query);
  if (!relation || UNSAFE_SCOPE.test(normalizedQuery) || queryNeedsFreshness(query)
    || asksForDuration(query) || asksForPreciseQuantity(query) || splitIndependentQuestions(query)
    || /\d/u.test(normalizedQuery) || !evidencePackMatchesSources(evidencePack, draft?.sources)) return null;

  const related = new Set();
  const candidates = new Map();
  for (const entry of evidencePack.entries) {
    const source = draft.sources.find((item) => item.citation === entry.citation);
    if (!source || source._lawSection || !guidanceEvidenceAppliesToQuery(source, query)) continue;
    let hostname;
    try {
      hostname = new URL(source.url).hostname;
    } catch {
      continue;
    }
    if (/(?:^|\.)riigiteataja\.ee$/iu.test(hostname)) continue;
    for (const sentence of splitTextPassages(entry.content)) {
      const text = sentence.trim();
      const normalized = normalize(text);
      const terms = words(normalized);
      const key = text.normalize("NFKC").replace(/\s+/gu, " ");
      if (relatedSentence(relation, terms, normalized)) related.add(key);
      if (!hasCompleteSentenceEnding(text) || UNSAFE_SCOPE.test(normalized) || /[\d;:]/u.test(text)
        || !guidanceEvidenceAppliesToClaim(source.evidenceScope, text)) continue;
      const matches = relation.kind === "factors" ? factorCandidate(relation, terms) : effectCandidate(relation, terms);
      if (!matches) continue;
      try {
        assertAnswerAddressesQuery(text, query, "source extract");
      } catch {
        continue;
      }
      candidates.set(key, { text, citation: entry.citation });
    }
  }
  if (candidates.size !== 1 || related.size !== 1) return null;
  const { text, citation } = candidates.values().next().value;
  try {
    assertClaimGrounding(text, [citation], draft, "source extract", query, groundingValidationContext(evidencePack));
  } catch {
    return null;
  }
  return {
    ...draft,
    clarification: null,
    answer: {
      ...draft.answer,
      eyebrow: "Allika viidatud väljavõte",
      intro: text,
      introCitations: [citation],
      parts: [],
      note: "Allika enda sõnastus, mitte mudeli koondvastus.",
      aiUnavailable: true,
      aiUnavailableExtract: true,
    },
  };
}
