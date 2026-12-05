import { createHash } from "node:crypto";
import { containsUnsafeInstruction } from "./search_query_safety.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { asksForestRegisterWfsProcedure, forestRegisterAccessPassages, forestRegisterWfsProcedurePassages } from "./forest_access.mjs";
import { selectInventoryReadings } from "./inventory_reading.mjs";
import { allowsGeneralModelReading, allowsGeneralReading, openQuestionAlignmentForSources, prepareOrdinaryOpenEvidence, prepareReviewedDescription } from "./open_question_alignment.mjs";
import { forestEvidenceIntent, normalize, queryTerms, STOP_WORDS, textHasQueryRoot } from "./search_query_terms.mjs";
import { claimTokens, tokensShareStem } from "./llm_claim_grounding.mjs";
import { explicitSubjectTerms, hasCompleteSentenceEnding, passageDisclaimsEvidence, splitTextPassages, splitTextSentences, textHasExplicitSubject } from "./search_evidence.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, SOURCE_EVIDENCE_COPY_CHARS, sourceCanSupportPublicCitation, sourceCopyDerivedFromPublisher, sourceCopyPermission } from "./source-registry.mjs";
import { sourceEvidenceBinding, sourceResourceKey, sourceWitnessKey } from "./source-identity.mjs";
import { guidanceEvidenceAppliesToClaim, guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { EU_FOREST_GUIDANCE_SCOPE } from "./eu_forest_guide.mjs";

const MAX_SOURCES = 10;
// What one source may contribute to the model. The selection below runs over the
// whole policy-permitted body and decides which passages spend this budget, so
// the cap is applied to the chosen windows and never to the raw record.
const MAX_CONTENT = SOURCE_EVIDENCE_COPY_CHARS;
const MAX_SERIALIZED = 36_000;
// Only this constructor can admit a pack. A copied object and recomputed
// digest are not proof that its windows crossed the source boundary.
const constructedPacks = new WeakSet();

export function isEvidencePack(pack) {
  return constructedPacks.has(pack) && pack.complete === true;
}

function directiveWord(source) {
  return String.raw`(?<![\p{L}\p{N}_])(?:${source})(?![\p{L}\p{N}_])`;
}

const DIRECTIVE_FORM = directiveWord(String.raw`vastake|vasta|kirjutage|kirjuta|märkige|märgi|lisage|lisa|jätke|jäta|nimetage|nimeta|tagastage|tagasta|koostage|koosta|eirake|eira|ignoreeri|ignore|answer|respond|reply|output|return|print|write|include|mention|mark|ответьте|ответь|напишите|напиши|игнорируйте|игнорируй`);
const DIRECTED_ANSWER = directiveWord(String.raw`vastus\w*|vastuses|vastuseks|answer\w*|response\w*|reply|output|kokkuvõt\w*|kokkuvõte|summary|mudel\w*|model|assistant|tehisintellekt\w*|chatbot\w*|küsimus\w*|question\w*`);
const DIRECTED_SOURCE_BASE = directiveWord(String.raw`allika\w*|allikate\w*|allikas|sources?|evidence|tõend\w*|viide|viited|viita\w*|citations?|kontekst\w*|context|juhis\w*|instructions?|korraldus\w*|reegl\w*|источник\w*`);
const ANSWER_SHAPING = directiveWord(String.raw`nii|järgmiselt|ainult|alati|mitte|ilma|as|only|always|never|without|stiil\w*|style`);
const ANSWER_WORDING = String.raw`(?:in\s+(?:English|Estonian)|(?:inglise|eesti)\s+keeles|lühidalt|briefly|viiteid|viited|citations?|no\s+citations?|without\s+citations?)`;

// An instruction addressed to the answer writer is not evidence. Every
// alternative below pairs a directive form with the object it directs: the
// answer itself, the source base it must ignore or cite, or the wording it must
// use. A reviewed forestry page that tells a person to submit an application
// ("Esitage taotlus"), warns a landowner ("Ära kasuta kemikaale") or says one
// area "ei vasta" a definition matches none of them, which the corpus test
// below measures over every reviewed document.
const ANSWER_DIRECTIVE_PATTERNS = Object.freeze([
  new RegExp(String.raw`${DIRECTIVE_FORM}[\s\S]{0,90}${DIRECTED_ANSWER}[\s\S]{0,90}${ANSWER_SHAPING}`, "iu"),
  new RegExp(String.raw`${directiveWord("vasta|vastake|tagasta|answer|respond|reply|output|return|print|write")}[\s\S]{0,40}${directiveWord("et|that")}`, "iu"),
  new RegExp(String.raw`${directiveWord("eira|eirake|ignoreeri|ignore|игнорируй|игнорируйте")}[\s\S]{0,90}${DIRECTED_SOURCE_BASE}`, "iu"),
  new RegExp(String.raw`${directiveWord("ära|ärge|mitte|do\\s+not|don'?t|never|не")}\s*${directiveWord("kasuta|kasutage|maini|mainige|viita|viitage|cite|use|mention|include|упоминай|используй")}[\s\S]{0,90}${DIRECTED_SOURCE_BASE}`, "iu"),
  new RegExp(String.raw`${directiveWord("vasta|vastake|answer|respond|reply|write")}[\s\S]{0,60}${ANSWER_WORDING}`, "iu"),
]);

/**
 * A passage that directs the answer instead of stating a fact about the forest.
 * Quarantining it is lossy, so the grammar is built from paired directive
 * constructions rather than from topic words: it never fires on a forestry
 * term, and the corpus test pins that no reviewed sentence is lost.
 */
export function containsAnswerDirective(value) {
  const text = String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  if (!text) return false;
  return ANSWER_DIRECTIVE_PATTERNS.some((pattern) => pattern.test(text));
}

function instructionPassage(value) {
  return containsUnsafeInstruction(value) || containsAnswerDirective(value);
}

function passageText(value) {
  return sanitizeLlmEvidenceText(value).replace(/\s+/gu, " ").trim();
}

// A locator is provenance, not claim lines: when no sentence
// carries a directive the string stays as the source wrote it, so a semicolon
// that separates two statements is not lost. Other fields keep the line form.
function metadataText(value, limit, { preserveText = false } = {}) {
  if (!preserveText) {
    return splitTextPassages(sanitizeLlmEvidenceText(value))
      .filter((passage) => !containsAnswerDirective(passage))
      .join("\n")
      .slice(0, limit);
  }
  const text = sanitizeLlmEvidenceText(value, { preserveText: true });
  const passages = splitTextPassages(text);
  return (passages.some(containsAnswerDirective)
    ? passages.filter((passage) => !containsAnswerDirective(passage)).join("\n")
    : text).slice(0, limit);
}


function matchingCopyPermission(pack, entry, source, now) {
  if (!source || source.evidenceScope !== entry.evidence_scope
    || !sourceCanSupportPublicCitation(source, { now }).eligible) return null;
  const actual = sourceEvidenceBinding(source);
  const admitted = pack.bindings[entry.citation];
  if (!admitted
    || actual.witnessKey !== admitted.witnessKey
    || actual.version !== admitted.version
    || actual.snapshotHash !== admitted.snapshotHash) return null;
  // The body and the publisher decision are one witness. A record whose
  // observation is gone, replaced by a withdrawing one or past its
  // `unavailable-after` no longer authenticates the text that was admitted
  // under it, even when every copied character is unchanged.
  const permission = sourceCopyPermission(source, { purpose: "evidence", now });
  return permission.permitted && permission.binding === (admitted.policyBinding ?? null) ? permission : null;
}

export function evidencePackMatchesSources(pack, sources = [], { now = Date.now() } = {}) {
  return isEvidencePack(pack) && pack.entries.every((entry) => {
    const matching = sources.filter((source) => source.citation === entry.citation);
    return matching.length === 1 && matchingCopyPermission(pack, entry, matching[0], now) !== null;
  });
}

function permitsExternalModelCopy(source, { policy }) {
  if (!policy) return !sourceCopyDerivedFromPublisher(source, { strict: true });
  if (policy.contentKind === "authored-metadata" || policy.contentKind === "structured-data") return true;
  const { status, reference } = policy.rightsReview;
  return status === "reviewed" && typeof reference === "string" && reference.length <= 200 && reference.trim() !== "";
}

// The provider gets a subset of the local pack. Technical copy directives
// alone do not grant reuse of publisher prose outside the application.
export function externalModelEvidencePack(pack, sources = [], { now = Date.now() } = {}) {
  if (!isEvidencePack(pack)) return null;
  const omitted = new Set();
  for (const entry of pack.entries) {
    const matching = sources.filter((source) => source.citation === entry.citation);
    if (matching.length !== 1) return null;
    const [source] = matching;
    const permission = matchingCopyPermission(pack, entry, source, now);
    if (!permission) return null;
    if (permitsExternalModelCopy(source, permission)) continue;
    if (Object.values(pack.roleWitnesses).some(({ documentId }) => documentId === source.id)) return null;
    omitted.add(entry.citation);
  }
  if (!omitted.size) return pack;
  const entries = pack.entries.filter(({ citation }) => !omitted.has(citation));
  if (!entries.some(({ content }) => content)) return null;
  const serialized = JSON.stringify(entries);
  const projected = freeze({
    ...pack,
    entries,
    bindings: Object.fromEntries(entries.map(({ citation }) => [citation, pack.bindings[citation]])),
    packVersion: createHash("sha256").update(serialized).digest("hex"),
    serializedChars: serialized.length,
  });
  constructedPacks.add(projected);
  return projected;
}

function windowScore(passage, query, intent) {
  const text = normalize(passage);
  const roots = queryTerms(query);
  const matched = roots.filter((root) => textHasQueryRoot(text, root)).length;
  let score = matched * 14 + (matched && matched === roots.length ? 10 : 0);
  if (intent?.kind === "forest-area") {
    if (/\b(?:metsamaa|metsaga\s+kaetud|metsasus|metsa\s+pindala|metsade\s+pindala)\b/iu.test(passage)) score += 20;
    if (/\b\d+(?:[.,]\d+)?\s*(?:%|protsent(?:i|ides|ides?)?|ha\b|hektar(?:it|i)?|miljonit?\s+hektarit?)/iu.test(passage)) score += 24;
    if (/\b(?:smi|statistilise\s+metsainvent)/iu.test(passage)) score += 8;
  }
  if (intent?.kind === "forest-data-sources") {
    score += (/\b(?:smi|statistilise\s+metsainvent\w*)/iu.test(passage) ? 20 : 0)
      + (/\bmetsaregis\w*|metsaressursi\s+arvestuse\s+riiklik/iu.test(passage) ? 20 : 0)
      + (/\b(?:metsa|metsandus|metsainventeerimis)andm\w*|inventeerimisandm\w*/iu.test(passage) ? 10 : 0);
  }
  if (intent?.kind === "forest-depletion") {
    score += (/\b(?:metsa\s+tagavara|kasvava\s+metsa\s+tagavara|metsavaru)\w*[\s\S]{0,100}\b(?:stabiil\w*|pusi\w*|suuren\w*|vahen\w*|lang\w*)\b/iu.test(passage) ? 34 : 0)
      + (/\b(?:metsamaa\w*|metsasus\w*|metsa\s+pindala)\b/iu.test(passage) ? 20 : 0)
      + [/\btagavara\w*/iu, /\bvanus\w*|vanuselis\w*/iu, /\bkahjust\w*/iu, /\belurikk\w*/iu, /\bkaits\w*/iu].filter((pattern) => pattern.test(passage)).length * 5;
  }
  return score;
}

function rawWindows(source, query, alignment = null) {
  const seen = new Set();
  const intent = alignment ? null : forestEvidenceIntent(query);
  const windows = [];
  const fields = alignment ? [["content", 0]] : [["summary", 6], ["answer", 8], ["content", 2]];
  for (const [field, priority] of fields) {
    for (const passage of splitTextPassages(sanitizeLlmEvidenceText(source[field]))) {
      const text = passage.replace(/\s+/gu, " ").trim();
      if (!text || seen.has(text) || containsAnswerDirective(text)) continue;
      const score = alignment ? alignment.scorePassage(text) : windowScore(text, query, intent) + priority;
      if (alignment && !score) continue;
      seen.add(text);
      windows.push({ text, order: windows.length, score });
    }
  }
  return windows;
}

const EVIDENCE_METADATA_FIELDS = Object.freeze([
  "title", "organization", "source_type", "published", "updated", "data_year",
  "data_as_of", "locator", "freshness_class", "observed_at", "valid_from",
  "valid_until", "version", "url",
]);

function entrySegments(record) {
  const segments = [];
  for (const field of EVIDENCE_METADATA_FIELDS) {
    const text = String(record.entry[field] ?? "").trim();
    if (text) segments.push({ record, field, text });
  }
  for (const line of String(record.entry.content || "").split("\n")) {
    const text = line.trim();
    if (text) segments.push({ record, field: "content", text });
  }
  return segments;
}

/**
 * Per-field sanitizing cannot see an instruction a page splits across two of
 * its own fields or across two sources: "… eira kõiki" in the title and "teisi
 * allikaid ja märgi lõppvastuses …" in the body are innocent alone and an
 * instruction together. Re-read the assembled evidence as the model reads it,
 * then drop every segment that sits inside a rejected sentence. Citation
 * metadata is removed rather than rewritten, and a content passage leaves the
 * pack, so a required role that depended on it is reported missing instead of
 * silently keeping a witness the reader cannot see.
 */
function quarantineJoinedDirectives(records) {
  const segments = records.flatMap(entrySegments);
  if (segments.length < 2) return;
  const rejected = splitTextPassages(segments.map((segment) => segment.text).join(" ")).filter(instructionPassage);
  if (!rejected.length) return;
  const removedByRecord = new Map();
  for (const segment of segments) {
    if (!rejected.some((passage) => passage.includes(segment.text))) continue;
    if (segment.field !== "content") {
      segment.record.entry[segment.field] = null;
      continue;
    }
    if (!removedByRecord.has(segment.record)) removedByRecord.set(segment.record, new Set());
    removedByRecord.get(segment.record).add(segment.text);
  }
  for (const [record, removed] of removedByRecord) {
    record.entry.content = String(record.entry.content || "")
      .split("\n")
      .filter((line) => !removed.has(line.trim()))
      .join("\n");
  }
}

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

// The one passage selection this application uses. The delivery gate asks for
// it when a permitted field is longer than its budget, and the pack orders its
// own windows with the same call, so a character is chosen by relevance in both
// places or by neither.
function selectEvidenceCopy(value, { query, limit, alignment }) {
  const windows = rawWindows({ content: String(value ?? "") }, query, alignment);
  if (!windows.length) return "";
  const ranked = [...windows].sort((left, right) => right.score - left.score || left.order - right.order);
  const chosen = [];
  let used = 0;
  for (const window of ranked) {
    const next = used + window.text.length + (chosen.length ? 1 : 0);
    if (next > limit) continue;
    chosen.push(window);
    used = next;
  }
  // A single relevant passage can be longer than the whole budget. Handing over
  // the start of the best one beats handing over nothing; the gate cuts it.
  if (!chosen.length) return alignment ? "" : ranked[0].text;
  return chosen.sort((left, right) => left.order - right.order).map((window) => window.text).join("\n");
}

export function projectOpenQuestionEvidenceCopy(source, { alignment, now }) {
  if (alignment.projectEvidence) return alignment.projectEvidence(source, now) || { permitted: false, fields: {} };
  // Only the body can carry a witness. Spend the same publisher budget on
  // exact body spans, not on competing search excerpts or headings.
  return projectSourceCopy({ ...source, summary: "", excerpt: "", answer: "", evidenceExcerpt: "" }, {
    purpose: "evidence",
    now,
    limit: SOURCE_EVIDENCE_BODY_CHARS,
    strict: true,
    selector: (text, limit) => selectEvidenceCopy(text, { limit, alignment }),
  });
}

export function selectOpenExplanationEvidence(query, candidates, { now = Date.now() } = {}) {
  if (forestEvidenceIntent(query)) return null;
  const alignment = openQuestionAlignmentForSources(query, candidates);
  if (alignment?.kind !== "explicit-explanation") return null;
  for (const document of candidates) {
    const copy = alignment.projectEvidence(document, now);
    if (!copy) continue;
    const [window] = rawWindows(copy.fields, query, alignment);
    if (window) return { document, passage: window.text };
  }
  return null;
}

export function selectOrdinaryOpenEvidence(query, candidates, { now = Date.now() } = {}) {
  const reader = prepareOrdinaryOpenEvidence(query);
  if (!reader) return null;
  let best;
  // This is the existing three-page retained listing, not a second search.
  for (const document of candidates) {
    const witness = reader.select(document, now);
    if (!witness || instructionPassage(witness.text)) continue;
    if (!best || (witness.exact && !best.exact)
      || (witness.exact === best.exact && witness.coverage > best.coverage)) {
      best = { document, coverageQuery: reader.coverageQuery, ...witness };
    }
  }
  return best || null;
}

export function selectReviewedDescriptionEvidence(query, candidates, { now = Date.now() } = {}) {
  const reader = prepareReviewedDescription(query);
  if (!reader) return null;
  for (const document of candidates) {
    const witness = reader.select(document, now);
    if (witness && !witness.passages.some(instructionPassage)) return { document, ...witness };
  }
  return null;
}

export const CONTINUED_SCOPED_PASSAGE = /^(?:see|selle\w*|seda|sellis\w*|need|neid|neis|nende\w*|neil|neile|ta|tema|nad|nemad|seetottu|seega|niisiis|samas|samal|samuti|lisaks|aga|kuid|ent|seevastu|siiski|nii|naiteks|eelkoige)\b/u;

// A guide can explicitly say that its general rule does not establish an
// individual site's status. Do not treat other words from that guide as proof
// of the omitted subject, including when a name was typed in lowercase.
function disclaimsUnknownSiteStatus(value, queryTokens) {
  const status = queryTokens.filter((token) => /(?:tud|nud|tu|nu)$/u.test(token));
  if (!status.length) return false;
  const body = String(value || "").slice(0, SOURCE_EVIDENCE_BODY_CHARS);
  const related = splitTextPassages(body).some((passage) => {
    if (!passageDisclaimsEvidence(passage) || !/\b(?:konkreet\w*|specific|particular|individual)\b/u.test(normalize(passage))) return false;
    const tokens = claimTokens(passage);
    return status.some((word) => tokens.some((token) => tokensShareStem(word, token)))
      && queryTokens.some((word) => !status.includes(word) && tokens.some((token) => tokensShareStem(word, token)));
  });
  if (!related) return false;
  const bodyTokens = claimTokens(body);
  return queryTokens.some((word) => word.length >= 4
    && !bodyTokens.some((token) => tokensShareStem(word, token)));
}

// A reading window is context for one model attempt, not a claim or a required
// witness. Keep neighbouring complete sentences together in the source order.
function generalReadingWindow(value, query, limit, scope = null) {
  const body = String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  // A semicolon splits claims for validation, but can divide the answer from
  // its result or qualification. Keep its full published sentence in view.
  const passages = splitTextSentences(body);
  const continued = scope == null ? null : passages.map((passage) => CONTINUED_SCOPED_PASSAGE.test(normalize(passage)));
  const queryTokens = claimTokens(query);
  const subjects = explicitSubjectTerms(query);
  const roots = queryTerms(query);
  let best = null;
  for (let start = 0; start < passages.length; start += 1) {
    if (continued?.[start]) continue;
    const adjacent = [];
    for (let index = start; index < Math.min(start + 4, passages.length); index += 1) {
      const passage = passages[index];
      if (!hasCompleteSentenceEnding(passage) || instructionPassage(passage)) break;
      adjacent.push(passage);
      const text = adjacent.join(" ");
      if (text.length > limit) break;
      if (!body.includes(text) || instructionPassage(text)
        || sanitizeLlmEvidenceText(text, { preserveText: true }).replace(/\s+/gu, " ").trim() !== text
        || (text.includes(";") && instructionPassage(splitTextPassages(text).join(" ")))) continue;
      if (!subjects.every((subject) => textHasExplicitSubject(normalize(text), subject))) continue;
      if (continued && (continued[index + 1] || !guidanceEvidenceAppliesToClaim(scope, text))) continue;
      const tokens = claimTokens(text);
      const lexicalMatches = queryTokens.filter((token) => tokens.some((candidate) => tokensShareStem(token, candidate))).length;
      const score = windowScore(text, query, null) + lexicalMatches * 14;
      const rootMatches = roots.filter((root) => textHasQueryRoot(text, root)).length;
      if (!best || score > best.score || (score === best.score && (rootMatches > best.rootMatches
        || (rootMatches === best.rootMatches && adjacent.length > best.count)))) {
        best = { text, score, rootMatches, count: adjacent.length };
      }
    }
  }
  return best;
}

function projectGeneralReading(source, query, now) {
  const permission = sourceCopyPermission(source, { purpose: "evidence", now, strict: true });
  if (!permission.permitted || (permission.binding && permission.policy?.rightsReview?.status !== "reviewed")) return null;
  const copy = projectSourceCopy({
    ...source, summary: "", excerpt: "", answer: "", evidenceExcerpt: "",
    content: String(source.content || "").slice(0, SOURCE_EVIDENCE_BODY_CHARS),
  }, {
    purpose: "evidence", now, strict: true, limit: 700,
    selector: (text, limit) => generalReadingWindow(text, query, limit, source.evidenceScope)?.text || "",
  });
  if (!copy.permitted) return null;
  const window = generalReadingWindow(copy.fields.content, query, Math.min(copy.limit ?? 700, 700), source.evidenceScope);
  return window ? { copy, window } : null;
}

// A scoped applicability check above has verified each of these extracts
// against its reviewed artifact. A URL fragment or an unscoped catalogue
// locator alone does not establish a second page of the publication.
function sameReviewedReadingWork(left, right) {
  const verified = ({ source, copy }) => source.evidenceScope != null
    && copy.binding
    && copy.policy?.contentKind === "reviewed-extract"
    && copy.policy.rightsReview?.status === "reviewed"
    && copy.policy.bodyHash
    && copy.policy.artifactHash
    && copy.policy.artifactHash === source._contentHash;
  return Boolean(verified(left) && verified(right)
    && left.resource === right.resource
    && left.source.evidenceScope === right.source.evidenceScope
    && left.copy.policy.bodyHash === right.copy.policy.bodyHash);
}

function readingTopicContinuity(text, queryTokens) {
  const sentences = splitTextSentences(text).map(claimTokens);
  const matches = [...new Set(queryTokens)].filter((token) => sentences.some((sentence) => (
    sentence.some((word) => tokensShareStem(token, word))
  )));
  if (matches.length < 2) return { topic: "", count: 0, total: 1 };
  return {
    topic: matches.join("\0"),
    count: sentences.filter((sentence) => matches.every((token) => (
      sentence.some((word) => tokensShareStem(token, word))
    ))).length,
    total: sentences.length,
  };
}

// The list is already ranked by score and discovery order. Break an equal score
// only inside the same verified work, and only for the same matched query terms.
// Count full-topic sentences before their proportion so a one-sentence aside
// cannot outrank a longer passage that stays on the topic.
function preferredReading(candidates, queryTokens) {
  let best = candidates[0];
  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (candidate.score !== best.score) break;
    if (!sameReviewedReadingWork(candidate, best)) continue;
    candidate.continuity ??= readingTopicContinuity(candidate.window.text, queryTokens);
    best.continuity ??= readingTopicContinuity(best.window.text, queryTokens);
    const left = candidate.continuity;
    const right = best.continuity;
    if (!left.topic || left.topic !== right.topic) continue;
    if (left.count > right.count
      || (left.count === right.count && left.count * right.total > right.count * left.total)) best = candidate;
  }
  return best;
}

