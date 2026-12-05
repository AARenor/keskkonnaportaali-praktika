import { createHash } from "node:crypto";
import { splitTextPassages } from "./search_evidence.mjs";
import { isEvidencePack } from "./evidence-pack.mjs";
import { openAnswerShowsRequestedRelation } from "./open_question_alignment.mjs";

const acceptedClaimRecords = new WeakSet();
const deterministicCacheValues = new WeakMap();

// Only the in-process delivery owner can associate the pre-provider snapshot
// with a cache decision. Serialized/replayed outcomes have no such authority.
export function deterministicCacheValue(outcome, query) {
  const owned = deterministicCacheValues.get(outcome);
  return owned?.query === query ? owned.value : null;
}

const REASONS = new Set(["none", "not-applicable", "disabled", "capacity", "budget", "timeout", "provider-error", "invalid-output", "local-rejected", "no-new-contribution", "visible-rejected", "evidence-insufficient"]);

function propositionText(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase("et")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function claimTextHash(text) {
  return createHash("sha256").update(propositionText(text)).digest("hex");
}

export function acceptedClaim(text, citations, evidencePack) {
  if (!isEvidencePack(evidencePack)) return null;
  const sourceBindings = [...new Set(citations)].map((citation) => evidencePack.bindings[citation]);
  if (!sourceBindings.length || sourceBindings.some((binding) => !binding?.witnessKey || !binding.version || !binding.snapshotHash)) return null;
  const claim = Object.freeze({
    textHash: claimTextHash(text),
    sourceBindings: Object.freeze(sourceBindings.slice(0, 10).map((binding) => Object.freeze({ ...binding }))),
  });
  acceptedClaimRecords.add(claim);
  return claim;
}

function answerFields(answer) {
  return [
    ...(answer?.intro ? [{ text: answer.intro, citations: answer.introCitations || [] }] : []),
    ...(answer?.parts || []).map((part) => ({ text: part.text, citations: part.citations || [] })),
  ];
}

function repeatsBaseline(text, baselineFields) {
  const candidate = propositionText(text);
  if (!candidate) return true;
  const baseline = baselineFields.flatMap((field) => splitTextPassages(field.text))
    .map(propositionText).filter(Boolean);
  const reachable = new Set([0]);
  for (const start of reachable) {
    for (const passage of baseline) {
      if (!candidate.startsWith(passage, start)) continue;
      const end = start + passage.length;
      if (end === candidate.length) return true;
      if (candidate[end] === " ") reachable.add(end + 1);
    }
  }
  return false;
}

function sameBoundSources(left, right, leftBindings, rightBindings) {
  const first = left.citations.map((citation) => leftBindings[citation]);
  const second = right.citations.map((citation) => rightBindings[citation]);
  if (!first.length || first.length !== second.length || first.some((item) => !item) || second.some((item) => !item)) return false;
  return first.every((item) => second.some((other) => (
    item.witnessKey === other.witnessKey && item.version === other.version
      && item.snapshotHash === other.snapshotHash && item.policyBinding === other.policyBinding
  )));
}

// For a single retained witness, words and punctuation carry the original
// conditions. Only the equivalent Estonian conjunction can change; a shorter
// or re-ordered model sentence may silently widen the source's claim.
function sameRetainedWording(left, right) {
  const normalize = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim()
    .replace(/(?<=\s)(?:ja|ning)(?=\s)/gu, "ja");
  return normalize(left) === normalize(right);
}

function dropsCheckedRelation(query, baselineFields, acceptedFields, publishedFields, publishedBindings, deterministicBindings) {
  if (!acceptedFields.length || acceptedFields.length !== publishedFields.length
    || openAnswerShowsRequestedRelation(query, baselineFields.map((field) => field.text).join(" ")) !== true
    || openAnswerShowsRequestedRelation(query, acceptedFields.map((field) => field.text).join(" ")) !== false) return false;
  return acceptedFields.every((field) => {
    const sameSources = baselineFields.filter((baseline) => (
      sameBoundSources(field, baseline, publishedBindings, deterministicBindings)
    ));
    return sameSources.length > 0 && repeatsBaseline(field.text, sameSources);
  });
}

export function deliveredOutcome({ publishedResponse, deterministicResponse, deterministicCacheValue: cacheValue, acceptedClaims = [], attempt, evidenceKind, cacheEligible = false, publishedBindings = {}, deterministicBindings = {}, resolvePartialContribution, preserveCheckedPartial = false, preserveCheckedImpact = false }) {
  const privateAttempt = attempt ? {
    provider: String(attempt.provider || "deterministic-current-evidence").slice(0, 160),
    status: String(attempt.status || "degraded").slice(0, 40),
    reason: REASONS.has(attempt.reason) ? attempt.reason : "provider-error",
  } : undefined;
  const baselineFields = answerFields(deterministicResponse?.answer);
  const publishedFields = answerFields(publishedResponse?.answer);
  const rejectedImpact = preserveCheckedImpact && (!publishedFields.length || publishedFields.some((field) => (
    !baselineFields.some((baseline) => sameBoundSources(field, baseline, publishedBindings, deterministicBindings)
      && sameRetainedWording(field.text, baseline.text))
  )));
  const acceptedSurvivors = publishedFields.filter((field) => {
    const hash = claimTextHash(field.text);
    const bindings = field.citations.map((citation) => publishedBindings[citation]);
    return bindings.length > 0 && bindings.every(Boolean) && acceptedClaims.some((claim) => (
      acceptedClaimRecords.has(claim)
      && claim.textHash === hash
      && bindings.every((published) => claim.sourceBindings.some((binding) => (
        published.witnessKey === binding.witnessKey && published.version === binding.version
        && published.snapshotHash === binding.snapshotHash
      )))
    ));
  });
  // A checked single-witness impact may only retain identical wording or the
  // equivalent conjunction above. Neither adds a factual contribution.
  const novelAccepted = !preserveCheckedImpact && privateAttempt?.status === "ready" && privateAttempt.provider !== "deterministic-current-evidence"
    ? acceptedSurvivors.filter((field) => !repeatsBaseline(field.text, baselineFields)) : [];
  const partial = novelAccepted.length && resolvePartialContribution
    ? resolvePartialContribution(novelAccepted) : null;
  const contribution = novelAccepted.length > 0 && (!resolvePartialContribution || Boolean(partial));
  const attempted = privateAttempt && privateAttempt.reason !== "not-applicable";
  const answerProvider = contribution ? privateAttempt?.provider || "deterministic-current-evidence" : "deterministic-current-evidence";
  const answerStatus = contribution ? "ready" : attempted ? "degraded" : "not-applicable";
  if (rejectedImpact && privateAttempt?.status === "ready") privateAttempt.reason = "visible-rejected";
  if (privateAttempt && !contribution && privateAttempt.reason === "none") {
    privateAttempt.reason = acceptedSurvivors.length || !acceptedClaims.length
      ? "no-new-contribution" : "visible-rejected";
  }
  const checkedPartial = preserveCheckedPartial && deterministicResponse?.answer?.eyebrow === "Osaline vastus";
  const droppedRelation = !contribution && dropsCheckedRelation(deterministicResponse?.query, baselineFields,
    acceptedSurvivors, publishedFields, publishedBindings, deterministicBindings);
  const delivered = rejectedImpact || (!contribution && (resolvePartialContribution || checkedPartial || preserveCheckedImpact)) || droppedRelation
    ? { ...deterministicResponse, usage_telemetry: publishedResponse.usage_telemetry }
    : publishedResponse;
  const previousNote = checkedPartial ? String(deterministicResponse.answer.note || "").trim() : "";
  const deliveredNote = String(delivered.answer?.note || "").trim();
  const note = previousNote && !deliveredNote.includes(previousNote)
    ? [previousNote, deliveredNote].filter(Boolean).join(" ").slice(0, 700)
    : delivered.answer?.note;
  const response = {
    ...delivered,
    ...partial,
    answer: delivered.answer ? {
      ...delivered.answer,
      ...(checkedPartial ? { note } : {}),
      eyebrow: checkedPartial ? "Osaline vastus" : contribution ? "AI koondvastus"
        : delivered.answer.eyebrow === "AI koondvastus" ? "Allikapõhine kokkuvõte" : delivered.answer.eyebrow,
    } : delivered.answer,
  };
  const outcome = { response, answerProvider, answerStatus, cacheResponse: !contribution && Boolean(cacheEligible), ...(privateAttempt ? { attempt: privateAttempt } : {}) };
  if (outcome.cacheResponse && cacheValue && typeof cacheValue === "object") {
    deterministicCacheValues.set(outcome, { value: cacheValue, query: cacheValue.query });
  }
  return outcome;
}
