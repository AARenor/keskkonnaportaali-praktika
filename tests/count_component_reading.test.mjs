import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { selectCountedComponentReading } from "../server/counted_component_reading.mjs";
import { openSourcePermission } from "../server/open_question_alignment.mjs";
import { guidanceEvidenceAppliesToQuery } from "../server/source_applicability.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const QUERY = "Mitu metsakahjustust registreeriti 2024. aastal? Mitu neist põhjustas torm?";
const TEXT = "2024. aastal registreeriti 120 metsakahjustust, sealhulgas 30 tormikahjustust.";

function source(content, { allowed = true } = {}) {
  const url = "https://keskkonnaamet.ee/metsandus/valimi-kokkuvote";
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url, finalUrl: url, observedAt, contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: allowed ? "allowed" : "disallowed", origin: new URL(url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "test fixture permission" }, html: `<main><p>${content}</p></main>`,
  });
  return {
    id: "valimi-kokkuvote", title: "Metsakahjustuste ülevaade", content, summary: content,
    url, organization: "Keskkonnaamet", sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function runReader(content, query = QUERY, allowed = true, modelOff = false) {
  const document = source(content, { allowed });
  const items = [document];
  let modelCalls = 0;
  let verdict;
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: 1, items, evidenceCandidates: items }, useCache: false,
    deadlineAt: Date.now() + 30_000, recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (actualQuery, draft, { evidencePack }) => {
      if (modelOff) return { answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } };
      modelCalls += 1;
      verdict = validateGroundedAnswer({ intro: TEXT, intro_citations: [1], parts: [] }, draft, actualQuery, evidencePack);
      return { ...verdict, attempt: { status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
    },
  });
  return { response, verdict, modelCalls };
}

test("an explicit count and named component reach the ordinary cited model answer", async () => {
  const document = source(TEXT);
  assert.ok(openSourcePermission(document, Date.now()), "source permission");
  assert.ok(guidanceEvidenceAppliesToQuery(document, QUERY, { now: Date.now() }), "source scope");
  assert.ok(selectCountedComponentReading(QUERY, [document]), "the permitted source must satisfy the counted relation");
  const { response } = await runReader(TEXT);
  assert.notEqual(response.answer.eyebrow, "Vastust ei leitud");
  assert.equal(response.answer.intro, TEXT);
  assert.ok(response.answer.introCitations.length);
  assert.ok(response.sources.some((item) => item.url === "https://keskkonnaamet.ee/metsandus/valimi-kokkuvote"));
});

test("a recent historical reporting year reaches the cited answer", async () => {
  const query = QUERY.replace("2024", "2025");
  const content = TEXT.replace("2024", "2025");
  const { response } = await runReader(content, query);
  assert.equal(response.answer.intro, content);
  assert.ok(response.answer.introCitations.length);
});

test("a report year does not turn previous-year counts into observations for that year", async () => {
  const content = "2024. aasta aruandes korrati eelmise aasta arve: 120 metsakahjustust, sealhulgas 30 tormikahjustust.";
  assert.equal(selectCountedComponentReading(QUERY, [source(content)]), null);
  const { response } = await runReader(content, QUERY, true, true);
  const text = [response.answer.intro, ...response.answer.parts.map((part) => part.text)].join(" ");
  assert.doesNotMatch(text, /\b(?:120|30)\b/u);
});

test("counted components require explicit source association and the requested year", () => {
  for (const content of [
    "2024. aastal registreeriti 120 metsakahjustust ja 30 tormikahjustust.",
    "2024. aastal registreeriti 30 tormikahjustust, sealhulgas 120 metsakahjustust.",
    "2023. aastal registreeriti 120 metsakahjustust, sealhulgas 30 tormikahjustust.",
    "2024. aastal registreeriti 120 metsakahjustust, sealhulgas 30 põdrakahjustust.",
  ]) {
    assert.equal(selectCountedComponentReading(QUERY, [source(content)]), null, content);
  }
  assert.equal(selectCountedComponentReading(QUERY, [source(TEXT, { allowed: false })]), null);
  assert.equal(selectCountedComponentReading("Mitu metsakahjustust registreeriti 2024. aastal kaitsealal? Mitu neist põhjustas torm?", [source(TEXT)]), null);
  assert.equal(selectCountedComponentReading("Mitu metsakahjustust registreeriti Eestis 2024. aastal? Mitu neist põhjustas torm?", [source(TEXT)]), null);
  const recent = source(TEXT.replace("2024", "2025"));
  const currentYear = String(new Date().getUTCFullYear());
  assert.equal(selectCountedComponentReading(QUERY.replace("2024", currentYear), [source(TEXT.replace("2024", currentYear))]), null);
  assert.equal(selectCountedComponentReading(QUERY.replace("2024", "2025 ja 2024"), [recent]), null);
  assert.equal(selectCountedComponentReading(QUERY.replace("registreeriti", "viimati registreeriti").replace("2024", "2025"), [recent]), null);
});