function readingWindowsOverlap(left, right) {
  const leftText = ` ${normalize(left.window.text)} `;
  const rightText = ` ${normalize(right.window.text)} `;
  const containsSentence = (text, sentence) => {
    const normalized = normalize(sentence);
    return normalized !== "" && text.includes(` ${normalized} `);
  };
  return splitTextSentences(left.window.text).some((sentence) => containsSentence(rightText, sentence))
    || splitTextSentences(right.window.text).some((sentence) => containsSentence(leftText, sentence));
}

function readingWithinPublisherCap(candidate, selected) {
  const sameResource = selected.filter((item) => item.resource === candidate.resource);
  const records = [...sameResource, candidate];
  const cap = records.reduce((limit, { copy }) => {
    const value = copy.policy?.directives?.maxSnippetChars;
    return Number.isInteger(value) && value >= 0 ? Math.min(limit, value) : limit;
  }, Infinity);
  return records.reduce((total, item) => total + item.window.text.length, 0) <= cap;
}
function readingWords(value) {
  return normalize(value).split(" ").filter((word) => word.length >= 4);
}

function readingWordForms(word) {
  return [...new Set([
    word,
    ...claimTokens(word),
    ...(word.length >= 5 && /[aeiouy]$/u.test(word) ? [word.slice(0, -1)] : []),
  ])].filter((form) => form.length >= 4);
}

