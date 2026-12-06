import { createHmac, randomBytes } from "node:crypto";
import { externalModelEvidencePack } from "./evidence-pack.mjs";
import {
  agentOrchestrationEnabled,
  PROVIDER_ANSWER_TIMEOUT_CEILING_MS,
  PROVIDER_ANSWER_TIMEOUT_DEFAULT_MS,
  runGroundedSearchOrchestration,
} from "./agent-orchestrator.mjs";
import {
  createRollingLlmBudget,
  createClientScopedLlmBudget,
  estimatedLlmBudgetUsage,
  llmBudgetDenial,
  resolveLlmRollingBudget,
  resolveLlmClientBudget,
  settleLlmReservation,
} from "./llm-budget.mjs";
import {
  LLM_GATEWAY_BASE_URL,
  LLM_GATEWAY_MODEL,
  isRetryableLlmProviderFailure,
  resolveLlmModelChain,
  resolveLlmReasoningEffort,
  validateLlmProviderUrl,
} from "./provider-policy.mjs";
import { requestApprovedPublicHttpsJsonPost } from "./public-https.mjs";
import { buildLlmRequest } from "./llm_prompt.mjs";
import { parseQuoteProposals } from "./quote_anchored_partial.mjs";
import { createUsageAccumulator, createUsageTelemetry, extractLlmBudgetUsage, extractLlmText } from "./llm_usage.mjs";
import { validCitations } from "./llm_claim_grounding.mjs";
import { validateGroundedAnswer } from "./llm_answer_validation.mjs";
import { parseLlmJson } from "./llm_response_parser.mjs";
import { isRepairableRejection, repairDirectiveFor } from "./answer_repair.mjs";

const baseUrl = validateLlmProviderUrl(process.env.LLM_BASE_URL || LLM_GATEWAY_BASE_URL);
const LLM_PROVIDER_ORIGINS = new Set([new URL(baseUrl).origin]);
const model = String(process.env.LLM_MODEL || LLM_GATEWAY_MODEL);
const modelChain = resolveLlmModelChain(model);
const llmReasoningEffort = resolveLlmReasoningEffort(process.env.LLM_REASONING_EFFORT);
// Read the credential only after the destination has passed the startup
// invariant, so an invalid deployment can never attach it to a request.
const apiKey = String(process.env.LLM_API_KEY || "");
// The provider needs a long, bounded clock of its own. The earlier 45 s default
// with a 60 s ceiling aborted finished answers mid-generation, and the reader
// received the shorter deterministic draft instead. The caller's remaining
// answer budget still bounds each attempt; these values are only the ceiling.
// The numbers live in agent-orchestrator.mjs so both provider paths share one
// clock, and no smaller ceiling can sit behind this one.
export const LLM_TIMEOUT_DEFAULT_MS = PROVIDER_ANSWER_TIMEOUT_DEFAULT_MS;
export const LLM_TIMEOUT_CEILING_MS = PROVIDER_ANSWER_TIMEOUT_CEILING_MS;
export function resolveLlmTimeout(value = process.env.LLM_TIMEOUT_MS) {
  return Math.max(500, Math.min(Number(value) || LLM_TIMEOUT_DEFAULT_MS, LLM_TIMEOUT_CEILING_MS));
}
const timeoutMs = resolveLlmTimeout();
const llmRollingLimits = resolveLlmRollingBudget();
const llmRollingBudget = createRollingLlmBudget(llmRollingLimits);
const llmClientLimits = resolveLlmClientBudget();
const llmClientScopeSecret = randomBytes(32);
const llmScopedBudget = createClientScopedLlmBudget({
  globalBudget: llmRollingBudget,
  ...llmClientLimits,
});
function llmClientScopeKey(value) {
  return createHmac("sha256", llmClientScopeSecret)
    .update(String(value || "unknown").slice(0, 256))
    .digest("hex");
}

