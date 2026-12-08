import { createHmac, randomBytes } from "node:crypto";
import { evidencePackMatchesSources } from "./evidence-pack.mjs";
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
  resolveLlmReasoningEffort,
  validateLlmProviderUrl,
} from "./provider-policy.mjs";
import { requestApprovedPublicHttpsJsonPost } from "./public-https.mjs";
import { buildLlmRequest } from "./llm_prompt.mjs";
import { createUsageAccumulator, createUsageTelemetry, extractLlmBudgetUsage, extractLlmText } from "./llm_usage.mjs";
import { validCitations } from "./llm_claim_grounding.mjs";
import { validateGroundedAnswer } from "./llm_answer_validation.mjs";
import { parseLlmJson } from "./llm_response_parser.mjs";
import { numberRepairSentences, repairableRejection } from "./llm_repair.mjs";

const baseUrl = validateLlmProviderUrl(process.env.LLM_BASE_URL || LLM_GATEWAY_BASE_URL);
const LLM_PROVIDER_ORIGINS = new Set([new URL(baseUrl).origin]);
const model = String(process.env.LLM_MODEL || LLM_GATEWAY_MODEL);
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
// A repair needs time for one more plain answer; with less left, the first
// rejection stands.
const REPAIR_MINIMUM_REMAINING_MS = 8_000;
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
const circuitBreakMs = Math.max(60_000, Math.min(Number(process.env.LLM_CIRCUIT_BREAK_MS) || 15 * 60_000, 60 * 60_000));
export function resolveLlmConcurrency(value = process.env.LLM_MAX_CONCURRENCY) {
  // Keep provider work bounded; excess searches use the current-evidence draft.
  return Math.max(1, Math.min(Number(value) || 2, 8));
}
const maxConcurrentRequests = resolveLlmConcurrency();
let circuitOpenUntil = 0;
let consecutiveTimeouts = 0;
let activeRequests = 0;