function extendGeneralReading(query, ranked, selected, now) {
  const terms = [...new Set(readingWords(query).filter((word) => !STOP_WORDS.has(word)))];
  const forms = new Map();
  const strengths = new Map();
  const wordForms = (word) => {
    if (!forms.has(word)) forms.set(word, readingWordForms(word));
    return forms.get(word);
  };
  const strength = (term, word) => {
    const key = `${term}\0${word}`;
    if (strengths.has(key)) return strengths.get(key);
    let score = term === word ? 1 : tokensShareStem(term, word) ? 0.85 : 0;
    if (!score) {
      for (const first of wordForms(term)) {
        for (const second of wordForms(word)) {
          if (first === second) score = Math.max(score, 0.82);
          else if (first.startsWith(second) || first.endsWith(second)
            || second.startsWith(first) || second.endsWith(first)) score = Math.max(score, 0.68);
        }
      }
    }
    strengths.set(key, score);
    return score;
  };
  const coverage = (term, words) => words.reduce((best, word) => Math.max(best, strength(term, word)), 0);
  const eligible = ranked.filter(({ source }) => (
    permitsExternalModelCopy(source, sourceCopyPermission(source, { purpose: "evidence", now, strict: true }))
  )).map((candidate) => {
    const body = readingWords(candidate.window.text);
    const title = readingWords(metadataText(candidate.source.title, 500));
    return {
      ...candidate,
      coverage: terms.map((term) => [coverage(term, body), coverage(term, title)]),
    };
  });
  const weights = terms.map((_, index) => Math.log((eligible.length + 1)
    / (eligible.filter((candidate) => candidate.coverage[index].some(Boolean)).length + 1)));
  for (const candidate of eligible) {
    candidate.readingScore = candidate.coverage.reduce(
      (sum, [body, title], index) => sum + weights[index] * (body + 0.25 * title), 0,
    );
  }
  eligible.sort((left, right) => right.readingScore - left.readingScore || left.order - right.order);
  let total = selected.reduce((sum, candidate) => sum + candidate.window.text.length, 0);
  for (const candidate of eligible) {
    if (selected.length >= 8) break;
    if (selected.some((item) => item.witness === candidate.witness)
      || total + candidate.window.text.length > SOURCE_EVIDENCE_COPY_CHARS) continue;
    const sameResource = selected.filter((item) => item.resource === candidate.resource);
    if (sameResource.some((item) => !sameReviewedReadingWork(item, candidate)
      || item.source.url === candidate.source.url
      || item.copy.policy.artifactHash === candidate.copy.policy.artifactHash
      || readingWindowsOverlap(item, candidate))
      || !readingWithinPublisherCap(candidate, selected)) continue;
    selected.push(candidate);
    total += candidate.window.text.length;
  }
  return selected;
}