function includePreviousUsage(result, previous) {
  const aggregate = createUsageAccumulator();
  for (const usage of [previous, result.usage_telemetry]) {
    if (!usage || usage.status === "deterministic_zero" || usage.status === "cache_hit") continue;
    aggregate.add(usage.status === "unknown" ? { requests: usage.requests } : usage);
  }
  return {
    ...result,
    usage_telemetry: createUsageTelemetry({ status: aggregate.status(), usage: aggregate.snapshot() }),
  };
}
const circuitBreakMs = Math.max(60_000, Math.min(Number(process.env.LLM_CIRCUIT_BREAK_MS) || 15 * 60_000, 60 * 60_000));
export function resolveLlmConcurrency(value = process.env.LLM_MAX_CONCURRENCY) {
  // Keep provider work bounded; excess searches use the current-evidence draft.
  return Math.max(1, Math.min(Number(value) || 2, 8));
}
const maxConcurrentRequests = resolveLlmConcurrency();
let circuitOpenUntil = 0;
let consecutiveTimeouts = 0;
let activeRequests = 0;

function groundedAnswerAdmission(continuesRequest = false) {
  if (!apiKey || String(process.env.LLM_ENABLED || "true").toLowerCase() === "false") return "disabled";
  if (Date.now() < circuitOpenUntil) return "circuit-open";
  if (!continuesRequest && activeRequests >= maxConcurrentRequests) return "capacity-fallback";
  return null;
}

export function canStartGroundedAnswer() {
  return groundedAnswerAdmission() === null;
}









// Every model-written answer is checked once by the same provider before it
// can leave: does it answer this question, and does the evidence say what it
// says? The check can only withdraw; it never rewrites the reader's answer. A
// failed check (timeout, provider error, malformed reply) keeps the validated
// answer, so an outage cannot silently empty every card.
export function answerReviewEnabled(value = process.env.ANSWER_REVIEW_ENABLED) {
  return Boolean(apiKey) && String(value ?? "true").toLocaleLowerCase("et") !== "false";
}

