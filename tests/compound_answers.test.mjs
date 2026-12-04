import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const lawXml = `<?xml version="1.0"?><oigusakt>
<paragrahv id="para3"><kuvatavNr>§ 3.</kuvatavNr><paragrahvPealkiri>Mõisted</paragrahvPealkiri>
<loige><kuvatavNr>(1)</kuvatavNr><tavatekst>Mets on ökosüsteem, mis koosneb metsamaast, sellel kasvavast taimestikust ja seal elunevast loomastikust.</tavatekst></loige>
<loige><kuvatavNr>(2)</kuvatavNr><tavatekst>Metsamaa on maa, mis vastab vähemalt ühele järgmistest nõuetest: 1) on metsamaa kõlvikuna kantud maakatastrisse; 2) on maatükk pindalaga vähemalt 0,1 hektarit.</tavatekst></loige></paragrahv>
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
  const notice = directory.find((source) => source.id === "forest-notice-guidance");
  assert.ok(law && forest && notice, "the current law and reviewed notice sources are available");
  return { directory, law, forest, notice };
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
  assert.match(response.answer.intro, /Esitamise sammud Metsaregistris/iu);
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