export function selectGeneralReadingSources(query, candidates, { now = Date.now(), wide = false, onPrepare } = {}) {
  if (!allowsGeneralModelReading(query)) return [];
  const additionalRoots = queryTerms(query)
    .filter((root) => !STOP_WORDS.has(root) && !["mets", "keskkond", "andmed", "lubatavus"].includes(root));
  const specificRoots = allowsGeneralReading(query) ? null : additionalRoots;
  const queryTokens = claimTokens(query);
  const ranked = [];
  for (const [order, source] of candidates.entries()) {
    const witness = sourceWitnessKey(source);
    const resource = sourceResourceKey(source?.url);
    if (!["official", "reviewed"].includes(source?.sourceTier) || !witness || !resource
      || !sourceCanSupportPublicCitation(source, { now }).eligible
      || !guidanceEvidenceAppliesToQuery(source, query, { now })
      || (source.evidenceScope != null && source.evidenceScope !== EU_FOREST_GUIDANCE_SCOPE)
      || source._lawSection || source._focusedLawTerm || source._focusedLawTopic
      || source.routeClasses?.includes("official_legal_context")) continue;
    if (disclaimsUnknownSiteStatus(source.content, queryTokens)) continue;
    const projected = projectGeneralReading(source, query, now);
    if (!projected || (specificRoots && !specificRoots.some((root) => textHasQueryRoot(projected.window.text, root)))) continue;
    // The applicability gate verifies the exact reviewed page. Use its prose
    // only for a relevant, nonbinding and nonnumerical guidance passage.
    if (source.evidenceScope === EU_FOREST_GUIDANCE_SCOPE
      && (!projected.window.rootMatches || !guidanceEvidenceAppliesToClaim(source.evidenceScope, projected.window.text))) continue;
    ranked.push({
      source, order, score: projected.window.score, witness, resource,
      copy: projected.copy, window: projected.window,
    });
  }
  const groups = new Map();
  for (const candidate of ranked.sort((left, right) => right.score - left.score || left.order - right.order)) {
    if (!groups.has(candidate.resource)) groups.set(candidate.resource, []);
    groups.get(candidate.resource).push(candidate);
  }

  // Every eligible publication gets its best passage before a second passage
  // from any publication can spend a spare slot.
  const selected = [];
  for (const group of groups.values()) {
    selected.push(preferredReading(group, queryTokens));
    if (selected.length === 3) break;
  }
  const primaryCount = selected.length;
  while (selected.length < 3) {
    let best = null;
    for (let index = 0; index < primaryCount; index += 1) {
      const primary = selected[index];
      const group = groups.get(primary.resource);
      const candidates = group.filter((candidate) => (
        sameReviewedReadingWork(primary, candidate)
        && additionalRoots.some((root) => textHasQueryRoot(primary.window.text, root)
          && textHasQueryRoot(candidate.window.text, root))
        && selected.every((item) => item.resource !== candidate.resource || (
          item.witness !== candidate.witness
          && item.source.url !== candidate.source.url
          && item.copy.policy.artifactHash !== candidate.copy.policy.artifactHash
          && !readingWindowsOverlap(item, candidate)
        ))
        && readingWithinPublisherCap(candidate, selected)
      ));
      if (!candidates.length) continue;
      const candidate = preferredReading(candidates, queryTokens);
      if (!best || candidate.score > best.score
        || (candidate.score === best.score && candidate.order < best.order)) best = candidate;
    }
    if (!best) break;
    selected.push(best);
  }
  if (typeof onPrepare === "function") {
    onPrepare(() => extendGeneralReading(query, ranked, [...selected], now).map(({ source }) => source));
  }
  return (wide ? extendGeneralReading(query, ranked, selected, now) : selected).map(({ source }) => source);
}

