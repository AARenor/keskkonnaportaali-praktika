import assert from "node:assert/strict";
import test from "node:test";
import { Runner, Usage } from "@openai/agents";
import {
  ScriptedModel,
  assistantMessage,
  functionCall,
  modelError,
} from "@openai/agents/testing";
import { resolveLlmReasoningEffort } from "../server/provider-policy.mjs";
import {
  GROUNDED_AGENT_OUTPUT,
  agentOrchestrationEnabled,
  createBoundedOpenAiFetch,
  createGroundedOpenAiClient,
  createGroundedSearchAgents,
  runAgentWithUsage,
  runGroundedSearchOrchestration,
} from "../server/agent-orchestrator.mjs";
import {
  createRollingLlmBudget,
  estimatedInputTokensFromBytes,
  estimatedLlmBudgetUsage,
  llmBudgetDenial,
  settleLlmReservation,
} from "../server/llm-budget.mjs";
import { createUsageAccumulator } from "../server/llm_usage.mjs";

function response(output, outputTokens) {
  return {
    output,
    usage: new Usage({
      requests: 1,
      inputTokens: 50,
      outputTokens,
      totalTokens: 50 + outputTokens,
    }),
  };
}

test("Agents SDK manager owns the answer and exposes one mandatory composite review tool", () => {
  const { manager } = createGroundedSearchAgents({
    model: "openai-codex/gpt-6-luna",
    reasoningEffort: "low",
    systemInstructions: "Kasuta ainult evidence'i.",
  });

  assert.deepEqual(manager.tools.map((tool) => tool.name), ["review_evidence"]);
  assert.equal(manager.modelSettings.toolChoice, "review_evidence");
  assert.equal(manager.modelSettings.parallelToolCalls, false);
  assert.equal(manager.modelSettings.store, false);
  assert.equal(manager.modelSettings.maxTokens, undefined);
});

test("agent orchestration is the default but retains an explicit direct escape hatch", () => {
  assert.equal(agentOrchestrationEnabled(undefined), true);
  assert.equal(agentOrchestrationEnabled("agents"), true);
  assert.equal(agentOrchestrationEnabled("direct"), false);
});

test("SDK rejects unsupported reasoning configuration before provider dispatch or budget reservation", async () => {
  let dispatched = 0;
  let reservations = 0;
  for (const reasoningEffort of ["minimal", "xhigh", "max", "unknown", "", 0]) {
    await assert.rejects(runGroundedSearchOrchestration({
      apiKey: "test-only-gateway-bearer",
      baseUrl: "https://terrapoint.arle.top/v1",
      model: "openai-codex/gpt-6-luna",
      reasoningEffort,
      userInput: "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend",
      reserveProviderRequest: () => { reservations += 1; },
      requestJsonImpl: async () => {
        dispatched += 1;
        throw new Error("Invalid reasoning configuration must not dispatch");
      },
    }), /LLM_REASONING_EFFORT must be none, low, medium or high/u);
  }
  assert.equal(dispatched, 0);
  assert.equal(reservations, 0);
  for (const supported of ["none", "low", "medium", "high"]) {
    assert.equal(resolveLlmReasoningEffort(supported), supported);
  }
  // An absent value is the same as none, so an operator cannot write an effort by accident.
  assert.equal(resolveLlmReasoningEffort(undefined), "none");
  assert.equal(resolveLlmReasoningEffort(null), "none");
});