export function parseAnswerReviewVerdict(payload) {
  let parsed = payload;
  if (typeof payload === "string") {
    try {
      parsed = parseLlmJson(payload);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const verdict = String(parsed.verdict || "").trim().toLocaleLowerCase("et");
  if (!["ok", "off_topic", "unsupported"].includes(verdict)) return null;
  const reason = typeof parsed.reason === "string" ? parsed.reason.replace(/\s+/gu, " ").trim().slice(0, 200) : "";
  return { verdict, reason };
}

function answerReviewBody({ query, answer, evidence }) {
  const excerpts = evidence.slice(0, 8).map((entry) => ({
    viide: entry.citation,
    tekst: String(entry.content || "").slice(0, 1_200),
  }));
  const instructions = [
    "Sa kontrollid üht otsingumootori vastust Eesti keskkonnaandmete kohta.",
    'Vasta ainult ühe JSON-objektiga: {"verdict":"ok"|"off_topic"|"unsupported","reason":"lühike põhjus"}.',
    "ok: vastus vastab küsimusele ja iga väide on allikaväljavõtetes.",
    "off_topic: vastus räägib teisest teemast kui küsimus.",
    "unsupported: vastus väidab midagi, mida väljavõtted ei ütle.",
    "Ära kirjuta vastust ümber ega lisa uut teavet.",
  ].join(" ");
  return {
    model,
    input: [
      { role: "system", content: [{ type: "input_text", text: instructions }] },
      {
        role: "user",
        content: [{
          type: "input_text",
          text: JSON.stringify({
            kusimus: String(query || "").slice(0, 400),
            vastus: String(answer || "").slice(0, 2_000),
            valjavotted: excerpts,
          }),
        }],
      },
    ],
    // Mistral rejects `low` here (supported: high, none) and fights the
    // answer path's own reasoning budget; the plain request judged the same
    // pairs correctly in about one second.
  };
}

async function reviewAcceptedAnswer({ query, answer, evidence, clientScopeKey, timeoutMs, signal }) {
  if (!answerReviewEnabled() || signal?.aborted) return null;
  const body = answerReviewBody({ query, answer, evidence });
  let reservation = null;
  try {
    reservation = llmScopedBudget.reserve(clientScopeKey, estimatedLlmBudgetUsage({
      orchestrated: false,
      inputBytes: Buffer.byteLength(JSON.stringify(body), "utf8"),
    }));
  } catch {
    return null;
  }
  if (!reservation) return null;
  try {
    const response = await requestApprovedPublicHttpsJsonPost(`${baseUrl}/responses`, {
      approvedOrigins: LLM_PROVIDER_ORIGINS,
      headers: { Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal,
      maximumRequestBytes: 64_000,
      maximumBytes: 256_000,
    });
    settleLlmReservation(reservation, extractLlmBudgetUsage(JSON.parse(response.body || "{}")), { chargeUnknown: true });
    reservation = null;
    if (response.status < 200 || response.status >= 300) return null;
    const payload = JSON.parse(response.body);
    return parseAnswerReviewVerdict(extractLlmText(payload));
  } catch {
    if (reservation) settleLlmReservation(reservation, {}, { chargeUnknown: false });
    return null;
  }
}

export async function generateGroundedAnswer(query, draft, options = {}) {
  const retryDepth = Math.max(0, Number(options.retryDepth) || 0);
  const repairDepth = Math.max(0, Number(options.repairDepth) || 0);
  const continuesRequest = retryDepth > 0 || repairDepth > 0;
  const singlePassageAttempt = options.singlePassageAttempt === true && draft?.evidence?.generalPassageReading === true;
  const attemptStartedAt = Date.now();
  const selectedModel = String(options.selectedModel || model);
  const attemptedProvider = `${!singlePassageAttempt && agentOrchestrationEnabled() ? "openai-agents" : "codex-gateway"}/${selectedModel}`;
  const rejected = (
    status,
    reason,
    detail = "",
    usageTelemetry = createUsageTelemetry({ status: "deterministic_zero" }),
  ) => ({
    answer: null,
    acceptedClaims: [],
    attempt: { provider: attemptedProvider, status, reason, ...(detail ? { detail } : {}) },
    usage_telemetry: usageTelemetry,
  });
  const evidencePack = externalModelEvidencePack(options.evidencePack, draft?.sources);
  if (!evidencePack) return rejected("degraded", "evidence-insufficient");
  const admission = groundedAnswerAdmission(continuesRequest);
  if (admission) return rejected(admission, admission === "disabled" ? "disabled" : "capacity");

  if (!continuesRequest) activeRequests += 1;
  try {
    const clientScopeKey = llmClientScopeKey(options.clientKey);
    const evidence = evidencePack.entries;
    const requestTimeoutMs = Math.max(250, Math.min(Number(options.timeoutMs) || timeoutMs, timeoutMs));
    if (requestTimeoutMs < 500 || options.signal?.aborted) {
      return rejected("degraded", "budget");
    }
    const rawLeadCitations = draft.answer?.introCitations;
    const leadCitations = validCitations(rawLeadCitations, draft.sources.length);
    const lead = typeof draft.answer?.intro === "string" ? draft.answer.intro.trim() : "";
    // A reduced pack cannot substantiate the original lead just because some
    // of its citations survived. Require all original citations and the full
    // text to be present in the retained evidence before forwarding it.
    const keepLead = evidencePack === options.evidencePack
      ? leadCitations.every((citation) => evidencePack.bindings[citation])
      : lead && leadCitations.length > 0
        && rawLeadCitations.every((citation) => evidence.some((entry) => entry.citation === citation && entry.content))
        && evidence.some(({ citation, content }) => leadCitations.includes(citation) && content.includes(lead));
    const providerDraft = keepLead ? draft : { ...draft, answer: { ...draft.answer, intro: "", introCitations: [] } };
    const request = buildLlmRequest({
      selectedModel,
      query,
      retrievalQuery: options.retrievalQuery || "",
      evidence,
      conversationContext: options.conversationContext || "",
      directIntroCitations: keepLead ? leadCitations : [],
      directIntro: providerDraft.answer?.intro || "",
      synthesisIntent: draft.evidence?.answerIntent === "multi-source-synthesis"
        ? "multi-source-synthesis"
        : draft.evidence?.kind === "broad-grounded-answer" ? "broad-qualitative" : "",
      reasoningEffort: llmReasoningEffort,
      repairDirective: options.repairDirective || "",
      quoteAnchored: singlePassageAttempt,
    });
    const orchestrated = !singlePassageAttempt && agentOrchestrationEnabled() && evidence.length > 1;
    const requestBody = JSON.stringify(request.body);
    let reservation = null;
    if (!orchestrated) {
      reservation = llmScopedBudget.reserve(clientScopeKey, estimatedLlmBudgetUsage({
        orchestrated: false,
        inputBytes: Buffer.byteLength(requestBody, "utf8"),
      }));
      if (!reservation.ok) {
        return rejected("budget-exhausted", "budget", reservation.reason);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    const signal = options.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([controller.signal, options.signal])
      : controller.signal;
    let observedUsage;
    let providerRequestDispatched = false;
    let transientProviderFailure = false;
    const providerUsage = createUsageAccumulator();
    const telemetryForAttempt = () => {
      if (!providerRequestDispatched) return createUsageTelemetry({ status: "deterministic_zero" });
      const usage = orchestrated ? providerUsage.snapshot() : observedUsage || { requests: 1 };
      const hasTokens = usage && ["tokens", "totalTokens", "inputTokens", "outputTokens"]
        .some((field) => usage[field] !== undefined);
      const status = orchestrated
        ? providerUsage.status()
        : hasTokens ? "actual" : "unknown";
      return createUsageTelemetry({ status, usage });
    };
    try {
      let parsed;
      if (orchestrated) {
        const systemInstructions = request.body.input[0].content[0].text;
        const userInput = request.body.input[1].content[0].text;
        const agentRun = await runGroundedSearchOrchestration({
          apiKey,
          baseUrl,
          model: selectedModel,
          reasoningEffort: request.body.reasoning.effort,
          systemInstructions,
          userInput,
          signal,
          timeoutMs: requestTimeoutMs,
          onDispatch: () => {
            providerRequestDispatched = true;
            providerUsage.markDispatched();
          },
          onProviderUsage: (usage) => {
            providerUsage.add(usage);
          },
          reserveProviderRequest: (usage) => llmScopedBudget.reserve(clientScopeKey, usage),
          settleProviderRequest: (providerReservation, usage, settleOptions) => (
            settleLlmReservation(providerReservation, usage, settleOptions)
          ),
        });
        parsed = typeof agentRun.output === "string" ? parseLlmJson(agentRun.output) : agentRun.output;
      } else {
        providerRequestDispatched = true;
        const response = await requestApprovedPublicHttpsJsonPost(`${baseUrl}${request.endpoint}`, {
          approvedOrigins: LLM_PROVIDER_ORIGINS,
          headers: { Authorization: `Bearer ${apiKey}` },
          body: requestBody,
          signal,
          maximumRequestBytes: 256_000,
          maximumBytes: 1_000_000,
        });
        let payload;
        try {
          payload = JSON.parse(response.body);
        } catch {
          payload = null;
        }
        observedUsage = extractLlmBudgetUsage(payload);
        if (response.status < 200 || response.status >= 300) {
          const responseError = new Error(`LLM returned ${response.status}`);
          responseError.status = response.status;
          throw responseError;
        }
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          throw new Error("LLM response returned invalid JSON");
        }
        parsed = parseLlmJson(extractLlmText(payload));
      }
      const validated = validateGroundedAnswer(parsed, providerDraft, query, evidencePack);
      const reviewedText = validated.answer
        ? [validated.answer.intro, ...(Array.isArray(validated.answer.parts) ? validated.answer.parts.map((part) => part?.text) : [])]
          .filter(Boolean).join(" ")
        : "";
      const reviewBudgetMs = Math.min(6_000, requestTimeoutMs - (Date.now() - attemptStartedAt) - 300);
      if (reviewedText && reviewBudgetMs >= 1_500) {
        const review = await reviewAcceptedAnswer({
          query,
          answer: reviewedText,
          evidence,
          clientScopeKey,
          timeoutMs: reviewBudgetMs,
          signal: options.signal,
        });
        if (review && review.verdict !== "ok") {
          return rejected("degraded", "answer-review", `${review.verdict}: ${review.reason}`.slice(0, 200), telemetryForAttempt());
        }
      }
      // Source sentences the model offers for the one ordinary reader attempt.
      // A missing field is normal. Keep the first reply's offer through the
      // one repair, which asks again but must not lose it.
      const offered = singlePassageAttempt ? parseQuoteProposals(parsed) : [];
      const quotes = offered.length ? offered : options.priorQuotes || [];
      const quotesReturned = singlePassageAttempt && Array.isArray(parsed?.quotes)
        ? Math.min(parsed.quotes.length, 20) || options.priorQuotesReturned || 0 : options.priorQuotesReturned || 0;
      // A recoverable rejection is a wording problem, not a provider failure.
      // Retry once with a fixed directive and the remaining answer budget;
      // otherwise the reader waits for a long attempt that is discarded whole.
      if (!validated.answer && repairDepth < 1
        && isRepairableRejection(validated.rejectionReason, validated.rejectionDetail)) {
        const directive = repairDirectiveFor(validated.rejectionReason, validated.rejectionDetail);
        const repairBudgetMs = requestTimeoutMs - (Date.now() - attemptStartedAt) - 500;
        if (directive && repairBudgetMs >= 1500 && !options.signal?.aborted) {
          if (reservation) {
            settleLlmReservation(reservation, observedUsage, { chargeUnknown: true });
            reservation = null;
          }
          // Await the continuation: a bare return would run the outer finally
          // here and release this request's slot before the repair settles.
          const continuation = await generateGroundedAnswer(query, providerDraft, {
            ...options,
            evidencePack,
            repairDirective: directive,
            repairDepth: repairDepth + 1,
            priorQuotes: quotes,
            priorQuotesReturned: quotesReturned,
            timeoutMs: repairBudgetMs,
          });
          return includePreviousUsage(continuation, telemetryForAttempt());
        }
      }
      consecutiveTimeouts = 0;
      return {
        answer: validated.answer,
        acceptedClaims: validated.acceptedClaims,
        ...(quotes.length ? { quotes } : {}),
        ...(quotesReturned ? { quotesReturned } : {}),
        usage_telemetry: telemetryForAttempt(),
        attempt: {
          provider: `${orchestrated ? "openai-agents" : "codex-gateway"}/${selectedModel}`,
          status: validated.answer ? "ready" : "degraded",
          reason: validated.rejectionReason || "none",
          ...(validated.rejectionDetail ? { detail: validated.rejectionDetail } : {}),
        },
      };
    } catch (error) {
      const denial = llmBudgetDenial(error);
      if (denial) {
        return rejected("budget-exhausted", "budget", denial, telemetryForAttempt());
      }
      const locallyTimedOut = error.name === "AbortError"
        && controller.signal.aborted
        && !options.signal?.aborted;
      // A provider rejection (spent account, missing model, gateway 5xx) used
      // no completion tokens. Charging the full answer estimate for it would
      // spend the reader's budget before the fallback model even runs.
      transientProviderFailure = isRetryableLlmProviderFailure(error)
        && !/invalid JSON|return JSON/iu.test(String(error.message || ""));
      const chainIndex = modelChain.indexOf(selectedModel);
      const nextModel = chainIndex >= 0 ? modelChain[chainIndex + 1] : undefined;
      const retryBudgetMs = requestTimeoutMs - (Date.now() - attemptStartedAt) - 250;
      // A provider refusal (spent account, 429, 5xx) used no completion, so the
      // single passage attempt may move to the next model. Malformed output
      // never does: that stays one attempt.
      const retryable = (!singlePassageAttempt || transientProviderFailure) && Boolean(nextModel)
        && retryDepth < modelChain.length
        && !options.signal?.aborted
        && retryBudgetMs >= 500
        && isRetryableLlmProviderFailure(error);
      if (retryable) {
        // Same slot rule for a provider fallback as for a repair attempt.
        const continuation = await generateGroundedAnswer(query, providerDraft, {
          ...options,
          evidencePack,
          selectedModel: nextModel,
          retryDepth: retryDepth + 1,
          timeoutMs: retryBudgetMs,
        });
        return includePreviousUsage(continuation, telemetryForAttempt());
      }
      if (error.status === 429) {
        circuitOpenUntil = Date.now() + circuitBreakMs;
      } else if (locallyTimedOut) {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= 3) {
          circuitOpenUntil = Date.now() + 60_000;
          consecutiveTimeouts = 0;
        }
      } else if (error.name !== "AbortError") {
        consecutiveTimeouts = 0;
      }
      return rejected(
        "degraded",
        locallyTimedOut ? "timeout" : /invalid JSON|return JSON/iu.test(error.message) ? "invalid-output" : "provider-error",
        "",
        telemetryForAttempt(),
      );
    } finally {
      if (reservation) {
        settleLlmReservation(reservation, observedUsage, {
          chargeUnknown: providerRequestDispatched && !transientProviderFailure,
        });
      }
      clearTimeout(timer);
    }
  } finally {
    if (!continuesRequest) activeRequests = Math.max(0, activeRequests - 1);
  }
}

export function llmConfiguration() {
  return {
    enabled: Boolean(apiKey),
    provider: apiKey
      ? `${agentOrchestrationEnabled() ? "openai-agents" : "codex-gateway"}/${model}`
      : "deterministic-current-evidence",
    circuitOpen: Date.now() < circuitOpenUntil,
    rollingBudget: llmRollingBudget.snapshot(),
  };
}
