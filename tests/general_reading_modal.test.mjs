import assert from "node:assert/strict";
import test from "node:test";
import { selectGeneralReadingSources } from "../server/evidence-pack.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { allowsGeneralModelReading } from "../server/open_question_alignment.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const query = "Metsamullas on seened. Kas seened võivad mõjutada metsamulla seisundit ja mis ülesandeid nad täidavad?";
const relevant = "Üks metsamulla seisundi oluline mõjur on seened.";
const neighbour = "Seened toimivad sümbiontide, lagundajate ja patogeenidena, täites metsaökosüsteemides olulisi funktsioone.";
const supported = "Seened võivad mõjutada metsamulla seisundit ja täidavad metsaökosüsteemides ülesandeid sümbiontide, lagundajate ja patogeenidena.";
const invented = "Seened võivad mõjutada metsamulla seisundit ja täidavad metsaökosüsteemides ülesandeid puude tolmeldajate ja veepuhastajatena.";
const subgroup = "Patogeensed seened võivad mõjutada metsamulla seisundit ja täidavad metsaökosüsteemides ülesandeid sümbiontide ja lagundajatena.";
const catalogue = officialServiceCatalogueDocuments();
const guide = catalogue.find(({ id }) => id === "eu-forest-guide-page-24");

async function run(proposal, documents = catalogue, question = query, sourceId = guide.id) {
  const ranked = rankPublicSearchCandidates(question, documents, { filters });
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", truncated: false,
    page: 1, pageSize: 12, pageCount: Math.min(3, Math.ceil(ranked.length / 12)),
    hasMore: ranked.length > 12, appliedFilters: filters,
    items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36),
  };
  const events = [];
  let calls = 0;
  let captured;
  let validation;
  const job = createSearchJobRun({
    kind: "search", scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters },
    clientKey: "modal-offline", acquireSlot: async () => () => undefined, listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack }) => {
        calls += 1;
        const source = draft.sources.find(({ id }) => id === sourceId) || draft.sources[0];
        captured = { general: draft.evidence.generalPassageReading, pack: evidencePack, source };
        if (!proposal) return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
        validation = validateGroundedAnswer({ intro: proposal, intro_citations: [source?.citation], parts: [] }, draft, modelQuery, evidencePack);
        return { ...validation, attempt: { provider: "offline-fixture", status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" } };
      },
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 12_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  return { ranked, result: events.at(-1).result, calls, captured, validation };
}

test("an observed modal question reads both permitted adjacent source facts before validation", async () => {
  const { ranked, result, calls, captured, validation } = await run(supported);
  assert.equal(ranked[0].id, guide.id);
  assert.equal(calls, 1);
  assert.equal(captured?.general, true);
  assert.equal(captured.pack.complete, true);
  const entry = captured.pack.entries.find(({ citation }) => citation === captured.source.citation);
  assert.ok(entry.content.includes(relevant));
  assert.ok(entry.content.includes(neighbour));
  assert.ok(entry.content.length <= 700);
  assert.doesNotMatch(entry.content, /peab kaitsma/iu);
  assert.equal(validation?.answer?.intro, supported, validation?.rejectionDetail);
  assert.equal(result.answer.intro, supported);
  assert.equal(result.sources.find(({ citation }) => result.answer.introCitations.includes(citation))?.url, guide.url);
});

test("the model receives the same source facts across sentence order and question forms", async () => {
  for (const question of [
    "Kas seened võivad metsamulla seisundit mõjutada ja mis ülesandeid nad täidavad?",
    "Seened võivad metsamulla seisundit mõjutada. Mis ülesandeid seened täidavad?",
    "Mis ülesandeid seened täidavad? Metsamullas võivad seened mõjutada selle seisundit.",
  ]) {
    const { result, calls, captured } = await run(null, [guide], question);
    assert.equal(calls, 1, question);
    assert.equal(captured?.general, true, question);
    const entry = captured.pack.entries.find(({ citation }) => citation === captured.source.citation);
    assert.ok(entry.content.includes(relevant), question);
    assert.ok(entry.content.includes(neighbour), question);
    assert.equal(result.answer.eyebrow, "Vastust ei leitud", question);
    assert.deepEqual(result.answer.introCitations, [], question);
  }
});

test("a distinct informational question reads its own permitted riverside source", async () => {
  const question = "Mis tähtsus on kaldaäärsetel metsadel maismaaorganismidele ja üleujutuste kaitsele?";
  const riverside = catalogue.find(({ id }) => id === "eu-forest-guide-page-25");
  const { result, calls, captured } = await run(null, [riverside, guide], question, riverside.id);
  assert.equal(calls, 1);
  assert.equal(captured?.general, true);
  assert.ok(captured.pack.entries.some(({ content }) => content.includes("kaitse üleujutuste eest allavoolu")));
  assert.ok(captured.pack.entries.some(({ content }) => content.includes("looduslikke elupaiku ja koridore")));
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("a model cannot invent roles from the admitted modal context", async () => {
  for (const proposal of [invented, subgroup]) {
    const { result, calls, validation } = await run(proposal);
    assert.equal(calls, 1);
    assert.equal(validation?.answer, null);
    assert.equal(result.answer.eyebrow, "Vastust ei leitud");
    assert.deepEqual(result.answer.introCitations, []);
  }
});


test("a genuinely unrelated permitted source cannot support the answer", async () => {
  const other = catalogue.find(({ id }) => id === "eu-forest-guide-page-25");
  const { result, calls } = await run(supported, [other]);
  assert.equal(calls, 0);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("without a model the modal context is not itself published as an answer", async () => {
  const { result, calls, captured } = await run();
  assert.equal(calls, 1);
  assert.equal(captured?.general, true);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("modal reading does not bypass permission, private, time, place or numerical questions", () => {
  assert.equal(allowsGeneralModelReading("Metsas on seened. Kas need võivad olla sümbiondid ja mida need teevad?"), true);
  for (const unsafe of [
    "Metsas on puud. Kas neid võib raiuda ja kuidas raiet korraldatakse?",
    "Metsas on vana tee. Kas siin võib raiuda ja mida edasi teha?",
    "Metsas on puud. Kas lageraie võib toimuda ja kuidas seda teha?",
    "Metsamullas on seened. Kas need võivad mõjutada metsamulda ja kas seadus seda lubab?",
    "Metsamullas on seened. Kas need võivad mõjutada metsamulda ja mitu neid on?",
    "Metsamullas on seened. Kas need võivad mõjutada metsamulda ja millal see toimub?",
    "Minu kinnistul on seened. Kas need võivad mõjutada metsamulda ja mida need teevad?",
    "Soomes on seened. Kas need võivad mõjutada metsamulda ja mis ülesandeid nad täidavad?",
    "Metsas on puit. Kas asutus võib puitu kasutada ja kuidas seda tehakse?",
    "Kas metsast võib lagupuitu välja viia?",
  ]) {
    assert.equal(allowsGeneralModelReading(unsafe), false, unsafe);
    assert.deepEqual(selectGeneralReadingSources(unsafe, [guide]), [], unsafe);
  }
});

test("the public privacy gate runs before the model reader", async () => {
  let calls = 0;
  const result = await searchEnvironmentLive("Kus on Jaan Tamme metsatükk?", {
    searchResults: { items: [guide], evidenceCandidates: [guide], page: 1, pageSize: 12, appliedFilters: filters },
    useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => { calls += 1; return { answer: null, acceptedClaims: [] }; },
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.answer.introCitations, []);
});

test("stale, modified and wrongly bound guide pages cannot become model evidence", () => {
  const stale = Date.now() + 2 * 366 * 24 * 60 * 60 * 1_000;
  assert.deepEqual(selectGeneralReadingSources(query, [guide], { now: stale }), []);
  assert.deepEqual(selectGeneralReadingSources(query, [{ ...guide, content: `${guide.content} Võltsitud lause.` }]), []);
  assert.deepEqual(selectGeneralReadingSources(query, [{ ...guide, _sourcePolicyBinding: "forged" }]), []);
  assert.deepEqual(selectGeneralReadingSources(query, [{ ...guide, evidencePolicy: "route-only", _answerEvidenceEligible: false }]), []);
  assert.deepEqual(selectGeneralReadingSources(query, [{ ...guide, url: guide.url.replace("page=24", "page=25") }]), []);
});