test("the SDK runner must call both review specialists before the manager can answer", async () => {
  const expected = {
    intro: "Otsene vastus.",
    intro_citations: [1],
    parts: [],
  };
  const model = new ScriptedModel([
    [functionCall(
      "review_evidence",
      {},
      { callId: "review-call" },
    )],
    [assistantMessage("Allikas [1] on otsene tõend.")],
    [assistantMessage("Allikas [1] on sisemiselt kooskõlaline.")],
    [assistantMessage(JSON.stringify(expected))],
  ]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({
    reasoningEffort: "low",
    systemInstructions: "Kasuta ainult evidence'i.",
    runner,
    reviewInput,
  });

  const result = await runner.run(
    manager,
    reviewInput,
    { maxTurns: 2 },
  );

  assert.deepEqual(result.finalOutput, expected);
  assert.equal(model.calls.length, 4);
  assert.equal(model.calls[0].request.modelSettings.toolChoice, "review_evidence");
  assert.deepEqual(model.calls[0].request.tools.map((tool) => tool.name), ["review_evidence"]);
  assert.equal(model.calls[1].request.tools.length, 0);
  assert.equal(model.calls[2].request.tools.length, 0);
  assert.equal(model.calls[3].request.modelSettings.toolChoice, undefined);
  assert.equal(model.calls[3].request.tools.length, 0);
  model.assertComplete();
});

test("application boundary rejects a manager answer if the provider skips the forced review tool", async () => {
  const model = new ScriptedModel([[assistantMessage(JSON.stringify({
    intro: "Näiliselt valmis vastus.",
    intro_citations: [1],
    parts: [],
  }))]]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput });
  let observed;

  await assert.rejects(runAgentWithUsage({
    runner,
    manager,
    userInput: reviewInput,
    onUsage: (usage) => { observed = usage; },
  }), /without the mandatory evidence review/u);
  assert.equal(observed.requests, 1);
  model.assertComplete();
});

test("manager output schema rejects unknown fields and invalid citations", () => {
  const valid = {
    intro: "Otsene vastus.",
    intro_citations: [1],
    parts: [{ text: "Selgitus.", citations: [2] }],
  };
  assert.equal(GROUNDED_AGENT_OUTPUT.safeParse(valid).success, true);
  assert.equal(GROUNDED_AGENT_OUTPUT.safeParse({ ...valid, intro_citations: [0] }).success, false);
  assert.equal(GROUNDED_AGENT_OUTPUT.safeParse({ ...valid, extra: true }).success, false);
});

test("explicit RunContext aggregates manager and both specialist model calls", async () => {
  const expected = {
    intro: "Otsene vastus.",
    intro_citations: [1],
    parts: [],
  };
  const model = new ScriptedModel([
    response([functionCall(
      "review_evidence",
      {},
      { callId: "review-call" },
    )], 100),
    response([assistantMessage("Allikas [1] on otsene tõend.")], 200),
    response([assistantMessage("Arv ja aasta on allikas [1] kooskõlas.")], 300),
    response([assistantMessage(JSON.stringify(expected))], 500),
  ]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput, reasoningEffort: "medium" });
  let observed;

  const result = await runAgentWithUsage({
    runner,
    manager,
    userInput: reviewInput,
    onUsage: (usage) => {
      observed = usage;
    },
  });

  assert.deepEqual(result.output, expected);
  assert.deepEqual(result.usage, {
    requests: 4,
    inputTokens: 200,
    outputTokens: 1_100,
    totalTokens: 1_300,
  });
  assert.deepEqual(observed, result.usage);
  model.assertComplete();
});

test("an abort after completed manager and specialist responses still charges their usage", async () => {
  const abort = new Error("client disconnected");
  abort.name = "AbortError";
  const model = new ScriptedModel([
    response([functionCall(
      "review_evidence",
      {},
      { callId: "review-call" },
    )], 120),
    response([assistantMessage("Allikas [1] on otsene tõend.")], 180),
    modelError(abort),
  ]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput });
  const budget = createRollingLlmBudget({ requestBudget: 6, tokenBudget: 30_000 });
  const reservation = budget.reserve(estimatedLlmBudgetUsage({ orchestrated: true }));
  let observed;

  await assert.rejects(
    runAgentWithUsage({
      runner,
      manager,
      userInput: reviewInput,
      onUsage: (usage) => {
        observed = usage;
      },
    }),
    (error) => error?.name === "ToolCallError" && /client disconnected/u.test(error.message),
  );

  assert.deepEqual(observed, {
    requests: 2,
    inputTokens: 100,
    outputTokens: 300,
    totalTokens: 400,
  });
  assert.equal(settleLlmReservation(reservation, observed), true);
  assert.equal(budget.snapshot().requests, 2);
  assert.equal(budget.snapshot().tokens, 400);
  assert.equal(
    budget.reserve(estimatedLlmBudgetUsage({ orchestrated: true })).reason,
    "request-budget-exhausted",
  );
});

