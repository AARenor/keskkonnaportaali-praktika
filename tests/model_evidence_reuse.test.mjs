import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { LLM_GATEWAY_BASE_URL } from "../server/provider-policy.mjs";
import { smiStructuredDocument } from "../server/smi-tables.mjs";
import { observeSourcePolicy } from "../server/source_policy.mjs";

const QUERY = "Mis on metsaandmed?";
const UNREVIEWED = "Metsaandmed kirjeldavad puistu omadusi, sealhulgas katselist hõbemustri tunnust.";
const REVIEWED = "Metsaandmed kirjeldavad puistu omadusi.";
const STRUCTURED = "Metsaandmete näidistabel sisaldab 37 püsiproovitükki.";
const SYNTHETIC_TAIL = " Näidisandmed pärinevad selleks koostatud proovimõõdistustest.";

function hydratedArticle(citation, lead, rightsReview = null) {
  const content = lead + SYNTHETIC_TAIL;
  const url = `https://keskkonnaamet.ee/naidis-metsaandme-allikas-${citation}`;
  const html = `<meta name="robots" content="max-snippet:700"><main><p>${content}</p></main>`;
  const checkedAt = new Date(Date.now() - 1_000).toISOString();
  const digest = (text) => createHash("sha256").update(text).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt: checkedAt,
    contentKind: "fetched-html",
    bodyHash: digest(html),
    artifactHash: digest(content),
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt },
    html,
    headerInstances: [],
    rightsReview,
  });
  return {
    ...publicSearchItem({
      id: citation,
      canonical_url: url,
      title: "Metsaandmete näidis",
      organization: "Keskkonnaamet",
      source_key: "official-page-hydration",
      source_tier: "official",
      content,
      summary: lead,
      content_hash: policy.artifactHash,
      fetched_at: checkedAt,
      metadata: { hydrated: true, source_kind: "official-page-hydration", source_policy: policy },
    }, true),
    citation,
  };
}

function interceptProvider(t) {
  const settings = { LLM_API_KEY: "fixture", LLM_ENABLED: "true", LLM_ORCHESTRATION: "direct", LLM_BASE_URL: LLM_GATEWAY_BASE_URL };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const requests = [];
  t.mock.method(https, "request", (url, options, deliver) => {
    const request = new EventEmitter();
    request.end = (body) => {
      requests.push({ url: url.toString(), method: options.method, body: JSON.parse(body) });
      queueMicrotask(() => {
        const response = new EventEmitter();
        response.statusCode = 200;
        response.headers = { "content-type": "application/json" };
        deliver(response);
        response.emit("data", JSON.stringify({
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
            intro: REVIEWED, intro_citations: [2], parts: [],
          }) }] }],
        }));
        response.emit("end");
      });
    };
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return requests;
}

test("the default pack sends reviewed prose and structured data, not unreviewed hydrated prose", async (t) => {
  const requests = interceptProvider(t);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?model_evidence_reuse");
  const unreviewed = hydratedArticle(1, UNREVIEWED);
  const reviewed = hydratedArticle(2, REVIEWED, { status: "reviewed", reference: "Synthetic prose fixture reuse grant" });
  const structured = {
    ...smiStructuredDocument({ id: "synthetic-table", title: "Metsaandmete näidistabel", content: STRUCTURED, topics: [] }),
    citation: 3,
  };
  const sources = [unreviewed, reviewed, structured];
  assert.equal(unreviewed._sourcePolicy.contentKind, "fetched-html");
  assert.equal(unreviewed._sourcePolicy.rightsReview.status, "unreviewed");
  assert.equal(unreviewed._sourcePolicy.use.answerEvidence, true);
  assert.equal(unreviewed._answerEvidenceEligible, true);
  assert.ok(unreviewed.content.includes(UNREVIEWED));
  assert.equal(reviewed._sourcePolicy.rightsReview.status, "reviewed");

  const evidencePack = buildEvidencePack({ sources, query: QUERY });
  assert.ok(evidencePack.entries.find(({ citation }) => citation === 1)?.content.includes(UNREVIEWED),
    "the local default pack still holds directive-permitted text");
  for (const [intro, introCitations, expectedLead] of [
    [UNREVIEWED, [1, 2], undefined],
    [UNREVIEWED, [2, 99], undefined],
    [UNREVIEWED, [], undefined],
    [UNREVIEWED, [2], undefined],
    [REVIEWED, [2], REVIEWED],
  ]) {
    const draft = {
      sources,
      answer: { title: QUERY, intro, introCitations, parts: [{ text: UNREVIEWED }], note: UNREVIEWED },
      evidence: { kind: "ranked-search-results", answerable: true },
    };
    const before = requests.length;
    await generateGroundedAnswer(QUERY, draft, { evidencePack, timeoutMs: 5_000 });

    assert.ok(requests.length > before, "the mock must intercept a real provider request");
    for (const { url, method, body } of requests.slice(before)) {
      assert.equal(url, `${LLM_GATEWAY_BASE_URL}/responses`);
      assert.equal(method, "POST");
      const { evidence, outputContract } = JSON.parse(body.input.find(({ role }) => role === "user").content[0].text);
      assert.deepEqual(evidence.map(({ citation }) => citation), [2, 3]);
      assert.ok(evidence[0].content.includes(REVIEWED));
      assert.ok(evidence[1].content.includes(STRUCTURED));
      assert.equal(outputContract.draft_lead?.text, expectedLead);
      if (expectedLead) assert.deepEqual(outputContract.draft_lead.source_citations, [2]);
      assert.doesNotMatch(JSON.stringify(body), /hõbemustri tunnust/u);
    }
  }
});

test("an unreviewed required witness stops dispatch instead of weakening the pack", async (t) => {
  const requests = interceptProvider(t);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?model_evidence_required_reuse");
  const unreviewed = hydratedArticle(1, UNREVIEWED);
  const reviewed = hydratedArticle(2, REVIEWED, { status: "reviewed", reference: "Synthetic prose fixture reuse grant" });
  const sources = [unreviewed, reviewed];
  const evidencePack = buildEvidencePack({
    sources,
    query: QUERY,
    plan: {
      requiredRoles: ["source-quotation"],
      roleWitnesses: { "source-quotation": { documentId: unreviewed.id, passages: [UNREVIEWED] } },
    },
  });
  assert.equal(evidencePack.complete, true);
  assert.deepEqual(evidencePack.roleWitnesses["source-quotation"]?.passages, [UNREVIEWED]);
  const result = await generateGroundedAnswer(QUERY, {
    sources,
    answer: { title: QUERY, intro: REVIEWED, introCitations: [2], parts: [] },
    evidence: { kind: "ranked-search-results", answerable: true },
  }, { evidencePack, timeoutMs: 5_000 });

  assert.equal(result.attempt.reason, "evidence-insufficient");
  assert.deepEqual(requests, []);
});
