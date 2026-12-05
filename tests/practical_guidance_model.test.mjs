import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const QUESTION = "Miks jälgida kooreüraskit tormimurrus?";
const NEW_CLAIM = "Tormimurdu tasub jälgida, sest värskes tormimurrus sigib kooreürask langenud kuuskedel ja levib sealt kasvavatele kuuskedele.";
const COMPLEMENT_ID = "synthetic-complementary-guidance";
const GUIDE = officialServiceCatalogueDocuments().find(({ id }) => id === "bark-beetle-guidance");
const FILTERS = { source: "official", category: "", year: null, sort: "relevance" };

function complementarySource(directive = "all", content = NEW_CLAIM) {
  const url = "https://keskkonnaamet.ee/naidis-metsakaitse";
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 2_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    html: `<meta name="robots" content="${directive}">`,
    headerInstances: [],
  });
  return {
    id: COMPLEMENT_ID, url, title: "Metsakaitse näidis", summary: "", content,
    organization: "Keskkonnaamet", type: "Sisuleht", sourceTier: "official",
    retrieval: "approved-page-hydration", evidencePolicy: "versioned", _answerEvidenceEligible: true,
    _evidenceVersion: hash, _evidenceStatusAt: observedAt, _contentHash: hash,
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
    freshness: { maxAgeMs: 60_000 },
  };
}

async function runGuidanceJob(items, generateAnswer, question = QUESTION) {
  const listing = {
    status: "ready", total: items.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: FILTERS,
    items, evidenceCandidates: items,
  };
  const events = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters: FILTERS },
    clientKey: "synthetic-guidance", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options, useCache: false, recordSearch: async () => undefined, generateAnswer,
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 6_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return events.at(-1).result;
}

function proposal(generated) {
  return {
    answer: generated.answer,
    acceptedClaims: generated.acceptedClaims,
    attempt: {
      provider: "synthetic-provider",
      status: generated.answer ? "ready" : "degraded",
      reason: generated.rejectionReason || "none",
      detail: generated.rejectionDetail,
    },
  };
}

test("a complementary ranked passage lets partial guidance publish a newly grounded model claim", async () => {
  const fallback = await runGuidanceJob([GUIDE], () => assert.fail("the guide alone does not answer why"));
  assert.equal(fallback.answer.eyebrow, "Osaline vastus");
  const source = complementarySource();
  const enriched = await runGuidanceJob([GUIDE, source], async (query, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ id }) => id === COMPLEMENT_ID)?.citation;
    assert.equal(query, QUESTION);
    assert.ok(evidencePack.entries.some((entry) => entry.citation === citation && entry.content.includes(NEW_CLAIM)));
    assert.ok(evidencePack.serializedChars <= 36_000);
    return proposal(validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [{ text: NEW_CLAIM, citations: [citation] }],
    }, draft, query, evidencePack));
  });
  assert.equal(enriched.answer.eyebrow, "AI koondvastus", JSON.stringify(enriched.answerAttempt));
  assert.equal(enriched.answer.intro, fallback.answer.intro);
  const newPart = enriched.answer.parts.find(({ text }) => text === NEW_CLAIM);
  assert.ok(newPart);
  assert.equal(newPart.citations.length, 1);
  const witness = enriched.sources.find(({ citation }) => citation === newPart.citations[0]);
  assert.equal(witness?.url, source.url);
  assert.ok(witness.evidenceExcerpt.includes(NEW_CLAIM));
  assert.doesNotMatch(enriched.clarification, /kuuse roll sigimises/u);
  assert.match(enriched.clarification, /arvukuse kasv pärast tormikahjustust/u);
});

test("a supported new detail does not clear unrelated missing guidance", async () => {
  const baseline = await runGuidanceJob([GUIDE], () => assert.fail("no complementary passage"));
  const detail = "Tormimurdu tasub jälgida, sest kooreürask kahjustab tormimurrus kuuse koort ja puitu.";
  const enriched = await runGuidanceJob([GUIDE, complementarySource("all", detail)], async (query, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ id }) => id === COMPLEMENT_ID)?.citation;
    return proposal(validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [{ text: detail, citations: [citation] }],
    }, draft, query, evidencePack));
  });
  assert.equal(enriched.answer.eyebrow, "AI koondvastus", JSON.stringify(enriched.answerAttempt));
  assert.ok(enriched.answer.parts.some(({ text }) => text === detail));
  assert.equal(enriched.clarification, baseline.clarification);
});