test("an aborted scripted run does not pretend that the real provider transport dispatched", async () => {
  const model = new ScriptedModel([]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput });
  const controller = new AbortController();
  controller.abort();
  const budget = createRollingLlmBudget({ requestBudget: 12, tokenBudget: 30_000 });
  const reservation = budget.reserve(estimatedLlmBudgetUsage({ orchestrated: true }));
  let observed;
  let dispatched = false;

  await assert.rejects(runAgentWithUsage({
    runner,
    manager,
    userInput: reviewInput,
    signal: controller.signal,
    onUsage: (usage) => {
      observed = usage;
    },
    onDispatch: () => {
      dispatched = true;
    },
  }));

  assert.deepEqual(observed, {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
  });
  assert.equal(dispatched, false);
  assert.equal(settleLlmReservation(reservation, observed, { chargeUnknown: dispatched }), true);
  assert.equal(budget.snapshot().requests, 0);
  assert.equal(budget.snapshot().tokens, 0);
});

test("Agents transport rejects redirects, bounds bodies and charges total provider usage", async () => {
  const budget = createRollingLlmBudget({ requestBudget: 10, tokenBudget: 100_000 });
  let calls = 0;
  let observedInit;
  let observedProviderUsage;
  const boundedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async (_url, init) => {
      calls += 1;
      observedInit = init;
      return new Response(JSON.stringify({
        id: "response-1",
        usage: {
          input_tokens: 90,
          input_tokens_details: { cached_tokens: 20 },
          output_tokens: 10,
          output_tokens_details: { reasoning_tokens: 4 },
          total_tokens: 100,
        },
      }), {
        status: 200,
        headers: { "content-type": "application/json", "x-request-id": "req-safe" },
      });
    },
    onProviderUsage: (usage) => {
      observedProviderUsage = usage;
    },
    reserveProviderRequest: (usage) => budget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
  });
  const response = await boundedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    redirect: "follow",
    body: JSON.stringify({ max_output_tokens: 100, input: "bounded" }),
  });
  assert.equal(calls, 1);
  assert.equal(observedInit.redirect, "error");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-request-id"), "req-safe");
  assert.equal((await response.json()).id, "response-1");
  assert.deepEqual(observedProviderUsage, {
    requests: 1,
    tokens: 100,
    totalTokens: 100,
    inputTokens: 90,
    cachedInputTokens: 20,
    outputTokens: 10,
    reasoningTokens: 4,
  });
  assert.equal(budget.snapshot().requests, 1);
  assert.equal(budget.snapshot().tokens, 100);
  for (const destination of [
    "https://attacker.invalid/collect",
    "https://terrapoint.arle.top/v1",
    "https://terrapoint.arle.top/v1/collect",
    "https://terrapoint.arle.top/v1/responses/collect",
    "https://terrapoint.arle.top/v1/chat/completions",
    "https://terrapoint.arle.top/v1/responses?target=other",
    "https://terrapoint.arle.top/v1/responses#fragment",
    "https://user:secret@terrapoint.arle.top/v1/responses",
    "https://terrapoint.arle.top:444/v1/responses",
    "https://terrapoint.arle.top/v1/%72esponses",
  ]) {
    await assert.rejects(
      boundedFetch(destination, {
        method: "POST",
        headers: { Authorization: "Bearer test-only" },
        body: "{}",
      }),
      /approved model provider path/u,
    );
  }
  assert.equal(calls, 1);

  const client = createGroundedOpenAiClient({
    apiKey: "test-key",
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => new Response("{}", { status: 503 }),
  });
  assert.equal(client.maxRetries, 0);
  assert.equal(client.baseURL, "https://terrapoint.arle.top/v1");
});
test("aborted dispatched transport remains unknown until its response settles", async () => {
  const usage = createUsageAccumulator();
  let dispatchCount = 0;
  let finishSecond;
  const boundedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => {
      dispatchCount += 1;
      if (dispatchCount === 2) {
        return new Promise((resolve) => {
          finishSecond = resolve;
        });
      }
      return new Response(JSON.stringify({
        usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
      }), { status: 200 });
    },
    onDispatch: () => usage.markDispatched(),
    onProviderUsage: (sample) => usage.add(sample),
  });
  const endpoint = "https://terrapoint.arle.top/v1/responses";
  const first = await boundedFetch(endpoint, { method: "POST", body: "{}" });
  await first.json();
  assert.equal(usage.status(), "actual");
  assert.deepEqual(usage.snapshot(), {
    requests: 1,
    tokens: 50,
    totalTokens: 50,
    inputTokens: 40,
    outputTokens: 10,
  });

  const controller = new AbortController();
  const pending = boundedFetch(endpoint, {
    method: "POST",
    body: "{}",
    signal: controller.signal,
  });
  assert.equal(typeof finishSecond, "function");
  controller.abort();
  assert.equal(usage.status(), "unknown");
  assert.deepEqual(usage.snapshot(), { requests: 2 });

  finishSecond(new Response(JSON.stringify({
    usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
  }), { status: 200 }));
  const second = await pending;
  await second.json();
  assert.equal(usage.status(), "actual");
  assert.deepEqual(usage.snapshot(), {
    requests: 2,
    tokens: 100,
    totalTokens: 100,
    inputTokens: 80,
    outputTokens: 20,
  });
});

