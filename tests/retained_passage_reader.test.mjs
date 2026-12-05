import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { coordinatedImpactFacets, validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { retainedImpactMissingFacets, selectRetainedImpactReading } from "../server/retained_impact_reading.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const records = reviewedCatalogueCorpusRecords();
const growthQuestion = "Kuidas mõjutab põud põhjaveetaset ja metsa juurdekasvu?";
const inverseQuestion = "Kuidas mõjutavad põud ja tormikahjustused metsa juurdekasvu soojenevas kliimas?";
const growthWitness = "Metsa juurdekasv on viimastel aastatel vähenenud nii Eestis kui mujal Põhja-Euroopas, mis on tõenäoliselt tingitud põudadest ja teistest kliimamuutustega võimendunud teguritest, aga ka metsade liigilise ja vanuselise struktuuri muutumisest.";
const beetleQuestion = "Miks on kuuse-kooreürask oluline kuusekahjur?";
const beetleWitness = "Kuuse-kooreürask on üks olulisemaid kuusekahjureid Euroopas. Mardikas kaevandab kuuse koore all, toitub koore niineosast ja põhjustab sellega kuuskede kuivamist.";

function reviewedArticle(id) {
  const at = records.findIndex(({ metadata }) => metadata.catalogue_id === id);
  assert.notEqual(at, -1, id);
  return publicSearchItem({ ...records[at], id: at + 1 }, true);
}

function publisherCopy(article, { content = article.content, cap = 900 } = {}) {
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: article.url, finalUrl: article.url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(article.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="max-snippet:${cap}">`, headerInstances: [],
  });
  return {
    ...article, content, summary: "", excerpt: "", answer: "", evidenceExcerpt: "",
    sourceTier: "official", retrieval: "approved-page-hydration", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function runReader(query, sources, proposal) {
  const ranked = rankPublicSearchCandidates(query, sources, { filters });
  const items = ranked.slice(0, 12);
  const listing = {
    status: "ready", total: items.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items, evidenceCandidates: items,
  };
  const attempts = [];
  const events = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "offline-retained-reader", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack }) => {
        const verdict = proposal && validateGroundedAnswer({ intro: proposal, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
        attempts.push({ evidencePack, verdict, missingFacets: draft.evidence.openImpactMissingFacets });
        return verdict
          ? { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } }
          : { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
      },
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 8_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return { card: events.at(-1).result, attempts, items };
}

function assertQuote(card, article, text, label) {
  assert.equal(card.answer.eyebrow, label);
  assert.equal(card.answer.intro, text);
  assert.deepEqual(card.answer.introCitations, [1]);
  assert.equal(card.sources[0]?.url, article.url);
}

test("the final reader cites one retained effect without claiming the missing effect", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  for (const query of [growthQuestion, "Kuidas põud mõjutab põhjaveetaset ja metsa juurdekasvu?"]) {
    const { card, attempts, items } = await runReader(query, [article]);
    assert.equal(items[0]?.url, article.url);
    assertQuote(card, article, growthWitness, "Osaline vastus");
    assert.match(card.answer.note, /nr 1/u);
    assert.match(card.sources[0].evidenceExcerpt, /tõenäoliselt tingitud põudadest/u);
    assert.equal(attempts.length, 1);
    assert.ok(Object.isFrozen(attempts[0].evidencePack));
    assert.deepEqual(attempts[0].evidencePack.entries.map(({ content }) => content), [growthWitness]);
  }
});

test("the same retained effect stays cited after an invented or reversed model claim", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  for (const proposal of [
    "Põud tõstab põhjaveetaset ja suurendab metsa juurdekasvu.",
    "Põuad on tõenäoliselt tingitud metsa juurdekasvu vähenemisest.",
  ]) {
    const { card, attempts } = await runReader(growthQuestion, [article], proposal);
    assertQuote(card, article, growthWitness, "Osaline vastus");
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].verdict.answer, null);
    assert.match(card.answer.note, /nr 1/u);
  }
});

test("the normal model validator accepts the intact retained effect from the same pack", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  const { card, attempts } = await runReader(growthQuestion, [article], growthWitness);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].verdict.answer?.intro, growthWitness, attempts[0].verdict.rejectionDetail);
  assert.equal(attempts[0].verdict.acceptedClaims.length, 1);
  assertQuote(card, article, growthWitness, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
  assert.equal(card.answerAttempt?.reason, "no-new-contribution");
});

test("the reader keeps the checked partial when an accepted paraphrase cannot prove unchanged scope", async () => {
  const article = publisherCopy(reviewedArticle("forest-condition-review"));
  const proposal = "Viimastel aastatel on metsa juurdekasv vähenenud nii Eestis kui mujal Põhja-Euroopas, mis on tõenäoliselt tingitud põudadest ja teistest kliimamuutustega võimendunud teguritest, aga ka metsade liigilise ja vanuselise struktuuri muutumisest.";
  const { card, attempts } = await runReader(growthQuestion, [article], proposal);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].verdict.answer?.intro, proposal, attempts[0].verdict.rejectionDetail);
  assert.equal(attempts[0].verdict.acceptedClaims.length, 1);
  assert.deepEqual(attempts[0].missingFacets, [1]);
  assert.equal(card.answer.intro, growthWitness);
  assert.equal(card.answerAttempt?.reason, "visible-rejected");
  assert.equal(card.answer.eyebrow, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
  assert.deepEqual(card.answer.introCitations, [1]);
  assert.equal(card.sources[0]?.url, article.url);
  assert.equal(card.answer.parts.length, 0);
});

test("the final reader uses the ordinary official guide for a complete cause", async () => {
  const guide = reviewedArticle("bark-beetle-guidance");
  const { card, attempts } = await runReader(beetleQuestion, [guide]);
  assertQuote(card, guide, beetleWitness, "Allikapõhine vastus");
  assert.equal(attempts.length, 1);
  assert.match(attempts[0].evidencePack.entries[0].content, /põhjustab sellega kuuskede kuivamist/u);
  assert.equal(attempts[0].missingFacets, undefined);
  const generated = await runReader(beetleQuestion, [guide], beetleWitness);
  assert.equal(generated.attempts.length, 1);
  assert.equal(generated.attempts[0].missingFacets, undefined);
  assert.equal(generated.attempts[0].verdict.answer?.intro, beetleWitness, generated.attempts[0].verdict.rejectionDetail);
  assertQuote(generated.card, guide, beetleWitness, "Allikapõhine kokkuvõte");
  assert.equal(generated.card.answerAttempt?.reason, "no-new-contribution");
});

test("the final reader abstains on reversed, qualified, unrelated and clipped evidence", async () => {
  const report = reviewedArticle("forest-condition-review");
  const growth = publisherCopy(report);
  const unrelated = publisherCopy(report, {
    content: "Metsa juurdekasv on vähenenud puistu vananemise tõttu. Põuda uuriti eraldi.",
  });
  for (const [query, article] of [
    ["Kuidas metsa juurdekasv mõjutab põhjaveetaset ja põuda?", growth],
    ["Kuidas talvine põud mõjutab põhjaveetaset ja metsa juurdekasvu?", growth],
    [growthQuestion, unrelated],
    [growthQuestion, publisherCopy(report, { cap: 45 })],
    ["Miks aitab kuuse-kooreürask kuuskedel kiiremini kasvada?", reviewedArticle("bark-beetle-guidance")],
  ]) {
    const { card } = await runReader(query, [article]);
    assert.equal(card.answer.eyebrow, "Vastust ei leitud", query);
    assert.deepEqual(card.answer.introCitations, [], query);
  }
});

test("a compound effect must preserve the measured property", async () => {
  const report = reviewedArticle("forest-condition-review");
  const content = "Põud põhjustab põhjavee soojenemist ja metsa juurdekasvu vähenemist.";
  const article = publisherCopy(report, { content });
  const { card } = await runReader(growthQuestion, [article]);
  assertQuote(card, article, content, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
});

test("an independent observation and object-first clause cannot become effects", async () => {
  const report = reviewedArticle("forest-condition-review");
  for (const [query, content] of [
    [growthQuestion, "Põud põhjustab metsa juurdekasvu vähenemist ja samal ajal püsib põhjaveetase muutumatuna."],
    ["Kuidas metsa elurikkus mõjutab tuult ja pinnast?", "Metsa elurikkuse vähenemist põhjustab tuul."],
    ["Kuidas põleng mõjutab metsa juurdekasvu ja õhusaastet?", "Põleng põhjustab metsa juurdekasvu vähenemist ja samal ajal püsib õhusaaste muutumatuna."],
    ["Kuidas põhjaveetase mõjutab metsa juurdekasvu ja pinnast?", "Metsa juurdekasv on vähenenud, mis on tõenäoliselt tingitud põhjaveetemperatuurist."],
  ]) {
    assert.equal(retainedImpactMissingFacets(coordinatedImpactFacets(query, { verbFirst: true }), content), null);
    const { card } = await runReader(query, [publisherCopy(report, { content })]);
    assert.equal(card.answer.eyebrow, "Vastust ei leitud", content);
    assert.deepEqual(card.answer.introCitations, [], content);
  }
});

test("two proved objects still yield a full cited effect answer", async () => {
  const report = reviewedArticle("forest-condition-review");
  for (const [query, content] of [
    [growthQuestion, "Põud põhjustab põhjavee taseme langemist ja metsa juurdekasvu vähenemist."],
    ["Kuidas põleng mõjutab metsa juurdekasvu ja õhusaastet?", "Põleng põhjustab õhusaastet ja metsa juurdekasvu vähenemist."],
  ]) {
    const article = publisherCopy(report, { content });
    const { card, items } = await runReader(query, [article]);
    assert.equal(items[0]?.url, article.url);
    assert.ok(["Allikapõhine vastus", "Allikapõhine kokkuvõte"].includes(card.answer.eyebrow), card.answer.intro);
    assertQuote(card, article, content, card.answer.eyebrow);
    assert.equal(card.answer.note, "");
  }
});

test("a prospective condition stays with the effect or the quote is withheld", async () => {
  const report = reviewedArticle("forest-condition-review");
  const scope = "Järgnev seos kehtib üksnes kuivendatud turbametsades.";
  const bound = `${scope} ${growthWitness}`;
  const content = report.content.replace(growthWitness, `${bound} Eraldi hinnati metsalindude elupaikade seisundit.`);
  assert.notEqual(content, report.content);
  const article = publisherCopy(report, { content });
  const { card, attempts } = await runReader(growthQuestion, [article]);
  assertQuote(card, article, bound, "Osaline vastus");
  assert.match(card.answer.note, /nr 1/u);
  assert.deepEqual(attempts[0].evidencePack.roleWitnesses["open-passage"].passages, [scope, growthWitness]);
  const clipped = publisherCopy(report, { content, cap: growthWitness.length + 5 });
  const { card: withheld } = await runReader(growthQuestion, [clipped]);
  assert.equal(withheld.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(withheld.answer.introCitations, []);
});

test("the native catalogue answers a proved factor and names the missing factor and setting", async () => {
  const catalogue = officialServiceCatalogueDocuments();
  const report = catalogue.find(({ id }) => id === "forest-condition-review");
  const physical = catalogue.find(({ id }) => id === "forest-climate-physical-report");
  assert.ok(report?.content.includes(growthWitness));
  assert.match(physical?.content, /piiravad kuivemad suved metsa kasvu/u);
  assert.match(physical?.content, /esineb rohkem tormikahjustusi/u);
  assert.equal(selectRetainedImpactReading(inverseQuestion, [physical]), null);
  const { card, attempts, items } = await runReader(inverseQuestion, catalogue);
  assert.ok(items.some(({ url }) => url === report.url));
  assertQuote(card, report, growthWitness, "Osaline vastus");
  assert.deepEqual(attempts[0]?.missingFacets, [2, 3]);
  assert.match(card.answer.note, /teguri nr 2 mõju/u);
  assert.match(card.answer.note, /küsitud tingimustes/u);
});

test("both directed factors and their actual setting keep a complete answer", async () => {
  const report = reviewedArticle("forest-condition-review");
  const scope = "Järgnev seos kehtib üksnes soojenevas kliimas.";
  const shared = "Põud ja tormikahjustused põhjustavad metsa juurdekasvu vähenemist.";
  const content = `${scope} ${shared}`;
  const article = publisherCopy(report, { content });
  for (const query of [
    inverseQuestion,
    "Kuidas põud ja tormikahjustused mõjutavad metsa juurdekasvu soojenevas kliimas?",
  ]) {
    const { card, attempts } = await runReader(query, [article]);
    assertQuote(card, article, content, "Allikapõhine vastus");
    assert.equal(card.answer.note, "");
    assert.equal(attempts[0]?.missingFacets, undefined);
  }
});

test("the setting of a previous relation does not qualify the next causal result", async () => {
  const report = reviewedArticle("forest-condition-review");
  const scope = "Eelnev seos kehtib üksnes soojenevas kliimas.";
  const effect = "Põud ja tormikahjustused põhjustavad metsa juurdekasvu vähenemist.";
  const article = publisherCopy(report, { content: `${scope} ${effect}` });
  const impact = coordinatedImpactFacets(inverseQuestion, { verbFirst: true });
  assert.deepEqual(retainedImpactMissingFacets(impact, effect, [scope]), [3]);
  const { card } = await runReader(inverseQuestion, [article]);
  assertQuote(card, article, effect, "Osaline vastus");
  assert.match(card.answer.note, /küsitud tingimustes/u);
  assert.doesNotMatch(card.answer.note, /teguri/u);
});

test("separate risks, measurement and reversed relations cannot answer the inverse question", async () => {
  const report = reviewedArticle("forest-condition-review");
  const impact = coordinatedImpactFacets(inverseQuestion, { verbFirst: true });
  assert.ok(impact);
  for (const content of [
    "Põua oht suureneb ja tormikahjustusi esineb sagedamini. Metsa juurdekasv on samal ajal vähenenud.",
    "Metsa juurdekasvu vähenemine põhjustab põuda ja tormikahjustusi.",
    "Järgnev seos kehtib üksnes soojenevas kliimas. Põud ja tormikahjustused põhjustavad metsa juurdekasvu mõõtmist.",
  ]) {
    const { card } = await runReader(inverseQuestion, [publisherCopy(report, { content })]);
    assert.equal(card.answer.eyebrow, "Vastust ei leitud", content);
    assert.deepEqual(card.answer.introCitations, [], content);
  }
});

test("a real methodology question still returns the official estimation method", async () => {
  const catalogue = officialServiceCatalogueDocuments();
  const source = catalogue.find(({ id }) => id === "increment-method");
  const { card } = await runReader("Kuidas hinnatakse SMI-s metsa juurdekasvu?", catalogue);
  assert.notEqual(card.answer.eyebrow, "Osaline vastus");
  assert.match(card.answer.intro, /mudelipõhis|imputeerimis/u);
  assert.equal(card.sources.find(({ citation }) => card.answer.introCitations.includes(citation))?.url, source.url);
});
