import { CONTINUED_SCOPED_PASSAGE, evidencePackMatchesSources, externalModelEvidencePack } from "./evidence-pack.mjs";
import { hasCompleteSentenceEnding, splitTextPassages, splitTextSentences } from "./search_evidence.mjs";
import { allowsGeneralModelReading } from "./open_question_alignment.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { normalize } from "./search_query_terms.mjs";
import { sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { hasUnresolvedCausalLead } from "./source_quote_lane.mjs";
import { claimIsNumericOrBinding, guidanceEvidenceAppliesToClaim } from "./source_applicability.mjs";

// A quote-anchored partial answer shows the reader complete source sentences
// that the model judged relevant, in the source's own words. Nothing the model
// writes is displayed. The model only chooses which source sentences to offer;
// every check that decides whether a sentence may be shown is deterministic.
export const QUOTE_LEAD = "Allikas kirjeldab:";
export const QUOTE_PARTIAL_NOTE = "Osaline vastus: allikas ei pruugi vastata küsimusele täielikult.";
export const MAX_ANCHORED_QUOTES = 2;
export const MAX_ANCHORED_QUOTE_CHARS = 600;
const MAX_QUOTE_SENTENCES = 3;
const MAX_PROPOSALS = 4;
const MAX_PROPOSAL_CHARS = 2_000;
const RELATIONS = new Set(["direct", "partial", "none"]);

const compact = (value) => String(value ?? "").replace(/\s+/gu, " ").trim();

/**
 * Tolerant parse of the optional `quotes` field. A missing or malformed field is
 * the normal case and yields no proposals; one bad item never rejects the rest.
 */
export function parseQuoteProposals(payload) {
  const raw = Array.isArray(payload?.quotes) ? payload.quotes.slice(0, MAX_PROPOSALS) : [];
  return raw.flatMap((item) => {
    const citation = typeof item?.citation === "string" && /^\d{1,4}$/u.test(item.citation.trim())
      ? Number(item.citation) : item?.citation;
    if (!Number.isSafeInteger(citation) || citation < 1 || typeof item?.quote !== "string"
      || !item.quote.trim() || item.quote.length > MAX_PROPOSAL_CHARS || !RELATIONS.has(item.relation)) return [];
    return [{ citation, quote: item.quote, relation: item.relation }];
  });
}

// A quote that opens with a continuation, an exception or a qualifier depends
// on a sentence the reader would not see, whatever the source scope.
const QUALIFIER_OPENING = /^(?:aga|kuid|ent|ja|ning|vaid|erandina|erandiks|erand\w*|valja arvatud|siiski|samas|lisaks|samuti|ainult juhul|ainult kui|seetottu|selleparast|seeparast)\b/u;

function dependsOnEarlierSentence(sentence) {
  const text = normalize(sentence);
  return CONTINUED_SCOPED_PASSAGE.test(text) || QUALIFIER_OPENING.test(text)
    || hasUnresolvedCausalLead("miks", { intro: sentence });
}

// The quote must be whole, consecutive sentences of one window of the entry
// content that was sent to the provider (a line break is a window boundary).
// Only whitespace may differ. Returns { located } or { code }.
function locateQuote(quote, content) {
  const wanted = splitTextSentences(String(quote)).map(compact).filter(Boolean);
  if (!wanted.length || wanted.length > MAX_QUOTE_SENTENCES || wanted.join(" ") !== compact(quote)
    || wanted.some((sentence) => !hasCompleteSentenceEnding(sentence))) return { code: "not-verbatim" };
  const windows = String(content).split(/\n+/u);
  for (const [window, windowText] of windows.entries()) {
    const body = splitTextSentences(windowText).map(compact).filter(Boolean);
    for (let start = 0; start + wanted.length <= body.length; start += 1) {
      if (!wanted.every((sentence, offset) => body[start + offset] === sentence)) continue;
      const text = wanted.join(" ");
      const passages = wanted.flatMap(splitTextPassages);
      // Passages are the unit the evidence pack proves. A separator that the
      // passage splitter would drop (a semicolon) cannot be shown verbatim.
      if (passages.join(" ") !== text) return { code: "not-verbatim" };
      if (dependsOnEarlierSentence(wanted[0])) return { code: "continuation" };
      return { located: { window, start, end: start + wanted.length - 1, text, passages } };
    }
  }
  return { code: "not-verbatim" };
}

/**
 * Decide which proposals may be shown, as { selected, code }. `code` is a fixed
 * reason word (never text): "published" when something is selected, otherwise
 * no-quotes, relation-none, outside-pack, not-verbatim, continuation,
 * source-rejected, numeric-binding, too-long or not-adjacent. When several
 * proposals fail, the first non-none proposal's reason is reported.
 *
 * All proposals must come from one cited source (one citation) because one
 * evidence pack proves one document, and a second quote must be the adjacent
 * sentence of the same window.
 *
 * The caller proves the pack against the sources (rights, freshness, binding).
 * Here: relation, verbatim whole sentences in the sent content, source still
 * able to support a public citation, guidance scope, no numeric, binding or
 * permission wording, and the size limits.
 */
export function decideAnchoredQuotes(proposals, pack, sources, { now = Date.now() } = {}) {
  if (!Array.isArray(proposals) || !proposals.length) return { selected: null, code: "no-quotes" };
  if (!Array.isArray(pack?.entries) || !Array.isArray(sources)) return { selected: null, code: "outside-pack" };
  let citation = null;
  let firstRejection = null;
  const chosen = [];
  const reject = (code) => { firstRejection ??= code; };
  for (const proposal of proposals) {
    if (proposal.relation === "none" || !RELATIONS.has(proposal.relation)) continue;
    if (citation !== null && proposal.citation !== citation) continue;
    const entries = pack.entries.filter((entry) => entry.citation === proposal.citation);
    const matching = sources.filter((source) => source.citation === proposal.citation);
    if (entries.length !== 1 || matching.length !== 1 || !entries[0].content) { reject("outside-pack"); continue; }
    const [source] = matching;
    const { located, code } = locateQuote(proposal.quote, entries[0].content);
    if (!located) { reject(code); continue; }
    if (located.text.length > MAX_ANCHORED_QUOTE_CHARS) { reject("too-long"); continue; }
    if (!sourceCanSupportPublicCitation(source, { now }).eligible
      || !guidanceEvidenceAppliesToClaim(source.evidenceScope, located.text)) { reject("source-rejected"); continue; }
    if (claimIsNumericOrBinding(located.text)) { reject("numeric-binding"); continue; }
    // Two quotes are shown as one visible claim, so they must be consecutive
    // sentences of the same window; separate sentences are never joined.
    if (chosen.length && !chosen.some((other) => other.window === located.window
      && (located.start === other.end + 1 || other.start === located.end + 1))) { reject("not-adjacent"); continue; }
    if (chosen.reduce((sum, other) => sum + other.text.length + 1, located.text.length) > MAX_ANCHORED_QUOTE_CHARS) {
      reject("too-long");
      continue;
    }
    if (chosen.length >= MAX_ANCHORED_QUOTES) break;
    citation = proposal.citation;
    chosen.push(located);
  }
  if (!chosen.length) return { selected: null, code: firstRejection ?? "relation-none" };
  chosen.sort((left, right) => left.start - right.start);
  return {
    code: "published",
    selected: {
      citation,
      text: chosen.map(({ text }) => text).join(" "),
      passages: chosen.flatMap(({ passages }) => passages),
    },
  };
}

/** The selected quotes, or null. See decideAnchoredQuotes for the reason word. */
export function selectAnchoredQuotes(proposals, pack, sources, options) {
  return decideAnchoredQuotes(proposals, pack, sources, options).selected;
}

/**
 * Intent floor. Only an ordinary question may be answered from a quote, whatever
 * the source scope: no number, duration, freshness, comparison, binding or site
 * decision, personal "minu/meie/kinnistu" or human action shape, and not the
 * forest notice topic. The question words are deliberately not compared with the
 * source (Estonian synonymy: surnud puit = lagupuit); the model judged that.
 */
export function quoteLaneAllowsQuery(query) {
  const intent = analyzeQueryIntent(query);
  return allowsGeneralModelReading(query)
    && ["general", "definition", "criteria", "conditions"].includes(intent.intent)
    && intent.topic !== "forest_notice";
}

/**
 * The pack the provider saw must still be the admitted pack of these very
 * sources on this clock: every entry keeps its evidence binding and a publisher
 * decision that still releases its copy, and nothing was dropped for the model.
 */
export function quotePackIsCurrent(pack, sources, { now = Date.now() } = {}) {
  return Array.isArray(sources) && sources.length > 0
    && evidencePackMatchesSources(pack, sources, { now })
    && externalModelEvidencePack(pack, sources, { now }) === pack;
}
