import { splitIndependentQuestions } from "./compound_questions.mjs";
import { queryNeedsFreshness } from "./corpus_query.mjs";
import { evidencePackMatchesSources } from "./evidence-pack.mjs";
import { assertAnswerAddressesQuery } from "./llm_answer_validation.mjs";
import {
  assertClaimGrounding,
  claimTokens,
  groundingValidationContext,
  numberOccurrences,
  spelledCountsAsDigits,
} from "./llm_claim_grounding.mjs";
import { asksForDuration, asksForPreciseQuantity, hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";

const EXPIRY_QUESTION = /\b(?:millal|mis ajaks)\b/u;
const EXPIRY_WORD = /\b(?:aegub|aeguvad|aeguma|aegumine)\w*/u;
const CONDITION = /\b(?:alates|parast|enne|juhul kui|tingimusel et)\b/u;
const DURATION = /\b\d+(?:[.,]\d+)?\s+(?:aasta|kuu|paev|nadal|tund|minut|sekund)\w*/u;
const UNCERTAIN_OR_PERMISSION = /\b(?:ei|pole|puudub|puuduvad|voib|voivad|tohib|tohi|luba|lubatud|keelatud|oigus|kohustus|peab|tuleb|umbes|umbkaudu|ligikaudu|hinnanguliselt|eeldatavalt|vahemalt|rohkem|vahem|ule|alla|kuni)\w*/u;
const MULTI_OBSERVATION = /\b(?:vordl|vordle|erinev|keskmis|summa|trend|muutu|muutus|ajalugu|periood|vahemik)\w*/u;
const RELATIVE_TIME = /\b(?:tana|tanase|praegu|praegus|nuud|hetkel|mullu|homme|eile|tunamullu)\w*/u;
const QUESTION_FRAME = /^(?:millal|millise|milline|millist|mitu|mitme|kaua|pika|palju|suur|aegub|aeguv|kehtib|kehtiv|kestab|kestav|kesta|parast|para|enne|alates|alate|juhul|tingimus)/u;
const MEASUREMENT_INTENTS = [
  ["area", /\b(?:pindal|hektar|ha)\w*/u],
  ["volume", /\b(?:maht|tihumeet|kuupmeet|tagavara|m3)\w*/u],
  ["mass", /\b(?:mass|kaal|kilogramm|tonn|kg)\w*/u],
  ["percent", /\b(?:osakaal|protsent)\w*/u],
  ["year", /\b(?:aasta|vanus|aeg)\w*/u],
];

function questionAnchors(query) {
  return [...new Set(claimTokens(normalize(query)).filter((token) => (
    token.length >= 4 && !QUESTION_FRAME.test(token)
  )))];
}

function sameWord(left, right) {
  if (left === right) return true;
  if (left.length < 6 || right.length < 6 || Math.abs(left.length - right.length) > 3) return false;
  const prefix = Math.max(5, Math.min(left.length, right.length) - 2);
  return left.slice(0, prefix) === right.slice(0, prefix);
}

function namesQuestionAnchors(anchors, sentence) {
  const words = claimTokens(normalize(sentence));
  return anchors.length > 0 && anchors.every((anchor) => {
    if (words.some((word) => sameWord(anchor, word))) return true;
    // The independently stated object may omit the generic forest prefix,
    // provided the same sentence still names its forest context.
    if (!anchor.startsWith("metsa") || anchor.length < 13 || !words.some((word) => word.startsWith("mets"))) return false;
    return words.some((word) => sameWord(anchor.slice(5), word));
  });
}

function hasStartingEvent(text) {
  const normalized = normalize(text);
  const marker = CONDITION.exec(normalized);
  if (!marker) return false;
  // A relative word such as "today" is not a named event that stays true
  // when this permitted source sentence is read later.
  return /\b[a-z]{3,}(?:mine|mise|misel|misest|mist|miseni|takse|tud)\b/u
    .test(normalized.slice(marker.index + marker[0].length));
}

function years(value) {
  return [...new Set(String(value || "").match(/\b(?:19|20)\d{2}\b/gu) || [])].sort();
}

function matchesRequestedUnits(query, amount) {
  return MEASUREMENT_INTENTS.every(([unit, words]) => !amount.units.has(unit) || words.test(query));
}

/** A bounded exact extract, never a repair of rejected model wording. */
export function exactSourceDurationFallback(query, draft, evidencePack) {
  const normalizedQuery = normalize(query);
  const expiry = EXPIRY_QUESTION.test(normalizedQuery) && EXPIRY_WORD.test(normalizedQuery);
  const duration = asksForDuration(query) || expiry;
  const precise = asksForPreciseQuantity(normalizedQuery.replace(/\b(?:19|20)\d{2}\b/gu, " "));
  if ((!duration && !precise) || queryNeedsFreshness(query) || MULTI_OBSERVATION.test(normalizedQuery)
    || UNCERTAIN_OR_PERMISSION.test(normalizedQuery) || splitIndependentQuestions(query)
    || !evidencePackMatchesSources(evidencePack, draft?.sources)) return null;

  const anchors = questionAnchors(query);
  if (!anchors.length) return null;
  const askedYears = years(query);
  const candidates = new Map();
  for (const entry of evidencePack.entries) {
    const source = draft.sources.find((item) => item.citation === entry.citation);
    if (!source || /(?:^|\.)riigiteataja\.ee$/iu.test(new URL(source.url).hostname)) continue;
    for (const sentence of splitTextPassages(entry.content)) {
      const text = sentence.trim();
      const normalized = normalize(spelledCountsAsDigits(text));
      if (!hasCompleteSentenceEnding(text) || !namesQuestionAnchors(anchors, text)
        || UNCERTAIN_OR_PERMISSION.test(normalized) || RELATIVE_TIME.test(normalized) || !hasStartingEvent(text)) continue;
      if (duration && !DURATION.test(normalized)) continue;
      const statedYears = years(text);
      if (statedYears.some((year) => !askedYears.includes(year))
        || askedYears.some((year) => !statedYears.includes(year))) return null;
      const amounts = numberOccurrences(spelledCountsAsDigits(text))
        .filter((occurrence) => !statedYears.includes(occurrence.number));
      if (!amounts.length) continue;
      if (amounts.length !== 1) return null;
      if (!duration && !matchesRequestedUnits(normalizedQuery, amounts[0])) continue;
      try {
        assertAnswerAddressesQuery(text, query, "source extract");
      } catch {
        continue;
      }
      candidates.set(text.normalize("NFKC").replace(/\s+/gu, " "), { text, citation: entry.citation });
    }
  }
  if (candidates.size !== 1) return null;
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
