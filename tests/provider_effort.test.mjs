import assert from "node:assert/strict";
import test from "node:test";
import {
  reasoningEffortForProvider,
  resolveLlmReasoningEffort,
} from "../server/provider-policy.mjs";
import { buildLlmRequest } from "../server/llm_prompt.mjs";

const evidence = [{
  citation: 1,
  title: "Metsateatis",
  url: "https://www.keskkonnaamet.ee/metsateatis",
  content: "Metsateatis esitatakse Metsaregistris.",
}];

function requestBody(effort, baseUrl) {
  const previous = process.env.LLM_BASE_URL;
  process.env.LLM_BASE_URL = baseUrl;
  try {
    return buildLlmRequest({
      selectedModel: "mistral-medium-latest",
      query: "Mis on metsateatis?",
      evidence,
      reasoningEffort: effort,
    }).body;
  } finally {
    if (previous === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = previous;
  }
}

test("an absent effort means the provider default, and a known set is accepted", () => {
  assert.equal(resolveLlmReasoningEffort(undefined), "none");
  assert.equal(resolveLlmReasoningEffort(null), "none");
  for (const supported of ["none", "low", "medium", "high"]) {
    assert.equal(resolveLlmReasoningEffort(supported), supported);
  }
  assert.throws(() => resolveLlmReasoningEffort("xhigh"), /none, low, medium or high/u);
  assert.throws(() => resolveLlmReasoningEffort(""), /none, low, medium or high/u);
});

test("a gateway that advertises only some levels never receives another", () => {
  assert.equal(reasoningEffortForProvider("low", "https://api.mistral.ai/v1"), "none");
  assert.equal(reasoningEffortForProvider("medium", "https://api.mistral.ai/v1"), "none");
  assert.equal(reasoningEffortForProvider("high", "https://api.mistral.ai/v1"), "high");
  assert.equal(reasoningEffortForProvider("none", "https://api.mistral.ai/v1"), "none");
  assert.equal(reasoningEffortForProvider("low", "https://terrapoint.arle.top/v1"), "low");
  assert.equal(reasoningEffortForProvider("low", "not a url"), "low");
});

test("the answer request body carries the clamped level", () => {
  assert.equal(requestBody("low", "https://api.mistral.ai/v1").reasoning, undefined);
  assert.equal(requestBody("high", "https://api.mistral.ai/v1").reasoning.effort, "high");
  assert.equal(requestBody("low", "https://terrapoint.arle.top/v1").reasoning.effort, "low");
  assert.equal(requestBody(undefined, "https://terrapoint.arle.top/v1").reasoning, undefined);
});