test("Agents default transport pins provider origin, credentials and byte limits", async () => {
  const calls = [];
  const boundedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    maximumRequestBytes: 512,
    maximumResponseBytes: 1_024,
    requestJsonImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        status: 200,
        body: JSON.stringify({
          id: "safe-response",
          usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 },
        }),
        headers: { "content-type": "application/json" },
      };
    },
  });
  const requestBody = JSON.stringify({ model: "openai-codex/gpt-6-luna", input: "mets" });
  const response = await boundedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-only",
      "Content-Type": "application/json",
      Host: "attacker.invalid",
    },
    body: requestBody,
  });

  assert.equal((await response.json()).id, "safe-response");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://terrapoint.arle.top/v1/responses");
  assert.deepEqual([...calls[0].options.approvedOrigins], ["https://terrapoint.arle.top"]);
  assert.equal(calls[0].options.body, requestBody);
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-only");
  assert.equal(calls[0].options.maximumRequestBytes, 512);
  assert.equal(calls[0].options.maximumBytes, 1_024);

  await assert.rejects(boundedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "GET",
    body: "{}",
  }), /only POST/u);
  assert.equal(calls.length, 1);
  await assert.rejects(boundedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    body: "x".repeat(513),
  }), /request body is too large/u);
  assert.equal(calls.length, 1);
});

