import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const lawXml = `<?xml version="1.0"?><oigusakt>
<paragrahv id="para3"><kuvatavNr>§ 3.</kuvatavNr><paragrahvPealkiri>Mõisted</paragrahvPealkiri>
<loige><kuvatavNr>(1)</kuvatavNr><tavatekst>Mets on ökosüsteem, mis koosneb metsamaast, sellel kasvavast taimestikust ja seal elunevast loomastikust.</tavatekst></loige>
<loige><kuvatavNr>(2)</kuvatavNr><tavatekst>Metsamaa on maa, mis vastab vähemalt ühele järgmistest nõuetest: 1) on metsamaa kõlvikuna kantud maakatastrisse; 2) on maatükk pindalaga vähemalt 0,1 hektarit.</tavatekst></loige></paragrahv>
<paragrahv id="para28"><kuvatavNr>§ 28.</kuvatavNr><paragrahvPealkiri>Raied</paragrahvPealkiri>
<loige><kuvatavNr>(4)</kuvatavNr><tavatekst>Lubatud on järgmised raied: 1) uuendusraie, mille hulka kuuluvad lage- ja turberaie; 2) hooldusraie, mille hulka kuuluvad valgustusraie, harvendusraie ja sanitaarraie.</tavatekst></loige>
<loige><kuvatavNr>(6)</kuvatavNr><tavatekst>Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist.</tavatekst></loige>
<loige><kuvatavNr>(7)</kuvatavNr><tavatekst>Hooldusraiet tehakse: 1) puude valgustingimuste parandamiseks (valgustusraie); 2) metsa väärtuse tõstmiseks, metsa tiheduse ja koosseisu reguleerimiseks ning lähitulevikus väljalangevate puude puidu kasutamise võimaldamiseks (harvendusraie).</tavatekst></loige></paragrahv>
<paragrahv id="para29"><kuvatavNr>§ 29.</kuvatavNr><paragrahvPealkiri>Lageraie</paragrahvPealkiri>
<loige><kuvatavNr>(1)</kuvatavNr><tavatekst>Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud: 1) seemnepuud ja elujõuline järelkasv; 3) säilikpuud.</tavatekst></loige>
<loige><kuvatavNr>(4)</kuvatavNr><tavatekst>Lageraie on lubatud puistus, mis vastab seaduses nimetatud tingimustele.</tavatekst></loige></paragrahv></oigusakt>`;

const minimums = FOREST_LAWS.map((law) => law.minimumSections);
const version = "112052026020";

before(async () => {
  resetForestLawsForTests();
  FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  await refreshForestLaws({ fetchImpl: async (url) => {
    const title = FOREST_LAWS.find((law) => url.includes(law.actId))?.title || "Metsaseadus";
    const value = url.endsWith("/redaktsioonid")
      ? { kehtivRedaktsioon: version }
      : url.endsWith("/blob-xml")
        ? lawXml
        : { kehtivId: version, grupiId: 1, aktiParameetrid: { pealkiri: title, kehtivuseAlgus: "2020-01-01T00:00:00Z", kehtivuseLopp: "2099-01-01T00:00:00Z" } };
    return new Response(typeof value === "string" ? value : JSON.stringify(value));
  } });
});

after(() => {
  FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
  resetForestLawsForTests();
});

function fixtures() {
  const directory = officialServiceCatalogueDocuments();
  const law = directory.find((source) => source.id === "law-metsaseadus-para29");
  const forest = directory.find((source) => source.id === "law-metsaseadus-para3");
  const purposes = directory.find((source) => source.id === "law-metsaseadus-para28");
  const notice = directory.find((source) => source.id === "forest-notice-guidance");
  assert.ok(law && forest && notice && purposes, "the current laws and reviewed notice sources are available");
  return { directory, law, forest, notice, purposes };
}

