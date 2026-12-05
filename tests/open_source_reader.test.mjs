import assert from "node:assert/strict";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = Object.freeze({ source: "all", category: "", year: null, sort: "relevance" });
const records = reviewedCatalogueCorpusRecords();
const beetle = "bark-beetle-guidance";
const birds = "report-et-pollu-ja-metsalindude-arvukusindeksid-c73d5f";
const birdQuestion = "Miks on intensiivsem metsamajandamine metsalindude arvukuse kahanemisel oluline?";
const birdWitness = "Metsalindude arvukuse kahanemine on tõenäoliselt põhjustatud intensiivsemast metsamajandamisest viimastel dekaadidel.";
const birdSynthesis = "Intensiivsem metsamajandamine viimastel dekaadidel on tõenäoliselt põhjustanud metsalindude arvukuse kahanemise.";

function retainedArticle(id) {
  const at = records.findIndex(({ metadata }) => metadata.catalogue_id === id);
  assert.notEqual(at, -1, id);
  const item = publicSearchItem({ ...records[at], id: at + 1 }, true);
  assert.equal(item.retrieval, "reviewed-catalogue-source", id);
  return item;
}

async function readQuestion(question, articles, proposedIntro) {
  const items = rankPublicSearchCandidates(question, articles, { filters });
  const listing = { total: items.length, page: 1, pageSize: 12, pageCount: 1, items, appliedFilters: filters };
  const events = [];
  let pack;
  let validation;
  const run = createSearchJobRun({
    kind: "search",
    scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "offline-reader",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    publishListing: publicSearchListing,
    flow: streamListingThenAnswer,
    listingDeadline: (start) => start + 5_000,
    listingWindow: () => 4_000,
    answerDeadline: (start) => start + 6_000,
    fallbackAnswer: ({ reason }) => assert.fail(reason),
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options,
      useCache: false,
      retainRequest: false,
      generateAnswer: async (query, draft, { evidencePack }) => {
        pack = evidencePack;
        if (proposedIntro === undefined) {
          return { answer: null, acceptedClaims: [], attempt: { provider: "offline-reader", status: "disabled", reason: "disabled" } };
        }
        validation = validateGroundedAnswer({ intro: proposedIntro, intro_citations: [1], parts: [] }, draft, query, evidencePack);
        return {
          ...validation,
          attempt: { provider: "offline-reader", status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" },
        };
      },
    }),
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  return { events, result: events.find(({ type }) => type === "answer")?.payload.result, pack, validation };
}

function assertCited(result, article, text) {
  assert.equal(result.answer.intro, text);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources[0]?.url, article.url);
  assert.ok(result.searchResults.items.some(({ url }) => url === article.url));
}

test("open source reader keeps the adjacent sentences that answer an ordinary explanation", async () => {
  const guide = retainedArticle(beetle);
  const subject = "Kuuse-kooreürask on üks olulisemaid kuusekahjureid Euroopas.";
  const effect = "Mardikas kaevandab kuuse koore all, toitub koore niineosast ja põhjustab sellega kuuskede kuivamist.";
  const { events, result, pack } = await readQuestion("Miks on kuuse-kooreürask oluline kuusekahjur?", [guide]);
  assert.equal(events[0].payload.searchResults.items[0]?.url, guide.url);
  assertCited(result, guide, `${subject} ${effect}`);
  assert.ok(Object.isFrozen(pack));
  assert.deepEqual(pack.entries.map(({ content }) => content), [`${subject}\n${effect}`]);
});

test("open source reader delivers a locally validated explanation from another retained article", async () => {
  const article = retainedArticle(birds);
  const { result, pack, validation } = await readQuestion(birdQuestion, [article], birdSynthesis);
  assertCited(result, article, birdSynthesis);
  assert.equal(result.answer.eyebrow, "AI koondvastus");
  assert.equal(validation.acceptedClaims.length, 1);
  assert.deepEqual(pack.entries.map(({ content }) => content), [birdWitness]);
});