async function postPlainAnswer(requestBody, signal) {
  const response = await requestApprovedPublicHttpsJsonPost(`${baseUrl}/responses`, {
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
  const usage = extractLlmBudgetUsage(payload);
  if (response.status < 200 || response.status >= 300) {
    const responseError = new Error(`LLM returned ${response.status}`);
    responseError.status = response.status;
    responseError.usage = usage;
    throw responseError;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    const invalid = new Error("LLM response returned invalid JSON");
    invalid.usage = usage;
    throw invalid;
  }
  return { usage, parsed: parseLlmJson(extractLlmText(payload)) };
}

// One plain request, never an agent run, charged to the same client budget.
// Any failure leaves the first rejection in place.
async function repairNumberLead({
  query, draft, evidencePack, evidence, conversationContext, rejectedIntro, sentences, clientScopeKey, signal, remainingMs,
}) {
  if (signal?.aborted || remainingMs < REPAIR_MINIMUM_REMAINING_MS) return { outcome: "skipped-time" };
  let request;
  try {
    request = buildLlmRequest({
      selectedModel: model,
      query,
      evidence,
      conversationContext,
      directIntroCitations: validCitations(draft.answer?.introCitations, draft.sources.length),
      directIntro: draft.answer?.intro || "",
      reasoningEffort: llmReasoningEffort,
      repair: { rejectedIntro, sentences },
    });
  } catch {
    return { outcome: "skipped-request" };
  }
  const requestBody = JSON.stringify(request.body);
  const reservation = llmScopedBudget.reserve(clientScopeKey, estimatedLlmBudgetUsage({
    orchestrated: false,
    inputBytes: Buffer.byteLength(requestBody, "utf8"),
  }));
  if (!reservation.ok) return { outcome: "skipped-budget" };
  let usage;
  try {
    const plain = await postPlainAnswer(requestBody, signal);
    usage = plain.usage;
    // An empty lead would fall back to the draft's own lead; that is not a repair.
    if (!String(plain.parsed?.intro || "").trim()) return { outcome: "declined" };
    const validated = validateGroundedAnswer(plain.parsed, draft, query, evidencePack);
    return { outcome: validated.answer ? "accepted" : "rejected", validated: validated.answer ? validated : null };
  } catch (error) {
    usage = usage || error?.usage;
    return { outcome: "failed" };
  } finally {
    settleLlmReservation(reservation, usage, { chargeUnknown: true });
  }
}

export async function generateGroundedAnswer(query, draft, options = {}) {
  const attemptedProvider = `${agentOrchestrationEnabled() ? "openai-agents" : "codex-gateway"}/${model}`;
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
  const evidencePack = options.evidencePack;
  if (!evidencePackMatchesSources(evidencePack, draft?.sources)) return rejected("degraded", "evidence-insufficient");
  if (!apiKey || String(process.env.LLM_ENABLED || "true").toLowerCase() === "false") {
    return rejected("disabled", "disabled");
  }
  if (Date.now() < circuitOpenUntil) {
    return rejected("circuit-open", "capacity");
  }
  if (activeRequests >= maxConcurrentRequests) {
    return rejected("capacity-fallback", "capacity");
  }

  activeRequests += 1;
  try {
    const clientScopeKey = llmClientScopeKey(options.clientKey);
    const evidence = evidencePack.entries;
    const requestTimeoutMs = Math.max(250, Math.min(Number(options.timeoutMs) || timeoutMs, timeoutMs));
    const startedAt = Date.now();
    if (requestTimeoutMs < 500 || options.signal?.aborted) {
      return rejected("degraded", "budget");
    }
    const request = buildLlmRequest({
      selectedModel: model,
      query,
      evidence,
      conversationContext: options.conversationContext || "",
      directIntroCitations: validCitations(draft.answer?.introCitations, draft.sources.length),
      directIntro: draft.answer?.intro || "",
      reasoningEffort: llmReasoningEffort,
    });
    const orchestrated = agentOrchestrationEnabled() && evidence.length > 1;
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
          model,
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
        const plain = await postPlainAnswer(requestBody, signal);
        observedUsage = plain.usage;
        parsed = plain.parsed;
      }
      let validated = validateGroundedAnswer(parsed, draft, query, evidencePack);
      consecutiveTimeouts = 0;
      const repairSentences = repairableRejection(validated)
        ? numberRepairSentences(String(parsed?.intro || ""), evidencePack)
        : [];
      let repair = "";
      if (repairSentences.length) {
        repair = await repairNumberLead({
          query,
          draft,
          evidencePack,
          evidence,
          conversationContext: options.conversationContext || "",
          rejectedIntro: String(parsed?.intro || ""),
          sentences: repairSentences,
          clientScopeKey,
          signal,
          remainingMs: requestTimeoutMs - (Date.now() - startedAt),
        });
        if (repair.validated) validated = repair.validated;
      }
      return {
        answer: validated.answer,
        acceptedClaims: validated.acceptedClaims,
        usage_telemetry: telemetryForAttempt(),
        attempt: {
          provider: `${orchestrated ? "openai-agents" : "codex-gateway"}/${model}`,
          status: validated.answer ? "ready" : "degraded",
          reason: validated.rejectionReason || "none",
          ...(validated.rejectionDetail ? { detail: validated.rejectionDetail } : {}),
          ...(repair ? { repair: repair.outcome } : {}),
        },
      };
    } catch (error) {
      if (!observedUsage && error?.usage) observedUsage = error.usage;
      const denial = llmBudgetDenial(error);
      if (denial) {
        return rejected("budget-exhausted", "budget", denial, telemetryForAttempt());
      }
      const locallyTimedOut = error.name === "AbortError"
        && controller.signal.aborted
        && !options.signal?.aborted;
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
          chargeUnknown: providerRequestDispatched,
        });
      }
      clearTimeout(timer);
    }
  } finally {
    activeRequests = Math.max(0, activeRequests - 1);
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