function withholdCopy(source) {
  const observedAt = new Date().toISOString();
  const hash = createHash("sha256").update(source.content).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: source.url,
    finalUrl: source.url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(source.url).origin, checkedAt: observedAt },
    html: '<meta name="robots" content="nosnippet"><main><p>Allika sisu.</p></main>',
  });
  return {
    ...source,
    retrieval: "approved-page-hydration",
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

async function search(query, items) {
  return searchEnvironmentLive(query, {
    searchResults: { total: items.length, page: 1, pageSize: 12, items, evidenceCandidates: items },
    useCache: false,
    deadlineAt: Date.now() + 8_000,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => { throw new Error("a reviewed compound template must not call the model"); },
  });
}

function textOf(answer) {
  return [answer.intro, ...(answer.parts || []).map((part) => part.text)].join(" ");
}

function citedSource(response, citations) {
  assert.equal(citations.length, 1);
  return response.sources[citations[0] - 1];
}

function assertSteps(response) {
  const steps = response.answer.parts.filter((part) => part.role === "step");
  assert.deepEqual(steps.map((step) => step.step), [1, 2, 3, 4]);
  for (const step of steps) {
    const source = citedSource(response, step.citations);
    assert.equal(source.id, "forest-notice-guidance");
    assert.ok(source.evidenceExcerpt?.includes(step.text), step.text);
  }
  assert.match(response.answer.note, /ei kinnita konkreetse kinnistu raieluba/iu);
}

test("the natural definition and filing question cites each claim and keeps the filing steps", async () => {
  const { law, notice } = fixtures();
  const response = await search("Mis on lageraie ja kuidas esitada selleks metsateatis?", [notice, law]);
  assert.notEqual(response.answer.eyebrow, "Vastust ei leitud");
  assert.match(response.answer.intro, /^Lageraie korral raiutakse/iu);
  const source = citedSource(response, response.answer.introCitations);
  assert.equal(source.id, law.id);
  assert.match(source.evidenceExcerpt, /Lageraie korral raiutakse/iu);
  assertSteps(response);
  assert.equal(response.clarification, null);
});

test("reversed asks keep filing before the cited definition", async () => {
  const { law, notice } = fixtures();
  const response = await search("Kuidas esitada metsateatist ja mis on lageraie?", [law, notice]);
  assert.match(response.answer.intro, /Metsateatise esitamiseks tuleb Metsaregistris/iu);
  assertSteps(response);
  const definitionAt = response.answer.parts.findIndex((part) => /Lageraie korral raiutakse/iu.test(part.text));
  assert.ok(definitionAt > response.answer.parts.findLastIndex((part) => part.role === "step"));
  assert.equal(citedSource(response, response.answer.parts[definitionAt].citations).id, law.id);
});

test("two definitions retain distinct subjects and their own source citations", async () => {
  const { law, forest } = fixtures();
  const response = await search("Mis on lageraie ja mis on mets lihtsas keeles?", [forest, law]);
  assert.match(response.answer.intro, /Lageraie korral raiutakse/iu);
  assert.equal(citedSource(response, response.answer.introCitations).id, law.id);
  const second = response.answer.parts.find((part) => /^Mets on ökosüsteem/iu.test(part.text));
  assert.ok(second);
  assert.equal(citedSource(response, second.citations).id, forest.id);
});

test("two definitions from one section preserve both independent claims", async () => {
  const { forest } = fixtures();
  const response = await search("Mis on mets? Mida tähendab metsamaa?", [forest]);
  assert.match(response.answer.intro, /^Mets on ökosüsteem/iu);
  const second = response.answer.parts.find((part) => /^Metsamaa on maa/iu.test(part.text));
  assert.ok(second);
  assert.equal(citedSource(response, second.citations).id, forest.id);
});

test("missing or withheld definition evidence leaves the filing steps and names the unsupported part", async () => {
  const { law, notice } = fixtures();
  for (const items of [[notice], [notice, { ...law, _answerEvidenceEligible: false }], [notice, withholdCopy(law)]]) {
    const response = await search("Mis on lageraie ja kuidas esitada selleks metsateatis?", items);
    assertSteps(response);
    assert.doesNotMatch(textOf(response.answer), /Lageraie korral raiutakse/iu);
    assert.match(response.clarification || response.answer.note, /lageraie/iu);
    assert.ok(!response.sources.some((source) => source.id === law.id));
  }
});

test("missing notice evidence leaves the definition and names the unsupported part", async () => {
  const { law, notice } = fixtures();
  for (const items of [[law], [law, withholdCopy(notice)]]) {
    const response = await search("Mis on lageraie ja kuidas esitada selleks metsateatis?", items);
    assert.match(response.answer.intro, /Lageraie korral raiutakse/iu);
    assert.equal(citedSource(response, response.answer.introCitations).id, law.id);
    assert.equal(response.answer.parts.filter((part) => part.role === "step").length, 0);
    assert.match(response.clarification || response.answer.note, /metsateatis/iu);
    assert.ok(!response.sources.some((source) => source.id === notice.id));
  }
});

test("compound ranking retains the current law section in the public page", () => {
  const { directory, law, notice } = fixtures();
  const query = "Mis on lageraie ja kuidas esitada selleks metsateatis?";
  const ranked = rankPublicSearchCandidates(query, directory, { intentDocuments: directory });
  assert.ok(ranked.slice(0, 12).some((source) => source.id === law.id));
  assert.ok(ranked.slice(0, 12).some((source) => source.id === notice.id));
});

test("a comparison, an extra clause, permission and an amount do not open the compound template", async () => {
  const { law, notice } = fixtures();
  for (const query of [
    "Mis vahe on lageraiel ja turberaiel?",
    "Mis on lageraie ja turberaie?",
    "Mis on lageraie ja millal on see lubatud?",
    "Mis on lageraie ja kui palju metsa 2024 raiuti?",
    "Mis on lageraie ja kuidas esitada metsateatist ja millal tohib raiuda?",
    "Mis on lageraie ja kuidas esitada metsateatist naabri isikukoodiga?",
  ]) {
    const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 2, items: [law, notice] } });
    assert.notEqual(draft.evidence.compoundIntent, true, query);
  }
});

