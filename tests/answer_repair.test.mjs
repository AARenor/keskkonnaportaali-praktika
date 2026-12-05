import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

import { withoutUnrelatedNoticePassages } from "../server/answer_coverage.mjs";
import { isRepairableRejection, repairDirectiveFor } from "../server/answer_repair.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { buildLlmRequest } from "../server/llm_prompt.mjs";

const evidence = [{
  citation: 1,
  title: "Raiemaht",
  url: "https://keskkonnaagentuur.ee/raiemahud",
  content: "Raiemaht oli 12,5 miljonit m³. Metsateatis tuleb esitada Metsaregistris.",
}];

test("an unrelated notice sentence is removed without dropping the grounded answer", () => {
  const draft = {
    answer: {
      intro: "Raiemaht oli 12,5 miljonit m³.",
      introCitations: [1],
      parts: [{
        text: "Raiemaht oli 12,5 miljonit m³. Metsateatis tuleb esitada Metsaregistris.",
        citations: [1],
      }],
    },
  };
  const cleaned = withoutUnrelatedNoticePassages("metsaraie andmed", draft);
  assert.match(cleaned.answer.parts[0].text, /Raiemaht oli/u);
  assert.doesNotMatch(cleaned.answer.parts.map((part) => part.text).join(" "), /Metsateatis/u);
  assert.notEqual(cleaned, draft);
});

test("a notice question keeps its notice filing sentence", () => {
  const draft = {
    answer: {
      intro: "Metsateatis esitatakse kavandatavate raiete kohta.",
      introCitations: [1],
      parts: [{ text: "Metsateatis tuleb esitada Metsaregistris.", citations: [1] }],
    },
  };
  assert.equal(withoutUnrelatedNoticePassages("mis on metsateatis", draft), draft);
});

test("repair directives are fixed, bounded and only for recoverable rejections", () => {
  const intent = repairDirectiveFor("local-rejected", "LLM answer does not answer the requested intent (0/1)");
  assert.match(intent, /subjekti/u);
  assert.ok(intent.length <= 400);
  assert.equal(repairDirectiveFor("local-rejected", "LLM answer exceeds the configured character limit"), "");
  assert.equal(repairDirectiveFor("specific-topic-mismatch", ""), "");
  assert.equal(isRepairableRejection("local-rejected", "LLM introduction has no individually attributable citations"), true);
  assert.equal(isRepairableRejection("evidence-insufficient", ""), false);
});

test("intent and citation repairs put independent claims in their own cited fields", () => {
  for (const reason of [
    "LLM answer does not answer the requested intent",
    "LLM answer does not name the question's subject",
    "LLM introduction has no individually attributable citations",
  ]) {
    const directive = repairDirectiveFor("local-rejected", reason);
    assert.match(directive, /üks\s+väide/iu, reason);
    assert.match(directive, /parts\.citations/u, reason);
  }
});

test("the repair directive reaches the provider prompt without raw model text", () => {
  const directive = repairDirectiveFor("local-rejected", "LLM answer does not answer the requested intent (0/1)");
  const request = buildLlmRequest({
    selectedModel: "gpt-6-luna",
    query: "metsaraie andmed",
    evidence,
    repairDirective: directive,
  });
  const payload = JSON.parse(request.body.input[1].content[0].text);
  assert.equal(payload.repair_directive, directive);
  assert.doesNotMatch(payload.repair_directive, /\(0\/1\)/u);
  const plain = JSON.parse(buildLlmRequest({
    selectedModel: "gpt-6-luna",
    query: "metsaraie andmed",
    evidence,
  }).body.input[1].content[0].text);
  assert.equal(plain.repair_directive, undefined);
});

test("a phrase inside a rejected claim cannot select a repair directive", () => {
  const detail = "LLM answer uses an unreviewed term | claim: does not answer the requested intent";
  assert.equal(repairDirectiveFor("local-rejected", detail), "");
  assert.equal(isRepairableRejection("local-rejected", detail), false);
});