test("open source reader keeps the faithful extract when a generated explanation reverses it", async () => {
  const article = retainedArticle(birds);
  const { result, validation } = await readQuestion(birdQuestion, [article],
    "Metsalindude arvukuse kahanemist ei ole põhjustanud intensiivsem metsamajandamine viimastel dekaadidel.");
  assertCited(result, article, birdWitness);
  assert.equal(result.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(validation.rejectionReason, "local-rejected");
  assert.equal(validation.acceptedClaims.length, 0);
});

test("open source reader selects factors from an ordinary article for a practical question", async () => {
  const article = retainedArticle("forest-area");
  const witness = "Ka majandusmetsas sõltub puidu kasutus vanusest, seisundist, juurdekasvust, õiguslikest piirangutest, ligipääsust ja omaniku otsusest.";
  const { result, pack } = await readQuestion("Mida arvestada majandusmetsas puidu kasutuse hindamisel?", [article]);
  assertCited(result, article, witness);
  assert.deepEqual(pack.entries.map(({ content }) => content), [witness]);
});

test("open source reader cannot use a permitted topic mention as a causal answer", async () => {
  const article = retainedArticle(beetle);
  const observedAt = new Date().toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: article.url,
    finalUrl: article.url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: article._contentHash,
    artifactHash: article._contentHash,
    robotsObservation: { status: "allowed", origin: new URL(article.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline copy limit fixture" },
    html: '<meta name="robots" content="max-snippet:65">',
    headerInstances: [],
  });
  const limited = { ...article, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy) };
  const { result, pack, validation } = await readQuestion("Miks on kuuse-kooreürask oluline kuusekahjur?", [limited],
    "Kuuse-kooreürask on oluline kuusekahjur, sest ta toitub kuuse koore niineosast.");
  assert.equal(result.searchResults.items[0]?.url, article.url);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
  assert.equal(pack.entries[0]?.content, "Kuuse-kooreürask on üks olulisemaid kuusekahjureid Euroopas.");
  assert.equal(validation.acceptedClaims.length, 0);
  const unavailable = await readQuestion("Miks on kuuse-kooreürask oluline kuusekahjur?", [limited]);
  assert.equal(unavailable.result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(unavailable.result.answer.introCitations, []);
});

test("open source reader distinguishes assessing a restriction from a restriction affecting use", async () => {
  const article = retainedArticle("forest-area");
  const { result } = await readQuestion("Mida arvestada majandusmetsas puidu kasutuse piirangute hindamisel?", [article]);
  assert.equal(result.searchResults.items[0]?.url, article.url);
  assert.deepEqual(result.answer.introCitations, []);
});

test("open source reader cannot use the opposite direction of a requested causal relation", async () => {
  const article = retainedArticle(birds);
  for (const question of [
    "Miks on metsalindude arvukuse kahanemine intensiivsema metsamajandamise põhjus?",
    "Miks on intensiivsem metsamajandamine põhjustatud metsalindude arvukuse kahanemisest?",
    "Miks põhjustab metsalindude arvukuse kahanemine intensiivsemat metsamajandamist?",
    "Miks põhjustab intensiivsemat metsamajandamist metsalindude arvukuse kahanemine?",
    "Miks on metsalindude arvukuse kahanemine põhjustanud intensiivsemat metsamajandamist?",
  ]) {
    const { result } = await readQuestion(question, [article], birdWitness);
    assert.equal(result.searchResults.items[0]?.url, article.url);
    assert.deepEqual(result.answer.introCitations, [], question);
    assert.equal(result.answer.eyebrow, "Vastust ei leitud", question);
  }
});

test("open source reader keeps the actual direction and uncertainty of a witnessed causal relation", async () => {
  const article = retainedArticle(birds);
  const { result } = await readQuestion("Miks on metsalindude arvukuse kahanemine põhjustatud intensiivsemast metsamajandamisest?", [article]);
  assertCited(result, article, birdWitness);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.note, /ei selgita, kuidas mõju tekib/u);
});

test("open source reader keeps the same causal direction across finite and nominal question forms", async () => {
  const article = retainedArticle(birds);
  for (const question of [
    "Miks põhjustab intensiivsem metsamajandamine metsalindude arvukuse kahanemist?",
    "Miks põhjustab metsalindude arvukuse kahanemist intensiivsem metsamajandamine?",
    "Miks on intensiivsem metsamajandamine metsalindude arvukuse kahanemise põhjus?",
    "Miks on metsalindude arvukuse kahanemine intensiivsema metsamajandamise tagajärg?",
    "Miks on intensiivsem metsamajandamine põhjustanud metsalindude arvukuse kahanemise?",
  ]) {
    const { result, validation } = await readQuestion(question, [article], birdSynthesis);
    assert.equal(validation?.acceptedClaims.length, 1, question);
    assertCited(result, article, birdSynthesis);
    assert.equal(result.answer.eyebrow, "Osaline vastus", question);
    assert.match(result.answer.note, /ei selgita, kuidas mõju tekib/u, question);
  }
});

const protectionQuestion = "Kuidas saab metsauuenduses vähendada sõraliste kahju noortele puudele?";

test("open source reader keeps age trends without routing practical protection to age statistics", () => {
  for (const question of [
    "Miks metsad muutuvad nooremaks?",
    "Miks muutuvad Eesti metsad nooremaks?",
    "Eesti metsade vanuseline jaotus",
    "Kas puistute vanusejaotuse järgi nihkub osakaal noorte poole?",
    "Noorte metsade osakaalu muutus",
    "Keskealiste metsade osakaal",
    "Kas metsi on rohkem noori või vanu?",
  ]) assert.equal(resolvePublicForestryIntent(question)?.kind, "forest-age-trend", question);
  assert.notEqual(resolvePublicForestryIntent(protectionQuestion)?.kind, "forest-age-trend");
  assert.notEqual(resolvePublicForestryIntent("Kuidas vähendada noorte metsade ulukikahju?")?.kind, "forest-age-trend");
  assert.notEqual(resolvePublicForestryIntent("Kas noorte metsade kahjustuste arv väheneb?")?.kind, "forest-age-trend");
});

test("open source reader cites the licensed general protection approach without prescribing local action", async () => {
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-31");
  const witness = "Tasakaalustatud jahipoliitika koos metsamajandamisalaste kaitsemeetmetega võimaldavad noortel puudel areneda ja samal ajal säilitada heas seisundis sõraliste populatsioonid.";
  const { result, pack } = await readQuestion(protectionQuestion, [guide]);
  assertCited(result, guide, witness);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.note, /vabatahtlik/u);
  assert.match(pack.entries[0]?.content, /populatsiooni ja biotoopide seisundile ning kahju ulatusele/u);
  assert.doesNotMatch(result.answer.intro, /\bpeab\b/u);
});