test("a private clause keeps the original query under the privacy guard", async () => {
  const { law, notice } = fixtures();
  const response = await search("Mis on lageraie ja milline on Jaan Tamme isikukood?", [law, notice]);
  assert.equal(response.answer.title, "Eraisiku andmeid otsing ei kuva");
  assert.deepEqual(response.sources, []);
});

test("filing with review time stays on the existing complete procedure route", async () => {
  const { notice } = fixtures();
  const response = await search("Kuidas esitada metsateatist ja kui kaua selle menetlemine kestab?", [notice]);
  assertSteps(response);
  assert.match(textOf(response.answer), /15 tööpäeva/iu);
});

function assertComparisonAndDuty(response, expectedFirst) {
  const text = textOf(response.answer);
  assert.notEqual(response.answer.eyebrow, "Vastust ei leitud");
  assert.match(text, /harvendusraiet\s+tehakse[\s\S]*väärtuse tõstmiseks[\s\S]*tiheduse ja koosseisu reguleerimiseks/iu);
  assert.match(text, /uuendusraie[\s\S]*metsa uuendamist või uuenemist/iu);
  assert.match(text, /metsateatis[\s\S]{0,80}mõlema raie/iu);
  assert.match(text, /20 tihumeetrit[\s\S]*kinnisasja kohta aastas/iu);
  assert.doesNotMatch(text, /mõlemal juhul kindlasti|automaatselt lubatud|metsakahjust/iu);
  assert.match(response.answer.intro, expectedFirst);
  const purposes = response.sources.find((source) => source.id === "law-metsaseadus-para28");
  assert.ok(purposes);
  assert.match(purposes.evidenceExcerpt, /Uuendusraiet tehakse/iu);
  assert.match(purposes.evidenceExcerpt, /väärtuse tõstmiseks[\s\S]*harvendusraie/iu);
  const notice = response.sources.find((source) => source.id === "forest-notice-guidance");
  assert.ok(notice);
  assert.match(notice.evidenceExcerpt, /Metsateatis esitatakse/iu);
  assert.match(notice.evidenceExcerpt, /20 tihumeetrit/iu);
  const claims = [
    { text: response.answer.intro, citations: response.answer.introCitations },
    ...response.answer.parts,
  ];
  assert.ok(claims.filter((claim) => /harvendusraie|uuendusraie/iu.test(claim.text))
    .every((claim) => claim.citations.some((citation) => response.sources[citation - 1]?.id === purposes.id)));
  const duty = claims.find((claim) => /metsateatis[\s\S]{0,80}mõlema raie/iu.test(claim.text));
  assert.ok(duty?.citations.some((citation) => response.sources[citation - 1]?.id === notice.id));
  assert.ok(duty?.citations.some((citation) => response.sources[citation - 1]?.id === purposes.id));
  assert.ok(claims.filter((claim) => /20 tihumeetrit/iu.test(claim.text))
    .every((claim) => claim.citations.some((citation) => response.sources[citation - 1]?.id === notice.id)));
}

test("a comparison and notice requirement keep both source-backed purposes and exceptions", async () => {
  const { purposes, notice } = fixtures();
  const query = "Mille poolest erineb harvendusraie uuendusraiest ja kas mõlema jaoks on vaja metsateatist?";
  const response = await search(query, [notice, purposes]);
  assertComparisonAndDuty(response, /harvendusraie|uuendusraie/iu);
  assert.equal(response.clarification, null);
});

test("the reversed notice and comparison preserve the asked order", async () => {
  const { purposes, notice } = fixtures();
  const query = "Kas mõlema puhul on metsateatis vajalik? Mis vahe on harvendusraiel ja uuendusraiel?";
  const response = await search(query, [purposes, notice]);
  assertComparisonAndDuty(response, /metsateatis[\s\S]{0,80}mõlema raie/iu);
  assert.equal(response.clarification, null);
});

test("a notice question naming both comparison subjects retains the same order", async () => {
  const { purposes, notice } = fixtures();
  const query = "Kas harvendusraieks ja uuendusraieks on vaja metsateatist? Mille poolest erineb harvendusraie uuendusraiest?";
  const response = await search(query, [purposes, notice]);
  assertComparisonAndDuty(response, /metsateatis[\s\S]{0,80}mõlema raie/iu);
});

