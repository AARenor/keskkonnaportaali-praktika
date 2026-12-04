import { jsonrepair } from "jsonrepair";

export function parseLlmJson(content) {
  const clean = String(content || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const first = clean.indexOf("{");
  const last = clean.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("LLM did not return JSON");
  const candidate = clean.slice(first, last + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    try {
      return JSON.parse(jsonrepair(candidate));
    } catch {
      // The parser's own error may quote provider text and does not have the
      // stable classification used by the bounded model fallback chain.
      throw new Error("LLM response returned invalid JSON");
    }
  }
}