test("a second official source restating the covered storm risk does not earn AI credit", async () => {
  const question = "Miks tasub pärast tormi kuuse-kooreüraskit jälgida?";
  const original = officialServiceCatalogueDocuments().find(({ id }) => id === "portal-et-teemad-mets-kuuse-kooreurask-3b2882");
  const paraphrase = "Pärast tormi võib kuuse-kooreüraski arvukus suureneda kahjustatud metsas.";
  const additional = "Värskes tormikahjustusega kuuses saab kuuse-kooreürask sigida.";
  const source = complementarySource("all", `${paraphrase} ${additional}`);
  const baseline = await runGuidanceJob([original], () => proposal({ answer: null, acceptedClaims: [], rejectionReason: "provider-error" }), question);
  assert.equal(baseline.answer.eyebrow, "Osaline vastus");
  assert.match(baseline.clarification, /kuuse roll sigimises/u);
  let accepted = false;
  const repeated = await runGuidanceJob([original, source], async (query, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ id }) => id === COMPLEMENT_ID)?.citation;
    assert.ok(evidencePack.entries.some((entry) => entry.citation === citation && entry.content.includes(additional)));
    const result = validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [{ text: paraphrase, citations: [citation] }],
    }, draft, query, evidencePack);
    accepted = result.acceptedClaims.length > 0 && result.answer?.parts.some(({ text }) => text === paraphrase);
    return proposal(result);
  }, question);
  assert.equal(accepted, true, JSON.stringify(repeated.answerAttempt));
  assert.equal(repeated.answerAttempt.reason, "no-new-contribution");
  assert.deepEqual(repeated.answer, baseline.answer);
  assert.deepEqual(repeated.sources, baseline.sources);
  assert.equal(repeated.clarification, baseline.clarification);
});

test("registry definitions cannot clear a request for what to do when a record is absent", async () => {
  const question = "Kust leian metsatüki inventeerimisandmed ja mida teha, kui andmeid pole?";
  const registry = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-register-workflow");
  const baseline = await runGuidanceJob([registry], () => assert.fail("lookup does not prove a remedy"), question);
  assert.equal(baseline.answer.eyebrow, "Osaline vastus");
  assert.match(baseline.clarification, /inventeerimisandm/iu);
  assert.doesNotMatch(baseline.clarification, /tell/iu);
  const action = "Kui metsa inventeerimisandmed puuduvad, telli inventuur metsakorraldustööde tegevusloaga ettevõtjalt.";
  const source = complementarySource("all", action);
  const completed = await runGuidanceJob([registry, source], async (query, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ id }) => id === COMPLEMENT_ID)?.citation;
    return proposal(validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [{ text: action, citations: [citation] }],
    }, draft, query, evidencePack));
  }, question);
  assert.equal(completed.answer.eyebrow, "AI koondvastus", JSON.stringify(completed.answerAttempt));
  assert.equal(completed.answer.intro, baseline.answer.intro);
  assert.equal(completed.clarification, null);
  const part = completed.answer.parts.find(({ text }) => text === action);
  assert.ok(part);
  const witness = completed.sources.find(({ citation }) => citation === part.citations[0]);
  assert.equal(witness?.url, source.url);
  assert.ok(witness.evidenceExcerpt.includes(action));
  const repeated = await runGuidanceJob([registry, source], async (query, draft, { evidencePack }) => {
    const accepted = validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [],
    }, draft, query, evidencePack);
    assert.ok(accepted.answer, accepted.rejectionDetail);
    return proposal(accepted);
  }, question);
  assert.equal(repeated.answerAttempt.reason, "no-new-contribution");
  assert.deepEqual(repeated.answer, baseline.answer);
  assert.deepEqual(repeated.sources, baseline.sources);
  assert.equal(repeated.clarification, baseline.clarification);
});

test("a negative instruction cannot tell the owner where to order missing inventory", async () => {
  const question = "Kust leian metsatüki inventeerimisandmed ja mida teha, kui andmeid pole?";
  const registry = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-register-workflow");
  const notAnAction = "Kui metsa inventeerimisandmed puuduvad, ei pea inventuuri tegevusloaga ettevõtjalt tellima.";
  const result = await runGuidanceJob([registry, complementarySource("all", notAnAction)], async (query, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ id }) => id === COMPLEMENT_ID)?.citation;
    return proposal(validateGroundedAnswer({
      intro: draft.answer.intro,
      intro_citations: draft.answer.introCitations,
      parts: [{ text: notAnAction, citations: [citation] }],
    }, draft, query, evidencePack));
  }, question);
  assert.ok(result.answer.parts.some(({ text }) => text === notAnAction));
  assert.match(result.clarification, /inventeerimisandm/iu);
  assert.doesNotMatch(result.clarification, /tell/iu);
});

test("missing, withdrawn or refused completion leaves the same visible deterministic partial", async () => {
  const noDispatch = () => assert.fail("no complementary witnessed answer should dispatch");
  const baseline = await runGuidanceJob([GUIDE], noDispatch);
  const withheld = await runGuidanceJob([GUIDE, complementarySource("nosnippet")], noDispatch);
  const irrelevant = await runGuidanceJob([GUIDE, complementarySource("all", "Kuuse-kooreüraski seire tulemused on avaldatud Keskkonnaportaalis.")], noDispatch);
  let calls = 0;
  const refused = await runGuidanceJob([GUIDE, complementarySource()], async () => {
    calls += 1;
    return proposal({ answer: null, acceptedClaims: [], rejectionReason: "provider-error" });
  });
  assert.equal(calls, 1);
  assert.equal(baseline.answer.eyebrow, "Osaline vastus");
  for (const result of [withheld, irrelevant, refused]) {
    assert.deepEqual(result.answer, baseline.answer);
    assert.deepEqual(result.sources, baseline.sources);
    assert.equal(result.clarification, baseline.clarification);
  }
});
