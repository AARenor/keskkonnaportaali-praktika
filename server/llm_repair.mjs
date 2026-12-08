import { numberOccurrences, spelledCountsAsDigits } from "./llm_claim_grounding.mjs";
import { splitTextPassages } from "./search_evidence.mjs";

// One more chance for a lead that states the right number in other words.
//
// A number binds to its source only near word for word. The model often has
// the right sentence and the right number but moves a word ("Lageraiel tuleb
// säilitada …" for "… tuleb lageraielangil säilitada …"), and the answer is
// rejected. The repair asks once more, showing the source sentences that hold
// those numbers, and the new answer passes the same full check. Nothing here
// accepts a claim; it only chooses what to show the model.

const MAX_REPAIR_SENTENCES = 3;
const MAX_REPAIR_SENTENCE_CHARS = 700;
const REPAIRABLE_INTRO_FAILURE = /^LLM introduction (?:has no individually attributable citations|rewrites a sensitive numeric or comparative claim|has an unbound factual negation)/u;

function numbersIn(text) {
  return new Set(numberOccurrences(spelledCountsAsDigits(text)).map((occurrence) => occurrence.number));
}

// Source sentences that hold every number of the rejected lead. A lead with no
// number is not a rewording this repair can help with.
export function numberRepairSentences(intro, evidencePack) {
  // "[2]" or "[Viited 1, 2]" in the prose is a citation mark, not a number.
  const asked = [...numbersIn(String(intro || "").replace(/\[[^\]]*\]/gu, " "))];
  if (!asked.length) return [];
  const found = [];
  const seen = new Set();
  for (const entry of evidencePack?.entries || []) {
    for (const passage of splitTextPassages(entry.content)) {
      if (passage.length > MAX_REPAIR_SENTENCE_CHARS || seen.has(passage)) continue;
      const held = numbersIn(passage);
      if (!asked.every((number) => held.has(number))) continue;
      seen.add(passage);
      found.push({ citation: entry.citation, text: passage });
      if (found.length >= MAX_REPAIR_SENTENCES) return found;
    }
  }
  return found;
}

// Only a lead that failed to bind to its source is repaired. A topic mismatch,
// a glossary error or a missing defined term is not a wording problem.
export function repairableRejection(validated) {
  if (!validated || validated.answer || validated.rejectionReason !== "local-rejected") return false;
  return REPAIRABLE_INTRO_FAILURE.test(String(validated.rejectionDetail || ""));
}
