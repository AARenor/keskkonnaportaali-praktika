import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { acceptedClaim, deliveredOutcome } from "../server/delivered-outcome.mjs";
import { buildEvidencePack, selectOrdinaryOpenEvidence, selectReviewedDescriptionEvidence } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { splitTextPassages } from "../server/search_evidence.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const records = reviewedCatalogueCorpusRecords();
const question = "Kuidas üraski seireks lõhna abil putukaid püütakse?";
const trap = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünises olevasse kogumiskasti.";
const counting = "Nii saavad seirajad üle lugeda püünisesse jäänud putukad.";
const supported = "Lõhna peale kohale lennanud kooreüraskid püütakse kinni püünise kogumiskastis. Nii saavad seirajad üle lugeda püünisesse jäänud putukad.";

function retainedArticle(id) {
  const at = records.findIndex(({ metadata }) => metadata.catalogue_id === id);
  assert.notEqual(at, -1, id);
  return publicSearchItem({ ...records[at], id: at + 1 }, true);
}

function fetchedCopy(article, { content = article.content, directive = "max-snippet:700", scope } = {}) {
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: article.url, finalUrl: article.url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(article.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="${directive}">`, headerInstances: [],
  });
  return {
    ...article, content, summary: "", answer: "", evidenceExcerpt: "",
    sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 },
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
    ...(scope === undefined ? {} : { evidenceScope: scope }),
  };
}

const article = fetchedCopy(retainedArticle("portal-et-teemad-mets-kuuse-kooreurask-3b2882"));
const distractors = [
  retainedArticle("report-et-pollu-ja-metsalindude-arvukusindeksid-c73d5f"),
  retainedArticle("forest-area"),
];

async function run(questionText, documents, intro, citationOverride, provider, citedUrl = article.url) {
  const ranked = rankPublicSearchCandidates(questionText, documents, { filters });
  const listing = {
    total: ranked.length, totalRelation: "eq", page: 1, pageSize: 12,
    items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36), appliedFilters: filters,
  };
  let calls = 0;
  let pack;
  let validation;
  let startingDraft;
  const result = await searchEnvironmentLive(questionText, {
    deadlineAt: Date.now() + 8_000, searchResults: listing, useCache: false, retainRequest: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (modelQuery, draft, options) => {
      calls += 1;
      const { evidencePack } = options;
      startingDraft = { answer: draft.answer, evidence: { ...draft.evidence, sourceEvidencePack: undefined } };
      pack = evidencePack;
      if (provider) return provider(modelQuery, draft, options);
      if (!intro) return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
      const citation = citationOverride ?? draft.sources.find(({ url }) => url === citedUrl)?.citation;
      validation = validateGroundedAnswer({ intro, intro_citations: [citation], parts: [] }, draft, modelQuery, evidencePack);
      return { ...validation, attempt: { provider: "offline-fixture", status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" } };
    },
  });
  return { result, calls, pack, validation, listing, startingDraft };
}

test("a weak typed plan sends adjacent permitted article passages to one validated model attempt", async () => {
  const { result, calls, pack, validation, listing } = await run(question, [article, ...distractors], supported);
  assert.equal(calls, 1, JSON.stringify(result.answerAttempt));
  const entry = pack.entries.find(({ url }) => url === article.url);
  assert.ok(entry?.content.includes(trap));
  assert.ok(entry.content.includes(counting), entry.content);
  assert.ok(entry.content.length <= 700);
  assert.ok(pack.entries.length <= 3);
  assert.equal(validation?.answer?.intro, supported, validation?.rejectionDetail);
  assert.equal(result.answer.intro, supported, JSON.stringify(result.answerAttempt));
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, article.url);
  assert.ok(listing.evidenceCandidates.some(({ url }) => url === article.url));
});

test("a differently worded ordinary question receives the same complete local context", async () => {
  const query = "Mida saavad seirajad teha püünisesse sattunud kooreüraskitega?";
  const { calls, pack } = await run(query, [article, ...distractors]);
  assert.equal(calls, 1);
  const entry = pack.entries.find(({ url }) => url === article.url);
  assert.ok(entry?.content.includes(trap));
  assert.ok(entry.content.includes(counting));
});

const growthMethod = officialServiceCatalogueDocuments().find(({ id }) => id === "increment-method");
const growthFlowQuery = "Kuidas liiguvad mudelpuude andmed alalistele ja ajutistele proovitükkidele?";
const growthFlow = "Mõlemad lähtuvad mudelpuude andmetest, liiguvad alalistele proovitükkidele ja sealt juhumetsa meetodiga ajutistele proovitükkidele; tulemuseks on kogujuurdekasvu hinnang hektari kohta aastas.";
const growthProposal = {
  intro: "Mudelpuude andmed liiguvad alalistele proovitükkidele ja sealt juhumetsa meetodiga ajutistele proovitükkidele.",
  intro_citations: [1],
  parts: [],
};

function growthReading(query = growthFlowQuery) {
  const sources = [{ ...growthMethod, citation: 1 }];
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query: growthFlowQuery, plan: { kind: "general-passage-reading" } });
  return { draft, pack };
}

test("the general reader keeps the answer-bearing clause of a complete source sentence", () => {
  const { draft, pack } = growthReading();
  assert.equal(pack.entries[0]?.url, growthMethod.url);
  assert.ok(pack.entries[0].content.includes(growthFlow), pack.entries[0].content);
  assert.ok(pack.entries[0].content.length <= 700);
  const validation = validateGroundedAnswer(growthProposal, draft, growthFlowQuery, pack);
  assert.equal(validation.answer?.intro, growthProposal.intro, validation.rejectionDetail);
  assert.deepEqual(validation.answer?.introCitations, [1]);
});

test("a grounded method sentence still cannot answer another forest measurement question", () => {
  const query = "Kuidas valitakse metsainventuuris juhuslikud mõõtmiskohad?";
  const { draft, pack } = growthReading(query);
  assert.ok(pack.entries[0]?.content.includes(growthFlow));
  const validation = validateGroundedAnswer(growthProposal, draft, query, pack);
  assert.equal(validation.answer, null);
  assert.deepEqual(validation.acceptedClaims, []);
  assert.match(validation.rejectionDetail, /does not answer the requested intent/u);
});

test("a second official article answers a different natural question with a locally checked claim", async () => {
  const bird = fetchedCopy(distractors[0]);
  const query = "Kuidas seostub metsalindude arvukuse kahanemine metsamajandamisega?";
  const claim = "Metsalindude arvukuse kahanemine on tõenäoliselt põhjustatud intensiivsemast metsamajandamisest viimastel dekaadidel.";
  const { result, calls, pack, validation, startingDraft } = await run(query, [bird, article, distractors[1]], claim, undefined, undefined, bird.url);
  assert.equal(calls, 1);
  assert.ok(pack.entries.some((entry) => entry.url === bird.url && entry.content.includes(claim)), JSON.stringify({ startingDraft, answer: result.answer, attempt: result.answerAttempt, entries: pack.entries }));
  assert.equal(validation?.answer?.intro, claim, validation?.rejectionDetail);
  assert.equal(result.answer.intro, claim);
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, bird.url);
});

test("an unrecognized question opener can read the retained article without inventing an answer", async () => {
  const bird = fetchedCopy(distractors[0]);
  const query = "Millised asjaolud mõjutavad metsalindude arvukust?";
  const { result, calls, pack, startingDraft } = await run(query, [bird, article, distractors[1]]);
  assert.equal(calls, 1);
  assert.equal(startingDraft?.evidence.generalPassageReading, true);
  assert.ok(pack.entries.some(({ url, content }) => url === bird.url && content.includes("intensiivsemast metsamajandamisest")));
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("a why question prefers a source cause over a conditional mitigation recommendation", () => {
  const query = "Miks on kuuse-kooreürask oluline kuusekahjur?";
  const advice = fetchedCopy(article, { content: "Üraski kahjustusi aitab vähendada kui hoiad oma metsa korras." });
  const guide = fetchedCopy(retainedArticle("bark-beetle-guidance"));
  const adviceOnly = selectOrdinaryOpenEvidence(query, [advice]);
  assert.notEqual(adviceOnly?.exact, true);
  const selected = selectOrdinaryOpenEvidence(query, [advice, guide]);
  assert.equal(selected?.document.url, guide.url);
  assert.equal(selected?.exact, true);
  assert.match(selected.text, /toitub koore niineosast/u);
  assert.match(selected.text, /põhjustab sellega kuuskede kuivamist/u);
});

test("a failed first exact extract does not hide a later publishable source cause", async () => {
  const query = "Miks on kuuse-kooreürask oluline kuusekahjur?";
  const guide = fetchedCopy(retainedArticle("bark-beetle-guidance"));
  const items = [article, guide];
  assert.equal(selectOrdinaryOpenEvidence(query, items)?.document.url, article.url);
  const listing = { total: items.length, page: 1, pageSize: 12, items, evidenceCandidates: items, appliedFilters: filters };
  const draft = await createPortalDraft(query, { searchResults: listing, deadlineAt: Date.now() + 8_000 });
  assert.deepEqual(draft.answer.introCitations, [2]);
  assert.equal(draft.sources[0]?.url, article.url);
  assert.equal(draft.sources[1]?.url, guide.url);
  let calls = 0;
  const result = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 8_000, searchResults: listing, useCache: false, retainRequest: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => {
      calls += 1;
      return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
    },
  });
  assert.ok(calls <= 1);
  assert.equal(result.answer.eyebrow, "Allikapõhine vastus");
  assert.match(result.answer.intro, /toitub koore niineosast/u);
  assert.match(result.answer.intro, /põhjustab sellega kuuskede kuivamist/u);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, guide.url);
});

async function runAnswerJob(query, sources, generateAnswer) {
  const listing = {
    status: "ready", total: sources.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items: sources, evidenceCandidates: sources,
  };
  const events = [];
  const job = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "offline-dominance", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }), generateAnswer,
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 8_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return events.at(-1).result;
}

const dryingRateQuestion = "Kui kiiresti saab metsamaa kuivada?";
const unavailableModel = async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } });

test("a drying rate question keeps relevant listings without citing a different process", async () => {
  const catalogue = officialServiceCatalogueDocuments();
  const report = catalogue.find(({ id }) => id === "forest-condition-review");
  const sources = rankPublicSearchCandidates(dryingRateQuestion, catalogue, { filters }).slice(0, 12);
  const result = await runAnswerJob(dryingRateQuestion, sources, unavailableModel);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
  assert.deepEqual(result.answer.parts, []);
  assert.ok(result.searchResults.items.some(({ url }) => url === report.url));
});

test("a drying rate question keeps a cited qualitative rate with its condition", async () => {
  const support = "Metsamaa võib tuulise ilmaga kuivada kiiresti.";
  const report = retainedArticle("forest-condition-review");
  // Use a full retained body so this offline reader fixture cannot refresh a
  // very short synthetic extract from the publisher instead.
  const source = fetchedCopy(report, { content: `${support}\n${report.summary}` });
  const result = await runAnswerJob(dryingRateQuestion, [source], unavailableModel);
  assert.equal(result.answer.intro, support);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources.find(({ citation }) => citation === 1)?.url, source.url);
});

test("a real job keeps the sourced explanation when the model keeps only its introductory sentence", async () => {
  const query = "Miks on kuuse-kooreürask oluline kuusekahjur?";
  const guide = fetchedCopy(retainedArticle("bark-beetle-guidance"));
  const baseline = await runAnswerJob(query, [guide], async () => ({
    answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" },
  }));
  let verdict;
  const result = await runAnswerJob(query, [guide], async (modelQuery, draft, { evidencePack }) => {
    const [subset] = splitTextPassages(draft.answer.intro);
    verdict = validateGroundedAnswer({
      intro: subset, intro_citations: draft.answer.introCitations,
      parts: [{ text: "Metsas lendavad helendavad elevandid.", citations: draft.answer.introCitations }],
    }, draft, modelQuery, evidencePack);
    return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
  });
  assert.ok(verdict?.answer, verdict?.rejectionDetail);
  assert.equal(verdict.acceptedClaims.length, 1);
  assert.deepEqual(verdict.answer.parts, []);
  assert.ok(result.answer.intro === baseline.answer.intro, "the checked explanation must not be replaced by its introductory subset");
  assert.equal(result.answer.eyebrow, baseline.answer.eyebrow);
  assert.deepEqual(result.answer.introCitations, baseline.answer.introCitations);
  assert.equal(result.sources[0]?.url, guide.url);
  assert.notEqual(result.answer.eyebrow, "AI koondvastus");
  assert.equal(result.answerAttempt?.reason, "no-new-contribution");
});

test("a real job still publishes a concise, independently supported relation", async () => {
  const query = "Mida näitab metsa ökoloogiline seisund?";
  const source = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-condition-review");
  const claim = "Selle lähenemise puhul näitab metsa ökoloogiline seisund puistu looduslikkust.";
  let verdict;
  const result = await runAnswerJob(query, [source], async (modelQuery, draft, { evidencePack }) => {
    verdict = validateGroundedAnswer({ intro: claim, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
    return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
  });
  assert.ok(verdict?.answer, verdict?.rejectionDetail);
  assert.equal(result.answer.intro, claim);
  assert.equal(result.answer.eyebrow, "AI koondvastus");
  assert.equal(result.sources[0]?.url, source.url);
});

test("the winner guard leaves an exact source subset that retains the causal relation", async () => {
  const query = "Miks on kuuse-kooreürask oluline kuusekahjur?";
  const guide = fetchedCopy(retainedArticle("bark-beetle-guidance"));
  const listing = { total: 1, page: 1, pageSize: 12, items: [guide], evidenceCandidates: [guide], appliedFilters: filters };
  const draft = await createPortalDraft(query, { searchResults: listing, deadlineAt: Date.now() + 8_000 });
  const baseline = await runAnswerJob(query, [guide], async () => ({
    answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" },
  }));
  const [, relation] = splitTextPassages(baseline.answer.intro);
  assert.ok(relation);
  const pack = draft.evidence.sourceEvidencePack;
  const outcome = deliveredOutcome({
    deterministicResponse: baseline,
    publishedResponse: { ...baseline, answer: { ...baseline.answer, intro: relation } },
    acceptedClaims: [acceptedClaim(relation, [1], pack)],
    attempt: { provider: "offline-fixture", status: "ready", reason: "none" },
    publishedBindings: { 1: pack.bindings[1] }, deterministicBindings: { 1: pack.bindings[1] },
  });
  assert.ok(outcome.response.answer.intro === relation, "an independently supported explanation should remain concise");
});

test("the winner guard does not treat a different source binding as the same witness", async () => {
  const query = "Miks on kuuse-kooreürask oluline kuusekahjur?";
  const guide = fetchedCopy(retainedArticle("bark-beetle-guidance"));
  const other = fetchedCopy({ ...guide, id: "other-witness", url: "https://keskkonnaamet.ee/naidis-metsakaitse" });
  const listing = { total: 1, page: 1, pageSize: 12, items: [guide], evidenceCandidates: [guide], appliedFilters: filters };
  const draft = await createPortalDraft(query, { searchResults: listing, deadlineAt: Date.now() + 8_000 });
  const baseline = await runAnswerJob(query, [guide], async () => ({
    answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" },
  }));
  const [subset] = splitTextPassages(baseline.answer.intro);
  const sources = [{ ...guide, citation: 1 }, { ...other, citation: 2 }];
  const pack = buildEvidencePack({ sources, query, plan: { kind: "general-passage-reading" } });
  assert.ok(pack.entries.find(({ citation }) => citation === 2)?.content.includes(subset));
  const claim = acceptedClaim(subset, [2], pack);
  assert.ok(claim);
  const outcome = deliveredOutcome({
    deterministicResponse: baseline,
    publishedResponse: { ...baseline, sources: [{ ...other, citation: 1 }], answer: { ...baseline.answer, intro: subset } },
    acceptedClaims: [claim], attempt: { provider: "offline-fixture", status: "ready", reason: "none" },
    publishedBindings: { 1: pack.bindings[2] }, deterministicBindings: { 1: draft.evidence.sourceEvidencePack.bindings[1] },
  });
  assert.ok(outcome.response.answer.intro === subset, "different source versions must not be conflated");
  assert.equal(outcome.response.sources[0]?.url, other.url);
});

test("a real job retains a genuinely new, independently cited supported claim", async () => {
  const query = "Miks jälgida kooreüraskit tormimurrus?";
  const guidance = officialServiceCatalogueDocuments().find(({ id }) => id === "bark-beetle-guidance");
  const claim = "Tormimurdu tasub jälgida, sest värskes tormimurrus sigib kooreürask langenud kuuskedel ja levib sealt kasvavatele kuuskedele.";
  const extra = fetchedCopy({ ...article, id: "synthetic-complementary-guidance", url: "https://keskkonnaamet.ee/naidis-metsakaitse" }, {
    content: claim, directive: "all",
  });
  let verdict;
  const result = await runAnswerJob(query, [guidance, extra], async (modelQuery, draft, { evidencePack }) => {
    const citation = draft.sources.find(({ url }) => url === extra.url)?.citation;
    verdict = validateGroundedAnswer({
      intro: draft.answer.intro, intro_citations: draft.answer.introCitations,
      parts: [{ text: claim, citations: [citation] }],
    }, draft, modelQuery, evidencePack);
    return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
  });
  assert.ok(verdict?.answer, verdict?.rejectionDetail);
  assert.ok(result.answer.parts.some(({ text }) => text === claim));
  assert.equal(result.answer.eyebrow, "AI koondvastus");
  assert.equal(result.sources.find(({ citation }) => result.answer.parts[0].citations.includes(citation))?.url, extra.url);
});

test("a practical protection question keeps its checked, scoped advice", async () => {
  const query = "Kuidas saab metsauuenduses vähendada sõraliste kahju noortele puudele?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-31");
  const { result } = await run(query, [guide]);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.intro, /metsamajandamisalaste kaitsemeetmetega/u);
  assert.match(result.answer.note, /vabatahtlik/u);
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, guide.url);
});

test("a retained guide identifies and cites its own nonbinding trait examples", async () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  const { result, calls, listing } = await run(query, [guide]);
  assert.equal(calls, 0);
  assert.equal(listing.evidenceCandidates[0]?.id, guide.id);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.intro, /elupaigapuud/iu);
  assert.match(result.answer.intro, /suur ümbermõõt/u);
  assert.match(result.answer.intro, /tühimike ja õõnsuste olemasolu/u);
  const source = result.sources.find(({ citation }) => result.answer.introCitations.includes(citation));
  assert.equal(source?.url, guide.url);
  assert.match(source.evidenceExcerpt, /elupaigapuud/u);
  assert.match(source.evidenceExcerpt, /tühimike ja õõnsuste olemasolu/u);
  const draft = await createPortalDraft(query, { searchResults: listing, deadlineAt: Date.now() + 8_000 });
  const subject = draft.evidence.sourceEvidencePack.roleWitnesses.subject;
  const description = draft.evidence.sourceEvidencePack.roleWitnesses["open-passage"];
  assert.equal(subject.documentId, guide.id);
  assert.equal(description.documentId, guide.id);
  assert.deepEqual(subject.passages, ["elupaigapuud"]);
  for (const paraphrase of [query, "Kuidas elupaigapuud ära tunda?", "Elupaigapuu tunnused"]) {
    const jobAnswer = await runAnswerJob(paraphrase, [guide], async () => assert.fail("a reviewed description needs no model"));
    assert.equal(jobAnswer.answer.intro, result.answer.intro, paraphrase);
    assert.equal(jobAnswer.sources.find(({ citation }) => jobAnswer.answer.introCitations.includes(citation))?.url, guide.url);
  }
  assert.doesNotMatch(source.evidenceExcerpt, /tuleb struktuurilise mitmekesisuse tagamiseks säilitada/u);
});

test("trait evidence is not transferred across an intervening referent", async () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  for (const content of [
    "Üks struktuur on elupaigapuud. Metsas elavad linnud. Neil lindudel on füüsilised omadused. Näiteks on neile omane: suured tiivad ja pikk saba.",
    "Üks struktuur on elupaigapuud. Neil puudel on erilised omadused, kuid linnud neid söövad. Näiteks on neile omane: suured tiivad ja pikk saba.",
  ]) {
    const unrelated = fetchedCopy(article, { content });
    assert.equal(selectReviewedDescriptionEvidence(query, [unrelated]), null);
    const result = await runAnswerJob(query, [unrelated], async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }));
    assert.equal(result.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(result.answer.introCitations, []);
  }
});

test("a different subject and source description can be answered", async () => {
  const query = "Mis ülesandeid täidavad seened metsamullas?";
  const source = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-24");
  const distractor = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  assert.equal(selectReviewedDescriptionEvidence(query, [distractor]), null);
  const result = await runAnswerJob(query, [distractor, source], async () => assert.fail("a reviewed description needs no model"));
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.intro, /seened/iu);
  assert.match(result.answer.intro, /sümbiontide, lagundajate ja patogeenidena/u);
  assert.match(result.answer.note, /ega kinnita eraldi küsitud olukorda/u);
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, source.url);
});

test("reviewed descriptions do not transfer a subgroup modifier to the broader subject", async () => {
  const source = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-24");
  for (const query of [
    "Mis ülesandeid täidavad patogeenidena toimivad seened metsaökosüsteemides?",
    "Mis ülesandeid täidavad seened patogeenidena metsaökosüsteemides?",
    "Mis ülesandeid täidavad seened metsatulekahjus?",
    "Mis ülesandeid täidavad seened metsatööstuses?",
  ]) {
    assert.equal(selectReviewedDescriptionEvidence(query, [source]), null, query);
    const result = await runAnswerJob(query, [source], async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }));
    assert.equal(result.answer.eyebrow, "Vastust ei leitud", query);
    assert.deepEqual(result.answer.introCitations, []);
  }
});

test("the public job rejects a model claim that transfers broad roles to a subgroup", async () => {
  const query = "Mis ülesandeid täidavad patogeenidena toimivad seened metsaökosüsteemides?";
  const source = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-24");
  let calls = 0;
  let validation;
  const result = await runAnswerJob(query, [source], async (modelQuery, draft, { evidencePack }) => {
    calls += 1;
    validation = validateGroundedAnswer({
      intro: "Patogeenidena toimivad seened täidavad metsaökosüsteemides ülesandeid sümbiontide ja lagundajatena.",
      intro_citations: [1], parts: [],
    }, draft, modelQuery, evidencePack);
    return { ...validation, attempt: { status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" } };
  });
  assert.equal(calls, 1);
  assert.equal(validation?.answer, null);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("reviewed description metadata cannot relabel a nearby different subject", async () => {
  const query = "Kuidas elupaigapuud ära tunda?";
  const source = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-24");
  const forged = { ...source, descriptiveFacts: [{ subject: "elupaigapuud", spans: source.descriptiveFacts[0].spans }] };
  assert.equal(selectReviewedDescriptionEvidence(query, [source]), null);
  assert.equal(selectReviewedDescriptionEvidence(query, [forged]), null);
  const result = await runAnswerJob(query, [forged], async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }));
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("trait reading withholds denied copy, duties and exact numeric claims", async () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  for (const source of [
    fetchedCopy(guide, { directive: "nosnippet" }),
    fetchedCopy(guide, { directive: "max-snippet:150" }),
    fetchedCopy(article, { scope: "not-applicable", content: "Üks struktuur on elupaigapuud. Neil puudel on erilised omadused. Näiteks on neile omane: suur ümbermõõt ja tühimikud." }),
    { ...fetchedCopy(guide), freshness: { maxAgeMs: 1 } },
    fetchedCopy(article, { content: "Üks struktuur on elupaigapuud. Neil puudel on erilised omadused. Näiteks on neile omane: tuleb säilitada kõik puud." }),
    fetchedCopy(article, { content: "Üks struktuur on elupaigapuud. Neil puudel on erilised omadused. Näiteks on neile omane: läbimõõt on 50 sentimeetrit." }),
  ]) {
    assert.equal(selectReviewedDescriptionEvidence(query, [source]), null);
    const result = await runAnswerJob(query, [source], async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }));
    assert.equal(result.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(result.answer.introCitations, []);
  }
});

test("trait evidence keeps the asked context and precision boundaries", () => {
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  for (const query of [
    "Milliste tunnustega puud võivad olla Harjumaal elupaigapuud?",
    "Milliste tunnustega puud võivad olla öösel elupaigapuud?",
    "Milliste tunnustega puud võivad olla minu metsas elupaigapuud?",
    "Milliste tunnustega puud võivad olla seaduse järgi elupaigapuud?",
    "Milliste tunnustega puud võivad olla metsas 5 elupaigapuud?",
    "Milliste tunnustega puud võivad olla elupaigapuud ja okaspuud?",
    "Milline on elupaigapuude roll metsas?",
    "Kuidas tundlikud elupaigapuud ära tunda?",
    "Kuidas tunnuslikud elupaigapuud ära tunda?",
    "Kuidas kirjeldatud elupaigapuud ära tunda?",
    "Kuidas iseloomulikud elupaigapuud ära tunda?",
  ]) assert.equal(selectReviewedDescriptionEvidence(query, [guide]), null, query);
});

test("trait subject and description must be from the same source", () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  const other = fetchedCopy(article, { content: "Üks struktuur on elupaigapuud. Neil puudel on erilised omadused. Näiteks on neile omane: suur ümbermõõt ja tühimikud." });
  const sources = [{ ...guide, citation: 1 }, { ...other, citation: 2 }];
  const reading = selectReviewedDescriptionEvidence(query, [guide]);
  const pack = buildEvidencePack({ sources, query, plan: {
    kind: "reviewed-open-description", requiredRoles: ["subject", "open-passage"], requiredOnly: true,
    roleWitnesses: {
      subject: { documentId: other.id, passages: [reading.subject] },
      "open-passage": { documentId: guide.id, passages: reading.passages },
    },
  } });
  assert.equal(pack.complete, false);
});

test("trait reading cannot reach beyond the retained three-page window", async () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  const denied = fetchedCopy(guide, { directive: "nosnippet" });
  const retained = Array.from({ length: 36 }, () => denied);
  const listing = { total: 37, page: 1, pageSize: 12, items: retained.slice(0, 12),
    evidenceCandidates: [...retained, guide], appliedFilters: filters };
  const result = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 8_000, searchResults: listing, useCache: false, retainRequest: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("a related passage cannot answer an unsupported question qualifier", async () => {
  const query = "Miks aitavad eri kõrgusega puud metsas elurikkust hoida?";
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-23");
  const { result, validation } = await run(query, [guide], "Eri kõrgusega puud aitavad metsas elurikkust hoida, sest pakuvad ainulaadseid mikroelupaiku.", undefined, undefined, guide.url);
  assert.equal(validation?.answer, null);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("invented details and citations outside the retained evidence never become answers", async () => {
  for (const [claim, citation] of [
    ["Lõhna peale kohale lennanud kooreüraskid jäävad soojendusega püünisesse.", undefined],
    [trap, 99],
  ]) {
    const { result, calls, validation } = await run(question, [article, ...distractors], claim, citation);
    assert.equal(calls, 1);
    assert.equal(validation?.answer, null);
    assert.equal(result.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(result.answer.introCitations, []);
  }
});

test("copy denial and an inapplicable source scope cannot become model evidence", async () => {
  for (const denied of [
    fetchedCopy(article, { directive: "nosnippet" }),
    fetchedCopy(article, { scope: "not-applicable-to-question" }),
    { ...article, freshness: { maxAgeMs: 1 } },
  ]) {
    const { result, calls, pack } = await run(question, [denied]);
    assert.equal(calls, 0);
    assert.equal(result.answer.eyebrow, "Vastust ei leitud");
    assert.ok(!pack?.entries.some(({ url }) => url === denied.url));
  }
});

test("a topic mention is context only and is never published as an answer", async () => {
  const mention = fetchedCopy(article, { content: "Üraskite seirest on koostatud üldine ülevaade. Püünised kuuluvad seire varustuse hulka." });
  const { result } = await run(question, [mention]);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
  assert.deepEqual(result.answer.parts, []);
});

test("a source outside the retained three-page window cannot enter the reader", async () => {
  const denied = fetchedCopy(article, { directive: "nosnippet" });
  const retained = Array.from({ length: 36 }, () => denied);
  const listing = { total: 37, page: 1, pageSize: 12, items: retained.slice(0, 12),
    evidenceCandidates: [...retained, article], appliedFilters: filters };
  let calls = 0;
  const result = await searchEnvironmentLive(question, {
    deadlineAt: Date.now() + 8_000, searchResults: listing, useCache: false, retainRequest: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => { calls += 1; return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }; },
  });
  assert.equal(calls, 0);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("quantity, legal, time, place and personal questions do not enter the general reader", async () => {
  for (const query of [
    "Kui palju üraskeid püütakse?",
    "Kuidas tohib üraskeid püüda?",
    "Millal paigaldatakse üraskite seirepüünised?",
    "Milliseid üraskeid püütakse Harjumaal?",
    "Kus on Jaan Tamme metsatükk?",
  ]) {
    const { startingDraft } = await run(query, [article]);
    assert.notEqual(startingDraft?.evidence.generalPassageReading, true, query);
  }
});

function fakeProvider(t, payloads, orchestration, status = 200) {
  const settings = {
    LLM_API_KEY: "offline-fixture-key", LLM_ENABLED: "true", LLM_ORCHESTRATION: orchestration,
    LLM_BASE_URL: "https://terrapoint.arle.top/v1", LLM_MODEL: "fixture/primary",
    LLM_MODEL_FALLBACKS: "fixture/fallback", LLM_REASONING_EFFORT: "low",
  };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const requests = [];
  t.mock.method(https, "request", (_url, _options, receive) => {
    const request = new EventEmitter();
    request.end = (body) => queueMicrotask(() => {
      requests.push(JSON.parse(body));
      const response = new EventEmitter();
      response.statusCode = status;
      response.headers = { "content-type": "application/json" };
      receive(response);
      response.emit("data", Buffer.from(JSON.stringify({
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(payloads[requests.length - 1] || payloads[0]) }] }],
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
  return requests;
}

test("the new multi-source reading makes one actual provider dispatch for a rejected proposal", async (t) => {
  const requests = fakeProvider(t, [{ intro: "Mets kasvab.", intro_citations: [], parts: [] }], "agents");
  const { generateGroundedAnswer } = await import("../server/llm.mjs?general_passage_single_attempt");
  let usedOptions;
  const { result, calls, pack } = await run(question, [article, fetchedCopy(retainedArticle("bark-beetle-guidance"))], undefined, undefined,
    (modelQuery, draft, options) => {
      usedOptions = options;
      return generateGroundedAnswer(modelQuery, draft, options);
    });
  assert.equal(calls, 1);
  assert.ok(pack.entries.length >= 2);
  assert.equal(usedOptions?.singlePassageAttempt, true);
  assert.equal(requests.length, 1);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
});

test("a provider refusal walks the configured fallback chain once, with no repair loop", async (t) => {
  const requests = fakeProvider(t, [{ error: "offline fixture" }], "agents", 503);
  const { generateGroundedAnswer } = await import("../server/llm.mjs?general_passage_provider_failure");
  const { result, calls } = await run(question, [article, fetchedCopy(retainedArticle("bark-beetle-guidance"))],
    undefined, undefined, (modelQuery, draft, options) => generateGroundedAnswer(modelQuery, draft, options));
  assert.equal(calls, 1);
  assert.equal(requests.length, 2, "primary then the one configured fallback, never more");
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
});

test("ordinary provider requests still repair a rejected citation", async (t) => {
  const first = "Metsaandmed kirjeldavad puistu omadusi.";
  const second = "Metsaandmed kirjeldavad metsa pindala.";
  const requests = fakeProvider(t, [
    { intro: second, intro_citations: [2], parts: [] },
    { intro: first, intro_citations: [1], parts: [] },
  ], "direct");
  const { generateGroundedAnswer } = await import("../server/llm.mjs?general_passage_normal_attempt");
  const query = "Mis on metsaandmed?";
  const sources = [first, second].map((content, index) => ({
    citation: index + 1, url: `https://keskkonnaamet.ee/provider-fixture-${index + 1}`,
    title: "Metsaandmed", organization: "Keskkonnaamet", content,
    evidencePolicy: "claim-specific", _answerEvidenceEligible: true,
  }));
  const evidencePack = buildEvidencePack({ sources, query });
  const draft = { sources, answer: { title: query, intro: first, introCitations: [1], parts: [], note: "" },
    evidence: { kind: "ranked-search-results", answerable: true } };
  const result = await generateGroundedAnswer(query, draft, { evidencePack, timeoutMs: 20_000 });
  assert.equal(requests.length, 2);
  assert.ok(result.answer);
});
