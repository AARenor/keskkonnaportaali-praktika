import assert from "node:assert/strict";
import test from "node:test";
import { answerReviewEnabled, parseAnswerReviewVerdict } from "../server/llm.mjs";

test("a review verdict is parsed from plain JSON text", () => {
  assert.deepEqual(parseAnswerReviewVerdict('{"verdict":"ok","reason":"vastus vastab küsimusele"}'), {
    verdict: "ok",
    reason: "vastus vastab küsimusele",
  });
  assert.equal(parseAnswerReviewVerdict('{"verdict":"off_topic","reason":"seened"}').verdict, "off_topic");
  assert.equal(parseAnswerReviewVerdict({ verdict: "unsupported", reason: "" }).verdict, "unsupported");
});

test("an unknown, malformed or empty verdict never withdraws an answer", () => {
  assert.equal(parseAnswerReviewVerdict(""), null);
  assert.equal(parseAnswerReviewVerdict("ei ole json"), null);
  assert.equal(parseAnswerReviewVerdict('{"verdict":"maybe"}'), null);
  // The shared repair parser tolerates trailing prose; the first verdict wins.
  assert.equal(parseAnswerReviewVerdict('{"verdict":"ok"} trailing')?.verdict, "ok");
  assert.equal(parseAnswerReviewVerdict(["ok"]), null);
  assert.equal(parseAnswerReviewVerdict(null), null);
});

test("the reviewer can be switched off, and is inert without a provider key", () => {
  assert.equal(answerReviewEnabled("false"), false);
  assert.equal(answerReviewEnabled("FALSE"), false);
  // The test process has no LLM_API_KEY, so no review call can start.
  assert.equal(answerReviewEnabled("true"), false);
});