test("the provider instruction names the repair directive field", () => {
  const request = buildLlmRequest({
    selectedModel: "gpt-6-luna",
    query: "metsaraie andmed",
    evidence,
    repairDirective: "Nimeta küsimuse subjekt.",
  });
  assert.match(request.body.input[0].content[0].text, /repair_directive/u);
});

test("unrelated notice wording in the genitive is removed from a mixed answer", () => {
  const draft = {
    answer: {
      intro: "Raiemaht oli 12,5 miljonit m³. Metsateate esitamine toimub Metsaregistri kaudu.",
      introCitations: [1],
      parts: [],
    },
  };
  const cleaned = withoutUnrelatedNoticePassages("Kui palju on raiemaht 2025?", draft);
  assert.match(cleaned.answer.intro, /Raiemaht oli/u);
  assert.doesNotMatch(cleaned.answer.intro, /Metsateate/u);
});

test("a harvest volume question does not inherit notice filing wording", () => {
  const draft = {
    answer: {
      intro: "Raiemaht oli 12,5 miljonit m³. Metsateatis tuleb esitada Metsaregistris.",
      introCitations: [1],
      parts: [],
    },
  };
  const cleaned = withoutUnrelatedNoticePassages("Kui palju on raiemaht 2025?", draft);
  assert.match(cleaned.answer.intro, /Raiemaht oli/u);
  assert.doesNotMatch(cleaned.answer.intro, /Metsateatis/u);
});

test("general passage repairs an uncited introduction once and rejects a still invalid repair", async (t) => {
  const settings = {
    LLM_API_KEY: "test-only", LLM_ENABLED: "true", LLM_ORCHESTRATION: "direct",
    LLM_BASE_URL: "https://terrapoint.arle.top/v1", LLM_MODEL: "fixture/primary",
    LLM_MODEL_FALLBACKS: "fixture/fallback", LLM_REASONING_EFFORT: "low",
  };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  let requests = [];
  let payloads = [];
  t.mock.method(https, "request", (_url, _options, receive) => {
    const request = new EventEmitter();
    request.end = (body) => queueMicrotask(() => {
      requests.push(JSON.parse(body));
      const response = new EventEmitter();
      response.statusCode = 200;
      response.headers = { "content-type": "application/json" };
      receive(response);
      response.emit("data", Buffer.from(JSON.stringify({
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(payloads[requests.length - 1]) }] }],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      })));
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
  const { generateGroundedAnswer } = await import("../server/llm.mjs?single_passage_repair");
  const query = "Mis on metsaandmed?";
  const text = "Metsaandmed kirjeldavad puistu omadusi.";
  const second = "Vee kvaliteeti mõõdetakse jõgedes.";
  const sources = [text, second].map((content, index) => ({
    citation: index + 1, url: `https://keskkonnaamet.ee/provider-fixture-${index + 1}`,
    title: "Metsaandmed", organization: "Keskkonnaamet", content,
    evidencePolicy: "claim-specific", _answerEvidenceEligible: true,
  }));
  const evidencePack = buildEvidencePack({ sources, query });
  const draft = { sources, answer: { title: query, intro: text, introCitations: [1], parts: [], note: "" },
    evidence: { kind: "ranked-search-results", answerable: true, generalPassageReading: true } };
  const uncited = { intro: text, intro_citations: [2], parts: [] };
  for (const validRepair of [true, false]) {
    requests = [];
    payloads = [uncited, validRepair ? { ...uncited, intro_citations: [1] } : uncited];
    const result = await generateGroundedAnswer(query, draft, {
      evidencePack, timeoutMs: 20_000, singlePassageAttempt: true, clientKey: String(validRepair),
    });
    assert.equal(requests.length, 2, JSON.stringify(result));
    assert.equal(requests[0].model, "fixture/primary");
    assert.equal(requests[1].model, "fixture/primary");
    if (validRepair) {
      assert.equal(result.attempt.status, "ready");
      assert.equal(result.answer.intro, text);
      assert.deepEqual(result.answer.introCitations, [1]);
    } else {
      assert.equal(result.answer, null);
      assert.equal(result.attempt.status, "degraded");
      assert.match(result.attempt.detail, /introduction has no individually attributable citations/u);
    }
  }
});
