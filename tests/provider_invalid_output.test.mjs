import assert from "node:assert/strict";
import test from "node:test";
import { parseLlmJson } from "../server/llm_response_parser.mjs";
import { isRetryableLlmProviderFailure } from "../server/provider-policy.mjs";

test("unrecoverable model JSON is a retryable invalid output without response text", () => {
  for (const output of ['{:"private_fixture_marker"}', "{\"intro\": "]) {
    assert.throws(() => parseLlmJson(output), (error) => {
      assert.match(error.message, /invalid JSON|return JSON/iu);
      assert.doesNotMatch(error.message, /private_fixture_marker/u);
      assert.equal(isRetryableLlmProviderFailure(error), true);
      return true;
    });
  }
});

test("repairable model JSON is still parsed", () => {
  assert.deepEqual(parseLlmJson('```json\n{"intro":"Mets",}\n```'), { intro: "Mets" });
});
