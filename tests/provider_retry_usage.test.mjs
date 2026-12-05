import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";

function providerResponse(output, usage) {
  return {
    output: [{ type: "message", content: [{ type: "output_text", text: output }] }],
    usage,
  };
}

function mockProvider(t, payloads) {
  const settings = {
    LLM_API_KEY: "fixture-only-key",
    LLM_ENABLED: "true",
    LLM_ORCHESTRATION: "direct",
    LLM_BASE_URL: "https://terrapoint.arle.top/v1",
    LLM_MODEL: "fixture/primary",
    LLM_MODEL_FALLBACKS: "fixture/fallback",
    LLM_REASONING_EFFORT: "low",
    ANSWER_EVIDENCE_LENIENT: "false",
  };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const models = [];
  t.mock.method(https, "request", (_url, _options, receive) => {
    const request = new EventEmitter();
    request.end = (body) => queueMicrotask(() => {
      models.push(JSON.parse(body).model);
      const payload = payloads[models.length - 1];
      const response = new EventEmitter();
      response.statusCode = payload ? 200 : 500;
      response.headers = { "content-type": "application/json" };
      receive(response);
      response.emit("data", Buffer.from(JSON.stringify(payload || {})));
      response.emit("end");
    });
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return models;
}

function evidenceSource(citation, content) {
  return {
    citation,
    url: `https://keskkonnaamet.ee/provider-fixture-${citation}`,
    title: "Metsaandmed",
    organization: "Keskkonnaamet",
    content,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
  };
}

function fixture(sources, intro = "", introCitations = []) {
  const query = "Mis on metsaandmed?";
  return {
    query,
    draft: {
      sources,
      answer: { title: query, intro, introCitations, parts: [], note: "" },
      evidence: { kind: "ranked-search-results", answerable: true },
    },
    evidencePack: buildEvidencePack({ sources, query }),
  };
}

const usageA = { input_tokens: 100, output_tokens: 20, total_tokens: 120 };
const usageB = { input_tokens: 150, output_tokens: 30, total_tokens: 180 };

test("malformed output falls back and includes both requests in usage", async (t) => {
  const text = "Metsaandmed kirjeldavad puistu omadusi.";
  const models = mockProvider(t, [
    providerResponse('{:"private_fixture_marker"}', usageA),
    providerResponse(JSON.stringify({ intro: text, intro_citations: [1], parts: [] }), usageB),
  ]);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?provider_usage_fallback");
  const { query, draft, evidencePack } = fixture([evidenceSource(1, text)]);
  const result = await generateGroundedAnswer(query, draft, { evidencePack, timeoutMs: 20_000 });
  assert.deepEqual(models, ["fixture/primary", "fixture/fallback"]);
  assert.ok(result.answer);
  assert.equal(result.usage_telemetry.status, "actual");
  assert.equal(result.usage_telemetry.requests, 2);
  assert.equal(result.usage_telemetry.total_tokens, 300);
});

test("unknown earlier usage is not reported as a complete token total", async (t) => {
  const text = "Metsaandmed kirjeldavad puistu omadusi.";
  const models = mockProvider(t, [
    providerResponse('{:"private_fixture_marker"}'),
    providerResponse(JSON.stringify({ intro: text, intro_citations: [1], parts: [] }), usageB),
  ]);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?provider_usage_unknown");
  const { query, draft, evidencePack } = fixture([evidenceSource(1, text)]);
  const result = await generateGroundedAnswer(query, draft, { evidencePack, timeoutMs: 20_000 });
  assert.deepEqual(models, ["fixture/primary", "fixture/fallback"]);
  assert.ok(result.answer);
  assert.equal(result.usage_telemetry.status, "unknown");
  assert.equal(result.usage_telemetry.requests, 2);
  assert.equal(result.usage_telemetry.total_tokens, null);
});

test("a source-citation repair includes both requests in usage", async (t) => {
  const firstText = "Metsaandmed kirjeldavad puistu omadusi.";
  const secondText = "Metsaandmed kirjeldavad metsa pindala.";
  const models = mockProvider(t, [
    providerResponse(JSON.stringify({ intro: secondText, intro_citations: [2], parts: [] }), usageA),
    providerResponse(JSON.stringify({ intro: firstText, intro_citations: [1], parts: [] }), usageB),
  ]);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?provider_usage_repair");
  const { query, draft, evidencePack } = fixture([
    evidenceSource(1, firstText),
    evidenceSource(2, secondText),
  ], firstText, [1]);
  const result = await generateGroundedAnswer(query, draft, { evidencePack, timeoutMs: 20_000 });
  assert.deepEqual(models, ["fixture/primary", "fixture/primary"]);
  assert.ok(result.answer);
  assert.equal(result.usage_telemetry.status, "actual");
  assert.equal(result.usage_telemetry.requests, 2);
  assert.equal(result.usage_telemetry.total_tokens, 300);
});

test("a passage reading attempt falls back when the first provider refuses, but not on malformed output", async (t) => {
  const text = "Lagupuit pakub looduslikku elupaika.";
  const answer = providerResponse(JSON.stringify({ intro: text, intro_citations: [1], parts: [], quotes: [] }), usageB);
  const refused = mockProvider(t, [undefined, answer]);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?provider_single_refusal");
  const base = fixture([evidenceSource(1, text)]);
  const draft = { ...base.draft, evidence: { ...base.draft.evidence, generalPassageReading: true } };
  const result = await generateGroundedAnswer(base.query, draft, {
    evidencePack: base.evidencePack,
    singlePassageAttempt: true,
    timeoutMs: 20_000,
  });
  assert.deepEqual(refused, ["fixture/primary", "fixture/fallback"]);
  assert.notEqual(result.attempt.reason, "provider-error");
  assert.equal(result.attempt.provider.endsWith("fixture/fallback"), true);
});

test("a passage reading attempt with malformed output stays a single attempt", async (t) => {
  const text = "Lagupuit pakub looduslikku elupaika.";
  const models = mockProvider(t, [providerResponse('{:"broken"}', usageA), providerResponse("{}", usageB)]);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?provider_single_malformed");
  const base = fixture([evidenceSource(1, text)]);
  const draft = { ...base.draft, evidence: { ...base.draft.evidence, generalPassageReading: true } };
  const result = await generateGroundedAnswer(base.query, draft, {
    evidencePack: base.evidencePack,
    singlePassageAttempt: true,
    timeoutMs: 20_000,
  });
  assert.deepEqual(models, ["fixture/primary"]);
  assert.equal(result.answer, null);
});
