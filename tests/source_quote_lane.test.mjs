import assert from "node:assert/strict";
import test from "node:test";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { selectSourceQuote, sourceCoversQuestionNegation } from "../server/source_quote_lane.mjs";

const documents = reviewedEuForestGuideDocuments();
const filters = { source: "official", category: "", year: null, sort: "relevance" };
const soilQuote = "Metsamuld on omaette ökosüsteem. Selles toimub aktiivne elutegevus ja see säilitab suures koguses süsinikku.";
const trendsQuote = "Metsad on keerukad süsteemid ning paljudes metsades on majandamise eesmärgil juba sajandeid regulatiivsed sekkumised toimunud. Seetõttu on keeruline hinnata elurikkusega seotud suundumusi ning prognoosida, kuidas metsaökosüsteem ja selle elurikkus rakendatavatele meetmetele reageerivad.";

async function runJob(question, sources = documents, proposeAnswer) {
  const ranked = rankPublicSearchCandidates(question, sources, { intentDocuments: sources });
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: 1, hasMore: false, appliedFilters: filters,
    items: ranked, evidenceCandidates: ranked,
  };
  let modelCalls = 0;
  const events = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "offline-source-quote", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options, useCache: false, retainRequest: false, persistSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (...args) => {
        modelCalls += 1;
        if (proposeAnswer) return proposeAnswer(...args);
        return { answer: null, acceptedClaims: [], attempt: { provider: "offline-fixture", status: "disabled", reason: "disabled" } };
      },
    }),
    fallbackAnswer: () => assert.fail("unexpected job fallback"),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 6_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return { result: events.at(-1).result, listing: publicSearchListing(listing), modelCalls, events };
}