test("Agents transport denies before dispatch and fully charges unknown oversized responses", async () => {
  let deniedCalls = 0;
  const deniedBudget = createRollingLlmBudget({ requestBudget: 10, tokenBudget: 1_000 });
  const deniedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => {
      deniedCalls += 1;
      return new Response("{}");
    },
    reserveProviderRequest: (usage) => deniedBudget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
  });
  await assert.rejects(deniedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    body: JSON.stringify({ max_output_tokens: 4_000 }),
  }), (error) => error?.code === "LLM_BUDGET_EXHAUSTED");
  assert.equal(deniedCalls, 0);

  const chargedBudget = createRollingLlmBudget({ requestBudget: 10, tokenBudget: 100_000 });
  let canceled = false;
  const oversizedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    maximumResponseBytes: 8,
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("123456"));
        controller.enqueue(new TextEncoder().encode("789"));
      },
      cancel() {
        canceled = true;
      },
    })),
    reserveProviderRequest: (usage) => chargedBudget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
  });
  const body = JSON.stringify({ max_output_tokens: 100 });
  await assert.rejects(oversizedFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    body,
  }), /too large/u);
  assert.equal(canceled, true);
  assert.equal(chargedBudget.snapshot().requests, 1);
  assert.equal(
    chargedBudget.snapshot().tokens,
    estimatedInputTokensFromBytes(Buffer.byteLength(body, "utf8")) + 100 + 512,
  );

  let declaredCanceled = false;
  const declaredFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    maximumResponseBytes: 8,
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("ok"));
      },
      cancel() {
        declaredCanceled = true;
      },
    }), { headers: { "content-length": "99" } }),
  });
  await assert.rejects(declaredFetch("https://terrapoint.arle.top/v1/responses", {
    method: "POST",
    body: "{}",
  }), /too large/u);
  assert.equal(declaredCanceled, true);
});

test("wrapped OpenAI connection errors preserve pre-dispatch budget denial", async () => {
  let calls = 0;
  const client = createGroundedOpenAiClient({
    apiKey: "test-key",
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => {
      calls += 1;
      return new Response("{}");
    },
    reserveProviderRequest: () => ({
      ok: false,
      reason: "token-budget-exhausted",
    }),
  });
  await assert.rejects(
    client.responses.create({ model: "openai-codex/gpt-6-luna", input: "bounded" }),
    (error) => {
      assert.equal(llmBudgetDenial(error), "token-budget-exhausted");
      return true;
    },
  );
  assert.equal(calls, 0);
});

