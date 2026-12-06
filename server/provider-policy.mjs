export const LLM_GATEWAY_BASE_URL = "https://terrapoint.arle.top/v1";
export const LLM_GATEWAY_MODEL = "openai-codex/gpt-6.2-astra";

// The gateway answers 503 "no available server" while its own backend is down,
// and no answer can be composed in that state. The operator's Mistral account
// is a second fixed origin, reachable with the same OpenAI-compatible client,
// so a gateway outage cannot silently turn every prose answer off. The list is
// closed on purpose: an env value can only choose between these bases, never
// introduce an arbitrary one.
export const LLM_APPROVED_BASE_URLS = Object.freeze([
  LLM_GATEWAY_BASE_URL,
  "https://api.mistral.ai/v1",
]);

// A deployment can name the models it trusts, in order. The gateway exposes
// several providers, so a spent account on the first model must not turn the
// whole answer path deterministic: the next model answers the same request.
export function resolveLlmModelChain(primary = process.env.LLM_MODEL || LLM_GATEWAY_MODEL, fallbacks = process.env.LLM_MODEL_FALLBACKS) {
  const configured = String(fallbacks || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set([String(primary || "").trim(), ...configured].filter(Boolean))];
}

export function isRetryableLlmProviderFailure(error) {
  const status = Number(error?.status);
  if ([401, 402, 403, 404, 408, 429].includes(status)) return true;
  if (Number.isFinite(status) && status >= 500 && status < 600) return true;
  return /usage_limit_reached|insufficient_credits|model_not_granted|no available server|invalid JSON|return JSON/iu
    .test(String(error?.message || ""));
}

// none omits the field entirely, so a gateway whose model rejects the
// configured level still answers at its own default. The 2026-12-07 Mistral
// reply named only high and none for mistral-medium-latest; low and medium
// are kept for gateways that do support them.
const LLM_REASONING_EFFORTS = new Set(["none", "low", "medium", "high"]);

// A model gateway whose model advertises only some levels must never receive
// another one: mistral-medium-latest answers 400 for low, which rejected every
// primary answer attempt until this clamp. Unlisted hosts keep the value.
const PROVIDER_REASONING_EFFORTS = new Map([["api.mistral.ai", new Set(["none", "high"])]]);

export function reasoningEffortForProvider(effort, baseUrl = process.env.LLM_BASE_URL) {
  let host = "";
  try {
    host = new URL(String(baseUrl || "")).hostname.toLowerCase();
  } catch {
    return effort;
  }
  const supported = PROVIDER_REASONING_EFFORTS.get(host);
  return supported && !supported.has(effort) ? "none" : effort;
}

export function resolveLlmReasoningEffort(value = "none") {
  const effort = String(value ?? "none").trim().toLowerCase();
  if (!LLM_REASONING_EFFORTS.has(effort)) {
    throw new Error("LLM_REASONING_EFFORT must be none, low, medium or high");
  }
  return effort;
}

export function validateLlmProviderUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new Error("LLM_BASE_URL must be a valid approved HTTPS provider URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("LLM_BASE_URL must be credential-free HTTPS without query parameters or fragments");
  }
  const pathname = url.pathname.replace(/\/+$/u, "");
  const approved = `${url.origin}${pathname}`;
  if (url.port || !LLM_APPROVED_BASE_URLS.includes(approved)) {
    throw new Error("LLM_BASE_URL must be an approved model gateway /v1 base");
  }
  return approved;
}