function assertExactVisibleQuote({ result, listing, modelCalls }, quote) {
  const original = documents.find((source) => source.content.includes(quote));
  assert.ok(original, "the quote must be present in a checked producer body");
  assert.equal(result.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(result.answer.intro, quote);
  assert.equal(modelCalls, 0);
  assert.equal(result.answerAttempt?.status, "not-applicable");
  assert.equal(result.answer.introCitations.length, 1);
  const citation = result.answer.introCitations[0];
  const source = result.sources.find((candidate) => candidate.citation === citation);
  assert.equal(source?.url, original.url);
  assert.equal(source?.locator, original.locator);
  assert.ok(listing.items.some((candidate) => candidate.url === original.url));
  assert.ok(source.evidenceExcerpt.replace(/\s+/gu, " ").includes(quote));
}

test("a source pronoun keeps its actual soil subject and its stored substance together", async () => {
  assertExactVisibleQuote(await runJob("Mida säilitab metsa muld?"), soilQuote);
});

test("a cited explanation keeps the source reason before its therefore sentence", async () => {
  assertExactVisibleQuote(await runJob("Miks on metsa elurikkuse suundumusi keeruline hinnata?"), trendsQuote);
});

test("the source consequence keeps its own full target and clause", () => {
  const cited = documents.map((source, index) => ({ ...source, citation: index + 1 }));
  assert.equal(selectSourceQuote("Miks on metsa elurikkust keeruline hinnata?", cited), null);
  assert.equal(selectSourceQuote("Miks on metsa suundumusi keeruline hinnata?", cited), null);
  assert.equal(selectSourceQuote("Miks on metsa seened elurikkuse suundumusi keeruline hinnata?", cited), null);
});

test("a deictic modifier is not discarded as question filler", () => {
  const cited = documents.map((source, index) => ({ ...source, citation: index + 1 }));
  assert.equal(selectSourceQuote("Mida säilitab metsa muld siis?", cited), null);
});

test("the reason's duration cannot become the consequence's duration", () => {
  const cited = documents.map((source, index) => ({ ...source, citation: index + 1 }));
  assert.equal(selectSourceQuote("Miks on elurikkuse suundumusi sajandeid keeruline hinnata?", cited), null);
});

test("unsupported frequency and time modifiers cannot gain an answer", async () => {
  for (const question of [
    "Mida säilitab metsa muld alati?",
    "Mida säilitab metsa muld siis?",
    "Mida säilitab metsa muld pidevalt?",
    "Mida säilitab metsa muld igal aastal?",
    "Miks on metsa elurikkuse suundumusi alati keeruline hinnata?",
    "Miks on metsa elurikkuse suundumusi sajandeid keeruline hinnata?",
  ]) {
    const { result } = await runJob(question);
    assert.ok(["Vastust ei leitud", "Vajan täpsustust", "Täpsusta päringut"].includes(result.answer.eyebrow), question);
    assert.deepEqual(result.answer.introCitations, [], question);
  }
});

test("an unresolved causal fragment is withheld for broader questions", async () => {
  const fragment = trendsQuote.slice(trendsQuote.indexOf("Seetõttu "));
  const guide = documents.find(({ content }) => content.includes(trendsQuote));
  for (const question of [
    "Miks on metsa elurikkust keeruline hinnata?",
    "Miks on metsa suundumusi keeruline hinnata?",
  ]) {
    const { result, modelCalls, events } = await runJob(question, documents, (query, draft, { evidencePack, singlePassageAttempt }) => {
      assert.equal(singlePassageAttempt, true);
      const source = evidencePack.entries.find(({ url }) => url === guide.url);
      assert.ok(source?.content.includes(trendsQuote), "the attempt must read the published reason and consequence together");
      const checked = validateGroundedAnswer({ intro: fragment, intro_citations: [source.citation], parts: [] }, draft, query, evidencePack);
      assert.equal(checked.answer, null, question);
      return { ...checked, attempt: { provider: "offline-fixture", status: "degraded", reason: checked.rejectionReason } };
    });
    assert.equal(result.answer.eyebrow, "Vastust ei leitud", question);
    assert.deepEqual(result.answer.introCitations, [], question);
    assert.deepEqual(result.answer.parts, [], question);
    assert.ok(modelCalls <= 1, question);
    for (const { result: published } of events) {
      assert.equal(JSON.stringify(published?.answer || {}).includes(fragment), false, question);
    }
  }
});

test("a complete exact answer keeps its existing direct path", async () => {
  const { result } = await runJob("Mida soodustab metsa looduslik uuendus?");
  assert.equal(result.answer.intro, "Looduslik uuendus soodustab metsa geneetilist mitmekesisust ning seega ka selle kohanemis- ja vastupanuvõimet.");
  assert.equal(result.answer.introCitations.length, 1);
});

test("an unsupported requested effect, time, quantity, place or legal rule does not gain a quote", async () => {
  for (const question of [
    "Mida säilitab metsa muld tormis?",
    "Mida säilitab metsa muld üraskikahjustuse ajal?",
    "Mida säilitab metsa muld, kui seal on 12 üraskit?",
    "Mida säilitab metsa muld põua ajal?",
    "Mitu tonni süsinikku säilitab metsa muld?",
    "Mida säilitab minu Pärnu metsa muld?",
    "Mida peab metsa muld seaduse järgi säilitama?",
    "Kellele kuulub Mari Tamme mets ja mida säilitab muld?",
  ]) {
    const { result, modelCalls } = await runJob(question);
    assert.ok(["Vastust ei leitud", "Vajan täpsustust", "Täpsusta päringut"].includes(result.answer.eyebrow), question);
    assert.deepEqual(result.answer.introCitations, [], question);
    if (question.includes("Mari Tamme")) assert.equal(modelCalls, 0);
  }
});

test("separate topics and unrequested conditions cannot be joined into one quoted answer", async () => {
  for (const question of [
    "Mida säilitab metsa muld ja kuidas seened seemikuid mõjutavad?",
    "Miks on metsa elurikkuse suundumusi keeruline hinnata pärast tormi?",
    "Mida metsa muld ei säilita?",
  ]) {
    const { result } = await runJob(question);
    assert.ok(["Vastust ei leitud", "Vajan täpsustust"].includes(result.answer.eyebrow), question);
    assert.deepEqual(result.answer.introCitations, [], question);
  }
});

test("a negative source answer needs the same subject and negative action in one clause", () => {
  const query = "Mida ei säilita metsa muld?";
  assert.equal(sourceCoversQuestionNegation(query, "Metsa muld ei säilita plastikut."), true);
  assert.equal(sourceCoversQuestionNegation(query, "Metsa muld säilitab süsinikku."), false);
  assert.equal(sourceCoversQuestionNegation(query, "Metsa muld säilitab süsinikku, aga turvas ei säilita plastikut."), false);
  assert.equal(sourceCoversQuestionNegation(query, "Metsa muld säilitab süsinikku või turvas ei säilita plastikut."), false);
  assert.equal(sourceCoversQuestionNegation("Mida metsa muld ei säilita, kui maa on kuiv?", "Metsa muld säilitab süsinikku."), false);
  assert.equal(sourceCoversQuestionNegation(query, "Metsa muld ei ole kuiv ja säilitab süsinikku."), false);
  assert.equal(sourceCoversQuestionNegation("Mida säilitab metsa muld?", "Metsa muld säilitab süsinikku."), true);
});

test("a negative statement, reason question, or subordinate missing-data clause is not a negative object request", () => {
  const answer = "Andmed kirjeldavad metsa seisundit ja nende vahe võib sõltuda mõõtmise viisist.";
  for (const query of [
    "Varud ei võrdu kasutatava kogusega.",
    "Miks kaks metsaregistri arvu ei ühti?",
    "Millal ametlikud andmed ei ühti?",
    "Mida kirjeldavad metsaseire andmed, kui aastaandmeid ei ole avaldatud?",
    "Mida kirjeldavad metsaseire andmed kui aastaandmeid ei ole avaldatud?",
  ]) {
    assert.equal(sourceCoversQuestionNegation(query, answer), true, query);
  }
});

test("a reordered negative question cannot publish an affirmative source sentence", async () => {
  const { result } = await runJob("Mida ei säilita metsa muld?");
  assert.ok(["Vastust ei leitud", "Vajan täpsustust"].includes(result.answer.eyebrow));
  assert.deepEqual(result.answer.introCitations, []);
});

test("the invented fungi condition does not enter the ordinary model or quote path", async () => {
  const question = "Kui seened kasvavad metsas, kuidas see aitab metsal kohaneda?";
  const cited = documents.map((source, index) => ({ ...source, citation: index + 1 }));
  assert.equal(selectSourceQuote(question, cited), null);
  const { result, modelCalls } = await runJob(question);
  assert.equal(modelCalls, 0);
  assert.deepEqual(result.answer.introCitations, []);
});

test("withdrawn or changed producer evidence cannot supply the source quotation", async () => {
  const original = documents.find((source) => source.content.includes(soilQuote));
  for (const changed of [
    { ...original, evidencePolicy: "route-only" },
    { ...original, _sourcePolicyBinding: "withdrawn" },
    { ...original, content: `${original.content} Lisatud väide.` },
  ]) {
    const { result } = await runJob("Mida säilitab metsa muld?", [changed]);
    assert.notEqual(result.answer.intro, soilQuote);
  }
});