test("Agents transport full-charges output-only or zero-total usage after dispatch", async () => {
  for (const usage of [
    { output_tokens: 10 },
    { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  ]) {
    const budget = createRollingLlmBudget({ requestBudget: 10, tokenBudget: 100_000 });
    const body = JSON.stringify({ max_output_tokens: 100 });
    const boundedFetch = createBoundedOpenAiFetch({
      baseUrl: "https://terrapoint.arle.top/v1",
      fetchImpl: async () => new Response(JSON.stringify({ usage }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
      reserveProviderRequest: (requestUsage) => budget.reserve(requestUsage),
      settleProviderRequest: (reservation, observed, options) => (
        settleLlmReservation(reservation, observed, options)
      ),
    });
    await boundedFetch("https://terrapoint.arle.top/v1/responses", {
      method: "POST",
      body,
    });
    assert.equal(budget.snapshot().requests, 1);
    assert.equal(
      budget.snapshot().tokens,
      estimatedInputTokensFromBytes(Buffer.byteLength(body, "utf8")) + 100 + 512,
    );
  }
});

test("large natural-language agent requests fit the client budget and settle to provider usage", async () => {
  const budget = createRollingLlmBudget({ requestBudget: 4, tokenBudget: 120_000 });
  let calls = 0;
  const boundedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => {
      calls += 1;
      return new Response(JSON.stringify({ usage: { total_tokens: 10_000 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
    reserveProviderRequest: (usage) => budget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
  });
  for (const targetBytes of [38_792, 37_077, 75_478, 37_139]) {
    const empty = JSON.stringify({ max_output_tokens: 4_000, input: "" });
    const body = JSON.stringify({
      max_output_tokens: 4_000,
      input: "x".repeat(targetBytes - Buffer.byteLength(empty, "utf8")),
    });
    assert.equal(Buffer.byteLength(body, "utf8"), targetBytes);
    await boundedFetch("https://terrapoint.arle.top/v1/responses", { method: "POST", body });
  }
  assert.equal(calls, 4);
  assert.equal(budget.snapshot().requests, 4);
  assert.equal(budget.snapshot().tokens, 40_000);
});

test("token-dense agent requests are denied by the byte-level upper bound before dispatch", async () => {
  assert.equal(estimatedInputTokensFromBytes(300_000), 300_000);
  const budget = createRollingLlmBudget({ requestBudget: 4, tokenBudget: 70_000 });
  let calls = 0;
  const boundedFetch = createBoundedOpenAiFetch({
    baseUrl: "https://terrapoint.arle.top/v1",
    fetchImpl: async () => {
      calls += 1;
      return new Response("{}");
    },
    reserveProviderRequest: (usage) => budget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
  });
  const body = JSON.stringify({ max_output_tokens: 4_000, input: "x".repeat(70_000) });
  await assert.rejects(
    boundedFetch("https://terrapoint.arle.top/v1/responses", { method: "POST", body }),
    (error) => error?.code === "LLM_BUDGET_EXHAUSTED",
  );
  assert.equal(calls, 0);
});

test("structured-output validation failure preserves all completed provider usage", async () => {
  const model = new ScriptedModel([
    response([functionCall(
      "review_evidence",
      {},
      { callId: "review-call" },
    )], 110),
    response([assistantMessage("Allikas [1] on otsene tõend.")], 210),
    response([assistantMessage("Allikas [1] on kooskõlaline.")], 310),
    response([assistantMessage('{"intro":"puudulik"}')], 410),
  ]);
  const runner = new Runner({
    modelProvider: { getModel: () => model },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput });
  let observed;

  await assert.rejects(runAgentWithUsage({
    runner,
    manager,
    userInput: reviewInput,
    onUsage: (usage) => {
      observed = usage;
    },
  }));

  assert.deepEqual(observed, {
    requests: 4,
    inputTokens: 200,
    outputTokens: 1_040,
    totalTokens: 1_240,
  });
});

test("an empty model response is retried once and a repeated empty response surfaces the generation error", async () => {
  // Full review-evidence flow, but the final manager turn returns no usable
  // output on the first run, then the grounded answer on retry.
  const expected = {
    intro: "Otsene vastus.",
    intro_citations: [1],
    parts: [],
  };
  // NOTE: attempts 1 and 2 share one ScriptedModel, so tool call IDs must
  // stay unique across attempts or the SDK rejects the repeated
  // review_evidence call as unknown. Keep a per-test counter.
  let reviewCallId = 0;
  const reviewCall = () => [functionCall(
    "review_evidence",
    {},
    { callId: `review-call-${(reviewCallId += 1)}` },
  )];
  const specialist = (text) => [assistantMessage(text)];
  const recovering = new ScriptedModel([
    reviewCall(),
    specialist("Allikas [1] on otsene tõend."),
    specialist("Allikas [1] on kooskõlaline."),
    [assistantMessage("{}")],
    reviewCall(),
    [assistantMessage(JSON.stringify(expected))],
  ]);
  const runner = new Runner({
    modelProvider: { getModel: () => recovering },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reviewInput = "KÜSIMUS: test\nEVIDENCE [1]: ametlik tõend";
  const { manager } = createGroundedSearchAgents({ runner, reviewInput });
  let observed;
  const recovered = await runAgentWithUsage({
    runner,
    manager,
    userInput: reviewInput,
    onUsage: (usage) => {
      observed = usage;
    },
  });
  assert.deepEqual(recovered.output, expected);
  assert.equal(observed.requests, 6);
  recovering.assertComplete();

  // Empty output remains a generation failure; the caller maps it to bounded
  // private attempt metadata and serves the deterministic evidence draft.
  // The provider's raw error is neither public prose nor persisted telemetry.
  // The first attempt uses both specialists. The retry repeats manager turns
  // but reuses that review result, so it adds no specialist requests.
  const failing = new ScriptedModel([
    reviewCall(),
    specialist("Allikas [1] on otsene tõend."),
    specialist("Allikas [1] on kooskõlaline."),
    [assistantMessage("{}")],
    reviewCall(),
    [assistantMessage("{}")],
  ]);
  const failingRunner = new Runner({
    modelProvider: { getModel: () => failing },
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const { manager: failingManager } = createGroundedSearchAgents({
    runner: failingRunner,
    reviewInput,
  });
  await assert.rejects(runAgentWithUsage({
    runner: failingRunner,
    manager: failingManager,
    userInput: reviewInput,
  }), /failed to generate a response/u);
  failing.assertComplete();
  assert.equal(failing.calls.length, 6);
});

test("the real SDK Responses transport preserves the Codex selector, tool review and strict output", async () => {
  const expected = {
    intro: "Metsaandmed on allikas [1].",
    intro_citations: [1],
    parts: [],
  };
  const userInput = JSON.stringify({
    question: "Mis on metsaandmed?",
    evidence: [{ citation: 1, content: "Metsaandmed kirjeldavad metsa." }],
  });
  const calls = [];
  const budget = createRollingLlmBudget({ requestBudget: 10, tokenBudget: 100_000 });
  const result = await runGroundedSearchOrchestration({
    apiKey: "test-only-gateway-bearer",
    baseUrl: "https://terrapoint.arle.top/v1",
    model: "openai-codex/gpt-6-luna",
    reasoningEffort: "low",
    systemInstructions: "Kasuta ainult evidence'i ja tagasta nõutud JSON.",
    userInput,
    timeoutMs: 1_000,
    reserveProviderRequest: (usage) => budget.reserve(usage),
    settleProviderRequest: (reservation, usage, options) => settleLlmReservation(reservation, usage, options),
    requestJsonImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ url, options, body });
      const turn = calls.length;
      const output = turn === 1
        ? [{
          id: "fc_review",
          type: "function_call",
          status: "completed",
          call_id: "review-call",
          name: "review_evidence",
          arguments: "{}",
        }]
        : [{
          id: `msg_${turn}`,
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{
            type: "output_text",
            text: turn === 4 ? JSON.stringify(expected) : "Allikas [1] toetab küsimust.",
            annotations: [],
          }],
        }];
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: `resp_${turn}`,
          object: "response",
          model: body.model,
          status: "completed",
          output,
          usage: { input_tokens: 90, output_tokens: 10, total_tokens: 100 },
        }),
      };
    },
  });

  assert.deepEqual(result.output, expected);
  assert.equal(calls.length, 4);
  for (const { url, options, body } of calls) {
    assert.equal(url, "https://terrapoint.arle.top/v1/responses");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer test-only-gateway-bearer");
    assert.equal(body.model, "openai-codex/gpt-6-luna");
    assert.equal(body.store, false);
    assert.equal(body.stream, false);
    assert.equal(body.reasoning.effort, "low");
    assert.equal(body.previous_response_id, undefined);
  }
  assert.deepEqual(calls[0].body.tool_choice, { type: "function", name: "review_evidence" });
  assert.equal(calls[0].body.tools[0].strict, true);
  assert.equal(calls[0].body.text.format.type, "json_schema");
  assert.equal(calls[0].body.text.format.strict, true);
  assert.equal(calls[1].body.input[0].content, userInput);
  assert.equal(calls[2].body.input[0].content, userInput);
  const reviewOutput = calls[3].body.input.find((item) => item.type === "function_call_output");
  assert.equal(reviewOutput.call_id, "review-call");
  assert.deepEqual(JSON.parse(reviewOutput.output), {
    relevance: "Allikas [1] toetab küsimust.",
    consistency: "Allikas [1] toetab küsimust.",
  });
  assert.equal(budget.snapshot().requests, 4);
  assert.equal(budget.snapshot().tokens, 400);
});