test("a notice question naming a different subject does not enter the compound route", async () => {
  const { purposes, notice } = fixtures();
  const query = "Kas sanitaarraieks ja uuendusraieks on vaja metsateatist? Mille poolest erineb harvendusraie uuendusraiest?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 2, items: [purposes, notice] } });
  assert.notEqual(draft.evidence.compoundIntent, true);
});

test("a notice requirement with a separate permission clause cannot become a generic rule", async () => {
  const { purposes, notice } = fixtures();
  const query = "Mis vahe on harvendusraiel ja uuendusraiel? Kas mõlema puhul on metsateatis vajalik ja see lubatud?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 2, items: [purposes, notice] } });
  assert.notEqual(draft.evidence.compoundIntent, true);
});

test("a missing or wrong comparison subject retains the grounded notice rule only", async () => {
  const { purposes, notice } = fixtures();
  const wrongSubject = { ...purposes, content: purposes.content.replaceAll("harvendusraie", "sanitaarraie") };
  for (const items of [[notice], [notice, wrongSubject]]) {
    const response = await search("Mis vahe on harvendusraiel ja uuendusraiel ning kas mõlemal on vaja metsateatist?", items);
    assert.match(textOf(response.answer), /Metsateatis esitatakse/iu);
    assert.match(textOf(response.answer), /20 tihumeetrit/iu);
    assert.doesNotMatch(textOf(response.answer), /väärtuse tõstmiseks/iu);
    assert.match(response.clarification || "", /harvendusraie/iu);
  }
});

test("a missing notice source retains both distinct purposes and identifies the gap", async () => {
  const { purposes } = fixtures();
  const response = await search("Mis vahe on harvendusraiel ja uuendusraiel ning kas mõlemal on vaja metsateatist?", [purposes]);
  const text = textOf(response.answer);
  assert.match(text, /harvendusraie/iu);
  assert.match(text, /Uuendusraiet tehakse/iu);
  assert.doesNotMatch(text, /Metsateatis esitatakse/iu);
  assert.match(response.clarification || "", /metsateatis/iu);
});

test("the notice conclusion is withheld when its annual exception is not visible", async () => {
  const { purposes, notice } = fixtures();
  const incomplete = {
    ...notice,
    content: notice.content.replace(/Keskkonnaameti kehtiva juhise järgi võib metsaomanik metsateatist esitamata raiuda kuni 20 tihumeetrit puitu kinnisasja kohta aastas\./u, ""),
  };
  const response = await search("Mis vahe on harvendusraiel ja uuendusraiel ning kas mõlemal on vaja metsateatist?", [purposes, incomplete]);
  assert.match(textOf(response.answer), /harvendusraiet\s+tehakse/iu);
  assert.doesNotMatch(textOf(response.answer), /metsateatis[\s\S]{0,80}mõlema raie/iu);
  assert.match(response.clarification || "", /metsateatis/iu);
});

test("an impact comparison cannot be replaced with a comparison of purposes", async () => {
  const { purposes, notice } = fixtures();
  const query = "Mis vahe on harvendusraiel ja uuendusraiel elurikkuse mõjule ning kas mõlemal on vaja metsateatist?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 2, items: [purposes, notice] } });
  assert.notEqual(draft.evidence.compoundIntent, true);
});

test("the public job emits the same cited comparison and notice answer with the model off", async () => {
  const { purposes, notice } = fixtures();
  const question = "Mille poolest erineb harvendusraie uuendusraiest ja kas mõlema jaoks on vaja metsateatist?";
  const items = [notice, purposes];
  const listing = { total: items.length, page: 1, pageSize: 12, items, evidenceCandidates: items };
  const events = [];
  let modelCalls = 0;
  const run = createSearchJobRun({
    kind: "search",
    scope: { question, retrievalQuery: question, page: 1, pageSize: 12, filters: {}, blockedAssessment: null },
    clientKey: "test",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    answerSearch: (options) => searchEnvironmentLive(question, {
      ...options,
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => { modelCalls += 1; throw new Error("model must stay off"); },
    }),
    fallbackAnswer: () => ({ answer: { eyebrow: "Vastust ei leitud" }, sources: [] }),
    blockedPayload: () => ({ searchResults: { items: [] } }),
    publishListing: publicSearchListing,
    emptyListing: () => ({ items: [] }),
    flow: streamListingThenAnswer,
    listingDeadline: (now) => now + 8_000,
    listingWindow: () => 1_000,
    answerDeadline: (now) => now + 8_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  assert.ok(events.some((event) => event.type === "results"));
  const response = events.find((event) => event.type === "answer")?.payload.result;
  assert.ok(response);
  assert.equal(modelCalls, 0);
  assertComparisonAndDuty(response, /harvendusraie|uuendusraie/iu);
});