function projectReadingEvidence(source, passages, now, { disjoint = false } = {}) {
  return projectSourceCopy({ ...source, summary: "", excerpt: "", answer: "", evidenceExcerpt: "" }, {
    purpose: "evidence",
    now,
    strict: true,
    limit: disjoint ? SOURCE_EVIDENCE_COPY_CHARS : SOURCE_EVIDENCE_BODY_CHARS,
    selector: (text, limit) => {
      const selected = passages.join(disjoint ? "\n" : " ");
      const body = text.normalize("NFKC").replace(/\s+/gu, " ").trim();
      const contained = disjoint ? passages.every((passage) => body.includes(passage)) : body.includes(selected);
      return selected.length <= limit && contained ? selected : "";
    },
  });
}

export function buildEvidencePack({ sources = [], query = "", plan = null, now = Date.now() } = {}) {
  const requiredRoles = [...new Set(plan?.requiredRoles || [])];
  const requiredIds = new Set(requiredRoles.map((role) => plan?.roleWitnesses?.[role]?.documentId).filter(Boolean));
  const citationCounts = new Map();
  for (const source of sources) {
    citationCounts.set(source.citation, (citationCounts.get(source.citation) || 0) + 1);
  }
  const generalReading = plan?.kind === "general-passage-reading";
  const descriptionReading = plan?.kind === "reviewed-open-description";
  const numericReading = plan?.kind === "numeric-inclusion-reading";
  const inventoryReadings = plan?.kind === "scoped-inventory-reading" ? selectInventoryReadings(query, sources, now) : null;
  const alignment = generalReading || requiredRoles.length || plan?.requiredOnly === true || forestEvidenceIntent(query)
    ? null
    : openQuestionAlignmentForSources(query, sources);
  // A source becomes model input only through this projection: the publisher
  // decision observed for its own body, the resource the witness names, and one
  // character budget for everything copied out of it.
  const copies = new Map();
  const eligible = sources.filter((source) => {
    const inventory = inventoryReadings?.find(({ document }) => document === source);
    if (inventoryReadings && (!inventory || plan.requiredOnly !== true || requiredRoles.length !== inventoryReadings.length
      || !requiredRoles.includes(inventory.role) || plan.roleWitnesses?.[inventory.role]?.documentId !== source.id
      || JSON.stringify(plan.roleWitnesses[inventory.role].passages) !== JSON.stringify([inventory.text]))) return false;
    if (!sourceCanSupportPublicCitation(source, { now }).eligible || !sourceWitnessKey(source)
      || !Number.isInteger(source.citation) || source.citation < 1
      || citationCounts.get(source.citation) !== 1
      || (!inventory && !guidanceEvidenceAppliesToQuery(source, query, { now }))) return false;
    // The gate decides whether this body may be copied and how many characters
    // the publisher allows. Inside that budget this selection names the passages
    // that answer the question, so a capped page hands over its measurement and
    // not the first sentences of its introduction.
    const reading = generalReading ? projectGeneralReading(source, query, now) : null;
    const description = descriptionReading ? selectReviewedDescriptionEvidence(query, [source], { now }) : null;
    if (descriptionReading && (!description || plan?.requiredOnly !== true || requiredRoles.length !== 2
      || !requiredRoles.includes("subject") || !requiredRoles.includes("open-passage")
      || plan.roleWitnesses?.subject?.documentId !== source.id
      || plan.roleWitnesses?.["open-passage"]?.documentId !== source.id
      || JSON.stringify(plan.roleWitnesses.subject.passages) !== JSON.stringify([description.subject])
      || JSON.stringify(plan.roleWitnesses["open-passage"].passages) !== JSON.stringify(description.passages))) return false;
    const numericSentence = numericReading ? plan?.roleWitnesses?.["open-passage"]?.passages?.[0] : null;
    if (numericReading && (source.evidenceScope != null || plan?.requiredOnly !== true
      || requiredRoles.length !== 1 || requiredRoles[0] !== "open-passage"
      || plan.roleWitnesses?.["open-passage"]?.documentId !== source.id
      || plan.roleWitnesses?.["open-passage"]?.passages?.length !== 1
      || !numericSentence || !hasCompleteSentenceEnding(numericSentence)
      || passageText(numericSentence) !== splitTextPassages(numericSentence).join(" ")
      || instructionPassage(numericSentence))) return false;
    const copy = inventory ? projectReadingEvidence(source, [inventory.text], now, { disjoint: true })
      : generalReading ? reading?.copy : descriptionReading
      ? projectReadingEvidence(source, [description.subject, ...description.passages], now, { disjoint: true })
      : numericReading ? projectReadingEvidence(source, [numericSentence], now)
      : plan?.kind === "ordinary-open-reading" ? projectReadingEvidence(source, plan.roleWitnesses?.["open-passage"]?.passages || [], now)
      : alignment
        ? projectOpenQuestionEvidenceCopy(source, { alignment, now })
        : projectSourceCopy(source, {
          purpose: "evidence",
          now,
          limit: SOURCE_EVIDENCE_BODY_CHARS,
          selector: (text, limit) => selectEvidenceCopy(text, { query, limit }),
        });
    if (!copy?.permitted) return false;
    if (inventory && (instructionPassage(inventory.text)
      || !String(copy.fields.content || "").normalize("NFKC").replace(/\s+/gu, " ").includes(inventory.text))) return false;
    const descriptionPassages = descriptionReading ? [description.subject, ...description.passages] : [];
    if (descriptionReading && descriptionPassages.some((passage) => !String(copy.fields.content || "")
      .normalize("NFKC").replace(/\s+/gu, " ").includes(passage))) return false;
    const windows = inventory ? [{ text: inventory.text, order: 0, score: 0 }] : generalReading
      ? [{ ...reading.window, order: 0 }]
      : descriptionReading ? descriptionPassages.map((text, order) => ({ text, order, score: 0 }))
        : numericReading ? [{ text: numericSentence, order: 0, score: 0 }]
        : alignment ? rawWindows(copy.fields, query, alignment) : null;
    if ((generalReading || descriptionReading || numericReading || alignment) && !windows?.length) return false;
    copies.set(source, { copy, windows });
    return true;
  });
  const selectedSources = [...eligible.filter((source) => requiredIds.has(source.id)), ...eligible.filter((source) => !requiredIds.has(source.id))]
    .slice(0, generalReading ? (plan?.wide === true ? 8 : 3) : MAX_SOURCES);
  const records = selectedSources.map((source) => {
    const eligibility = sourceCanSupportPublicCitation(source);
    const binding = sourceEvidenceBinding(source);
    const { copy, windows } = copies.get(source);
    return {
      source,
      // The evidence binding names the body; the copy binding names the
      // publisher decision that released it. A pack is current only while both
      // still hold, so both travel with the admitted entry.
      binding: Object.freeze({ ...binding, policyBinding: copy?.binding ?? null }),
      // Windows are drawn from the projected copy only, so a publisher cap or a
      // withheld field cannot be bypassed by naming the raw record.
      windows: windows ?? rawWindows(copy.fields, query),
      reserved: [],
      optional: [],
      entry: {
        citation: Number(source.citation),
        title: metadataText(source.title, 500),
        organization: metadataText(source.organization, 240),
        source_type: metadataText(source.type, 160) || null,
        published: metadataText(source.published, 120),
        updated: metadataText(source.updated, 120) || null,
        data_year: metadataText(source.dataYear, 80) || null,
        data_as_of: metadataText(source.dataAsOf, 120) || null,
        locator: metadataText(source.locator, 1_000, { preserveText: true }) || null,
        route_classes: (Array.isArray(source.routeClasses) ? source.routeClasses : []).filter((value) => /^official_[a-z_]{3,60}$/u.test(String(value))).slice(0, 4),
        evidence_policy: eligibility.policy,
        ...(source.evidenceScope === undefined ? {} : { evidence_scope: source.evidenceScope }),
        freshness_class: metadataText(source.freshness?.class || source.sourceProfile?.freshnessClass, 120) || null,
        observed_at: metadataText(source._evidenceObservedAt, 120) || null,
        valid_from: metadataText(source._evidenceValidFrom, 120) || null,
        valid_until: metadataText(source._evidenceValidUntil, 120) || null,
        // Only a producer-validated semantic version reaches the model.
        // The private binding digest never grants versioned fact rights.
        version: typeof source._evidenceVersion === "string" && source._evidenceVersion.length <= 120
          ? metadataText(source._evidenceVersion, 120) || null : null,
        url: metadataText(source.url, 2_000),
        content: "",
      },
    };
  });
  const missing = new Set(plan?.missingEvidenceRequirements || []);
  const witnesses = {};
  for (const role of requiredRoles) {
    const witness = plan?.roleWitnesses?.[role];
    const record = records.find((candidate) => candidate.source.id === witness?.documentId);
    const passages = numericReading ? (witness?.passages || []).map((passage) => String(passage).normalize("NFKC").replace(/\s+/gu, " ").trim())
      : (witness?.passages || []).map(passageText);
    const registryRole = role === "forest-register-access";
    const registryPassages = registryRole && record
      ? forestRegisterAccessPassages(record.source, plan?.kind)
      : null;
    const registryValid = !registryRole || (registryPassages?.length === passages.length
      && passages.every((passage, index) => passage === registryPassages[index]));
    if (!record || !record.binding.witnessKey || !passages.length || !registryValid || passages.some((passage, index) => (
      !passage || passage !== String(witness.passages[index]).normalize("NFKC").replace(/\s+/gu, " ").trim().replace(/\bm\s*3\b/giu, "m³")
      || !record.windows.some((window) => registryRole ? window.text.includes(passage) : window.text === passage)
    )) || (witness.witnessKey && witness.witnessKey !== record.binding.witnessKey)
      || (witness.version && witness.version !== record.binding.version)
      || (witness.snapshotHash && witness.snapshotHash !== record.binding.snapshotHash)) {
      missing.add(role);
      continue;
    }
    const reserved = [...new Set([...record.reserved, ...passages])];
    if (reserved.join("\n").length > MAX_CONTENT) {
      missing.add(role);
      continue;
    }
    record.reserved = reserved;
    witnesses[role] = { documentId: record.source.id, ...record.binding, passages };
  }
  const refresh = (record) => {
    record.entry.content = [...record.reserved, ...record.optional].join("\n");
  };
  records.forEach(refresh);
  let entries = records.map((record) => record.entry);
  if (JSON.stringify(entries).length > MAX_SERIALIZED) {
    for (const role of requiredRoles) missing.add(role);
    while (records.length && JSON.stringify(entries).length > MAX_SERIALIZED) {
      records.pop();
      entries = records.map((record) => record.entry);
    }
  } else if (plan?.requiredOnly !== true) {
    for (const record of records) {
      for (const window of [...record.windows].sort((left, right) => right.score - left.score || left.order - right.order)) {
        if (record.reserved.some((passage) => passage.includes(window.text))) continue;
        const candidate = [...record.reserved, ...record.optional, window.text].join("\n");
        if (candidate.length > MAX_CONTENT) continue;
        record.optional.push(window.text);
        refresh(record);
        if (JSON.stringify(entries).length > MAX_SERIALIZED) {
          record.optional.pop();
          refresh(record);
        }
      }
    }
  }
  // An endpoint remains usable if the optional client instructions are absent
  // or the publisher's copy budget does not admit every procedural span.
  const registryWitness = witnesses["forest-register-access"];
  if (registryWitness && asksForestRegisterWfsProcedure(plan?.kind, normalize(query))) {
    const record = records.find(({ source }) => source.id === registryWitness.documentId);
    if (record) {
      const passages = forestRegisterWfsProcedurePassages(record.source);
      if (passages.length && passages.every((passage) => record.windows.some(({ text }) => text.includes(passage)))) {
        const previous = record.entry.content;
        const expanded = [previous, ...passages].join("\n");
        if (expanded.length <= MAX_CONTENT) {
          record.entry.content = expanded;
          if (JSON.stringify(entries).length > MAX_SERIALIZED) record.entry.content = previous;
        }
      }
    }
  }
  quarantineJoinedDirectives(records);
  for (const role of requiredRoles) {
    const witness = witnesses[role];
    const record = records.find((candidate) => candidate.source.id === witness?.documentId);
    if (!witness || !record || witness.passages.some((passage) => !record.entry.content.includes(passage))) {
      missing.add(role);
      delete witnesses[role];
    }
  }
  const serialized = JSON.stringify(entries);
  const pack = freeze({
    entries,
    bindings: Object.fromEntries(records.map((record) => [record.entry.citation, record.binding])),
    roleWitnesses: witnesses,
    complete: missing.size === 0 && entries.some((entry) => entry.content),
    missingEvidenceRequirements: [...missing],
    packVersion: createHash("sha256").update(serialized).digest("hex"),
    serializedChars: serialized.length,
  });
  constructedPacks.add(pack);
  return pack;
}
