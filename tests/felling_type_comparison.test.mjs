import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { comparisonSubjects, plainFellingTypeComparisonSubjects } from "../server/comparison_query.mjs";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const naturalQuestion = "Kas lageraie ja uuendusraie on üks ja sama asi, ja mis vahe neil on harvendusraiega?";
const renewalTypes = "uuendusraie, mille hulka kuuluvad lage- ja turberaie";
// Metsaseadus § 28(4) point 2, including the two stand diameter qualifiers.
const thinningType = "hooldusraie, mille hulka kuuluvad valgustusraie kuni 8-sentimeetrilise keskmise rinnasdiameetriga puistus, harvendusraie 8-sentimeetrilise ja suurema keskmise rinnasdiameetriga puistus ning sanitaarraie";
const renewalPurpose = "Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist.";
const lightingPurpose = "puude valgus- ja toitetingimuste parandamiseks ning metsa liigilise koosseisu kujundamiseks (valgustusraie)";
const thinningPurpose = "metsa väärtuse tõstmiseks, metsa tiheduse ja koosseisu reguleerimiseks ning lähitulevikus väljalangevate puude puidu kasutamise võimaldamiseks (harvendusraie)";
const clearcutActivity = "Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud: 1) seemnepuud ja elujõuline järelkasv; 3) säilikpuud.";
const xml = `<?xml version="1.0"?><oigusakt>
<paragrahv id="para28"><kuvatavNr>§ 28.</kuvatavNr><paragrahvPealkiri>Raied</paragrahvPealkiri>
<loige><kuvatavNr>(4)</kuvatavNr><tavatekst>Lubatud on järgmised raied:</tavatekst>
<punkt><kuvatavNr>1)</kuvatavNr><tavatekst>${renewalTypes};</tavatekst></punkt>
<punkt><kuvatavNr>2)</kuvatavNr><tavatekst>${thinningType};</tavatekst></punkt>
<punkt><kuvatavNr>3)</kuvatavNr><tavatekst>valikraie.</tavatekst></punkt></loige>
<loige><kuvatavNr>(6)</kuvatavNr><tavatekst>${renewalPurpose}</tavatekst></loige>
<loige><kuvatavNr>(7)</kuvatavNr><tavatekst>Hooldusraiet tehakse:</tavatekst>
<punkt><kuvatavNr>1)</kuvatavNr><tavatekst>${lightingPurpose};</tavatekst></punkt>
<punkt><kuvatavNr>2)</kuvatavNr><tavatekst>${thinningPurpose};</tavatekst></punkt>
<punkt><kuvatavNr>3)</kuvatavNr><tavatekst>metsa sanitaarse seisundi parandamiseks (sanitaarraie).</tavatekst></punkt></loige></paragrahv>
<paragrahv id="para29"><kuvatavNr>§ 29.</kuvatavNr><paragrahvPealkiri>Lageraie</paragrahvPealkiri>
<loige><kuvatavNr>(1)</kuvatavNr><tavatekst>${clearcutActivity}</tavatekst></loige></paragrahv></oigusakt>`;

const minimums = FOREST_LAWS.map((law) => law.minimumSections);
const version = "112052026020";
let raied;
let lageraie;

before(async () => {
  resetForestLawsForTests();
  FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  assert.equal(await refreshForestLaws({ fetchImpl: async (url) => {
    const title = FOREST_LAWS.find((law) => url.includes(law.actId))?.title;
    if (url.endsWith("/redaktsioonid")) return Response.json({ kehtivRedaktsioon: version });
    if (url.endsWith("/blob-xml")) return new Response(xml);
    return Response.json({ kehtivId: version, grupiId: 1, aktiParameetrid: { pealkiri: title, kehtivuseAlgus: "2020-01-01T00:00:00Z" } });
  } }), true);
  const directory = officialServiceCatalogueDocuments();
  raied = directory.find((source) => source.id === "law-metsaseadus-para28");
  lageraie = directory.find((source) => source.id === "law-metsaseadus-para29");
  assert.ok(raied && lageraie);
});

after(() => {
  FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
  resetForestLawsForTests();
});

const news = {
  id: "felling-news",
  title: "Lageraie, uuendusraie ja harvendusraie viimastes uudistes",
  summary: "Uued uudised metsamajanduse valdkonnas.",
  url: "https://kliimaministeerium.ee/uudised/raied",
  sourceTier: "official",
  evidencePolicy: "route-only",
  _answerEvidenceEligible: false,
};

function withCopyDirective(source, directive) {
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
    html: `<meta name="robots" content="${directive}"><main><p>Allika sisu.</p></main>`,
  });
  return { ...source, retrieval: "approved-page-hydration", _contentHash: hash, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy) };
}

function approvedSupplement(content) {
  const url = "https://keskkonnaamet.ee/metsandus/test_supplement";
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  const hash = createHash("sha256").update(content).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "test fixture permission" },
    html: `<main><p>${content}</p></main>`,
  });
  return {
    id: "test_supplement",
    title: "Metsakaitse juhend",
    url,
    organization: "Keskkonnaamet",
    sourceTier: "official",
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
    content,
    summary: content,
  };
}

async function search(query, items, evidenceCandidates = items) {
  let modelCalls = 0;
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, page: 1, pageSize: 12, items, evidenceCandidates },
    useCache: false,
    deadlineAt: Date.now() + 8_000,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => { modelCalls += 1; throw new Error("comparison should not need a model"); },
  });
  assert.equal(modelCalls, 0);
  return response;
}

function claims(response) {
  return [{ text: response.answer.intro, citations: response.answer.introCitations }, ...response.answer.parts];
}

function citedWitness(response, claimPattern, source, witness) {
  const claim = claims(response).find(({ text }) => claimPattern.test(text));
  assert.ok(claim, `missing answer for ${claimPattern}`);
  const cited = claim.citations.map((citation) => response.sources.find((item) => item.citation === citation));
  assert.ok(cited.some((item) => item?.url === source.url && item.evidenceExcerpt?.includes(witness)), witness);
}

test("natural three way felling comparisons promote the current statute and explain the legal distinction", async () => {
  for (const query of [
    naturalQuestion,
    "Kas uuendusraie tähendab sama mis lageraie? Mille poolest erinevad need harvendusraiest?",
    "Võrdle lageraiete, harvendusraiete ja uuendusraiete eesmärke.",
    "Kuidas eristada harvendusraiet, uuendusraiet ja lageraiet lihtsas keeles?",
    "Kas lageraie läheb uuendusraie alla ning mille poolest erineb see harvendusraiest?",
    "Kas lageraie liigitub uuendusraie alla ning kuidas erineb see harvendusraiest?",
    "Kas lageraie on uuendusraie üks vorm ja kuidas see erineb harvendusraiest?",
    "Mille poolest erineb harvendusraie lageraiest ja kas viimane on uuendusraie osa?",
    "Kas lageraie kuulub uuendusraiete hulka ja millest harvendusraie selle poolest erineb?",
  ]) {
    assert.equal(comparisonSubjects(query).length, 3, query);
    const items = rankPublicSearchCandidates(query, [news], { intentDocuments: [raied, lageraie] });
    assert.equal(items[0].id, raied.id, query);
    assert.equal(items.filter((item) => item.url === raied.url).length, 1, query);
    const response = await search(query, items);
    citedWitness(response, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
    citedWitness(response, /metsa uuendamist või uuenemist/iu, raied, renewalPurpose);
    citedWitness(response, /harvendusraie.*hooldusraie/iu, raied, thinningType);
    citedWitness(response, /harvendusraiet.*tiheduse ja koosseisu/iu, raied, thinningPurpose);
    assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), /\d|rinnasdiameet/iu);
    assert.equal(response.clarification, null, query);
    assert.equal(response.sources.some((source) => source.id === news.id), false);
  }
});

test("a stand-care comparison in an ordinary scenario uses the current visible law", async () => {
  const query = "Noores puistus kuused ja kased kasvavad lähestikku. Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib noore metsa hooldamiseks?";
  const response = await search(query, [raied]);
  const text = claims(response).map((claim) => claim.text).join(" ");
  assert.match(text, /valgustusraie/iu);
  assert.match(text, /harvendusraie/iu);
  assert.match(text, /valgus/iu);
  assert.match(text, /tiheduse ja koosseisu/iu);
  assert.match(text, /8.sentimeetrilise/iu);
  assert.match(response.clarification, /puistu.*rinnasdiameet/iu);
  assert.doesNotMatch(text, /sinu metsas.*(?:tohib|lubatud)/iu);
  citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
});

test("a second suitability question gets the conditional rule and an honest missing measurement", async () => {
  const query = "Noores puistus kuused ja kased kasvavad lähestikku. Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib noore metsa hooldamiseks?";
  const response = await search(query, [raied]);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.clarification, /puistu.*keskmist rinnasdiameetrit/iu);
  assert.match(response.clarification, /valgustusraie[\s\S]*kuni 8\s*cm/iu);
  assert.match(response.clarification, /harvendusraie[\s\S]*alates 8\s*cm/iu);
  assert.match(response.clarification, /eesmärk/iu);
  assert.match(response.clarification, /ei kinnita.*raie lubatavust/iu);
  citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
  const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 1, items: [raied] } });
  assert.equal(draft.evidence.missingFacets?.[0]?.label, "sobiv raieviis");
});

const lightFitsPurpose = /Kui eesmärk on .*valgustingimusi, vastab sellele eesmärgile valgustusraie/iu;
const densityFitsPurpose = /Kui eesmärk on .*tihedust, vastab sellele eesmärgile harvendusraie/iu;
const comparisonAndFit = "Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib noore puistu hooldamiseks?";

test("stand care purpose is applied to a light problem without deciding what may be cut", async () => {
  for (const query of [
    "Väikesed kuused kipuvad kaskede vahele varju jääma. Mis vahe on valgustusraiel ja harvendusraiel ning kumb käib noore metsa hooldamise kohta?",
    `Tihedalt kasvavad puud varjutavad noori mände. ${comparisonAndFit}`,
    "Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib puude valgusolude parandamiseks?",
  ]) {
    const response = await search(query, [raied]);
    citedWitness(response, lightFitsPurpose, raied, lightingPurpose);
    citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
    citedWitness(response, /harvendusraiet.*tiheduse ja koosseisu/iu, raied, thinningPurpose);
    assert.equal(response.answer.eyebrow, "Osaline vastus", query);
    assert.match(response.clarification, /keskmist rinnasdiameetrit/iu, query);
    assert.match(response.clarification, /Täpselt 8 cm on mõlema kirjelduse piir/iu, query);
    assert.match(response.clarification, /ei kinnita.*raie lubatavust/iu, query);
  }
});

test("stand care purpose follows a stated density objective rather than the trees involved", async () => {
  const response = await search(`Kased varjutavad kuuski. Minu eesmärk on vähendada puistu tihedust. ${comparisonAndFit}`, [raied]);
  citedWitness(response, densityFitsPurpose, raied, thinningPurpose);
  citedWitness(response, /valgustusraiet.*valgus/iu, raied, lightingPurpose);
  assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), lightFitsPurpose);
  assert.match(response.clarification, /keskmist rinnasdiameetrit/iu);
});

test("stand care purpose is not inferred from age, shared goals, negated shade or conflicting measurement", async () => {
  for (const background of [
    "Puistu on noor ning seal kasvavad kuused ja kased.",
    "Eesmärk on kujundada puistu liigilist koosseisu.",
    "Lehtpuud varjutavad maad, kuid mitte noori okaspuid.",
    "Soovin parandada valgusolusid ja vähendada puistu tihedust.",
    "Puistu keskmine rinnasdiameeter on 12 cm. Kased varjutavad kuuski.",
  ]) {
    const response = await search(`${background} ${comparisonAndFit}`, [raied]);
    const text = claims(response).map((claim) => claim.text).join(" ");
    assert.doesNotMatch(text, lightFitsPurpose, background);
    assert.doesNotMatch(text, densityFitsPurpose, background);
    citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
  }
});

test("stand care purpose needs both visible purpose witnesses and a request about applicability", async () => {
  const background = "Lehtpuud varjutavad noori okaspuid.";
  for (const [missing, retained] of [[lightingPurpose, thinningPurpose], [thinningPurpose, lightingPurpose]]) {
    const partial = { ...raied, content: raied.content.replace(missing, "") };
    const response = await search(`${background} ${comparisonAndFit}`, [partial]);
    assert.equal(response.answer.eyebrow, "Osaline vastus");
    assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), lightFitsPurpose);
    const cited = response.sources.find((source) => source.url === raied.url);
    assert.ok(cited?.evidenceExcerpt.includes(retained));
    assert.ok(!cited.evidenceExcerpt.includes(missing));
  }
  const closed = "Mis vahe on valgustusraiel ja harvendusraiel?";
  const backgroundAnswer = await search(`${background} ${closed}`, [raied]);
  const closedAnswer = await search(closed, [raied]);
  assert.deepEqual(claims(backgroundAnswer), claims(closedAnswer));
  assert.equal(backgroundAnswer.clarification, null);
});

test("a stated stand diameter is applied conditionally when the question order is reversed", async () => {
  for (const [diameter, expected] of [[6, /valgustusraie/iu], [12, /harvendusraie/iu]]) {
    const query = `Puistu keskmine rinnasdiameeter on ${diameter} cm. Kumb sobib noore puistu hooldamiseks? Mis vahe on harvendusraiel ja valgustusraiel?`;
    const response = await search(query, [raied]);
    assert.equal(response.answer.eyebrow, "Osaline vastus");
    assert.match(response.clarification, new RegExp(`${diameter}\\s*cm`, "iu"));
    assert.match(response.clarification, expected);
    assert.match(response.clarification, /eesmärk/iu);
    assert.match(response.clarification, /ei kinnita.*raie lubatavust/iu);
    citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
  }
});

test("a boundary value and a tree height do not become an exclusive stand decision", async () => {
  const atBoundary = await search("Puistu keskmine rinnasdiameeter on 8 cm. Mis vahe on valgustusraiel ja harvendusraiel ning milline sobib noore metsa hoolduseks?", [raied]);
  assert.match(atBoundary.clarification, /8\s*cm[\s\S]*mõlema/iu);
  const height = await search("Puistu keskmine kõrgus on 6 cm. Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib hoolduseks?", [raied]);
  assert.match(height.clarification, /keskmist rinnasdiameetrit/iu);
  assert.doesNotMatch(height.clarification, /6\s*cm[\s\S]*valgustusraie/iu);
});

test("a different comparison and an unrelated follow-up stay visibly partial", async () => {
  const different = await search("Mis vahe on uuendusraiel ja harvendusraiel ning kumb sobib noorele puistule?", [raied]);
  assert.equal(different.answer.eyebrow, "Osaline vastus");
  assert.match(different.clarification, /sobiv|sobivust/iu);
  assert.doesNotMatch(different.clarification, /kuni 8\s*cm/iu);
  const other = await search("Mis vahe on valgustusraiel ja harvendusraiel ning kuidas saan toetust?", [raied]);
  assert.equal(other.answer.eyebrow, "Osaline vastus");
  assert.match(other.clarification, /toetust/iu);
});

test("the ordinary standalone path admits the independently supported passage", async () => {
  const spring = "Kuuse-kooreüraski kevadine lendlus algab tavaliselt aprillis, kui õhutemperatuur tõuseb piisavalt kõrgele.";
  const source = approvedSupplement(`${spring} Metsakaitse vaatlustes jälgitakse mardikate aktiivsust ja ilmastikutingimusi.`);
  const draft = await createPortalDraft("Millal algab kuuse-kooreüraski lendlus?", {
    deadlineAt: Date.now(),
    searchResults: { total: 2, items: [raied, source], evidenceCandidates: [raied, source] },
  });
  assert.match(draft.answer.intro, /kuuse-kooreüraski.*aprillis/iu);
});

test("an independent supported question retains both cited answers in either order", async () => {
  const spring = "Kuuse-kooreüraski kevadine lendlus algab tavaliselt aprillis, kui õhutemperatuur tõuseb piisavalt kõrgele.";
  const source = approvedSupplement(`${spring} Metsakaitse vaatlustes jälgitakse mardikate aktiivsust ja ilmastikutingimusi.`);
  for (const [query, first] of [
    ["Mis vahe on valgustusraiel ja harvendusraiel? Millal algab kuuse-kooreüraski lendlus?", /valgustusraie/iu],
    ["Millal algab kuuse-kooreüraski lendlus? Mis vahe on valgustusraiel ja harvendusraiel?", /kuuse-kooreüraski/iu],
  ]) {
    const response = await search(query, [raied, source]);
    assert.equal(response.clarification, null, query);
    assert.match(response.answer.intro, first, query);
    citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
    citedWitness(response, /kuuse-kooreüraski.*aprillis/iu, source, spring);
  }
});

test("another independently sourced topic is merged without a topic-specific route", async () => {
  const fact = "Metsas talletub süsinik puude tüvedes ja juurtes ning mullas.";
  const source = approvedSupplement(`${fact} Süsiniku talletumine oleneb metsa ja mulla omadustest.`);
  for (const [query, first] of [
    ["Mis vahe on valgustusraiel ja harvendusraiel? Kus talletub metsas süsinik?", /valgustusraie/iu],
    ["Kus talletub metsas süsinik? Mis vahe on valgustusraiel ja harvendusraiel?", /süsinik/iu],
  ]) {
    const response = await search(query, [raied, source]);
    assert.equal(response.clarification, null, query);
    assert.match(response.answer.intro, first, query);
    citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
    citedWitness(response, /süsinik.*tüvedes/iu, source, fact);
  }
});

test("a missing quantity in either question order remains explicitly unanswered", async () => {
  const supplements = [
    approvedSupplement("Eestis raiuti 2024. aastal metsa ning metsaraiete tulemused avaldatakse aastaraamatus."),
    approvedSupplement("2024. aasta aruandes märgiti, et 2023. aastal raiuti Eestis 3,2 miljonit tihumeetrit metsa."),
  ];
  for (const query of [
    "Mis vahe on valgustusraiel ja harvendusraiel? Kui palju metsa Eestis 2024. aastal raiuti?",
    "Kui palju metsa Eestis 2024. aastal raiuti? Mis vahe on valgustusraiel ja harvendusraiel?",
  ]) {
    for (const source of supplements) {
      const response = await search(query, [raied, source]);
      assert.equal(response.answer.eyebrow, "Osaline vastus", query);
      assert.match(response.clarification, /kui palju/iu, query);
      citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
      assert.ok(!claims(response).some(({ text }) => /202[34]|3[,.]2/iu.test(text)), query);
    }
  }
});

test("an unrelated question without its own permitted answer keeps the sourced comparison partial", async () => {
  const spring = "Kuuse-kooreüraski kevadine lendlus algab tavaliselt aprillis, kui õhutemperatuur tõuseb piisavalt kõrgele.";
  const source = approvedSupplement(`${spring} Metsakaitse vaatlustes jälgitakse mardikate aktiivsust ja ilmastikutingimusi.`);
  const wrong = approvedSupplement("Männikärsaka kevadine lendlus algab tavaliselt aprillis, kui õhutemperatuur tõuseb piisavalt kõrgele.");
  for (const query of [
    "Mis vahe on valgustusraiel ja harvendusraiel? Millal algab kuuse-kooreüraski lendlus?",
    "Millal algab kuuse-kooreüraski lendlus? Mis vahe on valgustusraiel ja harvendusraiel?",
  ]) {
    for (const items of [[raied], [raied, withCopyDirective(source, "nosnippet")], [raied, wrong]]) {
      const response = await search(query, items);
      assert.equal(response.answer.eyebrow, "Osaline vastus", query);
      assert.match(response.clarification, /kuuse-kooreüraski.*lendlus/iu, query);
      citedWitness(response, /8.sentimeetrilise/iu, raied, thinningType);
      assert.ok(!claims(response).some(({ text }) => /kuuse-kooreüraski.*aprillis/iu.test(text)), query);
    }
  }
});

test("a protected area question does not receive a general stand suitability decision", async () => {
  const query = "Kaitsealal kasvab noor puistu. Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib kaitsealal?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now(), searchResults: { total: 1, items: [raied] } });
  assert.doesNotMatch(draft.clarification || "", /valgustusraie[\s\S]*kuni 8\s*cm/iu);
  assert.doesNotMatch([draft.answer.intro, ...draft.answer.parts.map((part) => part.text)].join(" "), /sobib.*(?:valgustus|harvendus)/iu);
});

test("a narrative before a single comparison does not fabricate a second question", async () => {
  const response = await search("Noores metsas kasvavad kuused. Mis vahe on valgustusraiel ja harvendusraiel?", [raied]);
  assert.equal(response.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(response.clarification, null);
});

test("a stand-care comparison cannot use a law whose source withholds its text", async () => {
  const query = "Noores puistus kuused ja kased kasvavad lähestikku. Mis vahe on valgustusraiel ja harvendusraiel ning kumb sobib noore metsa hooldamiseks?";
  const response = await search(query, [withCopyDirective(raied, "nosnippet")]);
  assert.deepEqual(response.answer.introCitations || [], []);
  assert.deepEqual(response.answer.parts || [], []);
});

test("felling comparisons with restrictions or recommendations do not use the plain taxonomy answer", () => {
  for (const query of [
    "Kas lageraie läheb uuendusraie alla ja millised piirangud kehtivad harvendusraiele?",
    "Kas lageraie on uuendusraie osa ja kas soovitad harvendusraiet?",
    "Millest erineb harvendusraie lageraiest, kui uuendusraie on kaitsealal lubatud?",
  ]) {
    assert.deepEqual(plainFellingTypeComparisonSubjects(query), [], query);
  }
});

test("a membership question does not need explicit comparison words", async () => {
  for (const query of [
    "Kas lageraie on uuendusraie?",
    "Kas lageraie on üks uuendusraie liik?",
    "Kas uuendusraieks loetakse lageraiet?",
    "Kas lageraie läheb uuendusraie alla?",
  ]) {
    const items = rankPublicSearchCandidates(query, [news], { intentDocuments: [raied] });
    const response = await search(query, items);
    citedWitness(response, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
    assert.equal(response.clarification, null, query);
  }
});

test("same felling questions accept the generic noun in different cases", async () => {
  for (const query of [
    "Kas lageraie ja uuendusraie on sama raie?",
    "Kas lageraied ja uuendusraied on samad raied?",
  ]) {
    assert.deepEqual(comparisonSubjects(query), ["lageraie", "uuendusraie"], query);
    const items = rankPublicSearchCandidates(query, [news], { intentDocuments: [raied] });
    const response = await search(query, items);
    citedWitness(response, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
    assert.equal(response.clarification, null, query);
  }
});

test("a family passage answers membership but cannot supply a requested purpose", async () => {
  const familyOnly = { ...raied, content: `(4) Lubatud on järgmised raied: 1) ${renewalTypes};` };
  const membership = await search("Kas lageraie on uuendusraie?", [familyOnly]);
  citedWitness(membership, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
  assert.equal(membership.clarification, null);

  const question = "Võrdle lageraie ja uuendusraie eesmärke.";
  const partial = await search(question, [familyOnly]);
  citedWitness(partial, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
  assert.match(partial.clarification, /uuendusraie eesmärki/iu);
  assert.doesNotMatch(claims(partial).map(({ text }) => text).join(" "), /uuenemist|uuendamist/iu);

  const complete = await search(question, [raied]);
  citedWitness(complete, /uuendusraiet tehakse.*metsa uuendamist või uuenemist/iu, raied, renewalPurpose);
  assert.equal(complete.clarification, null);
  assert.doesNotMatch(claims(complete).map(({ text }) => text).join(" "), /lageraiet tehakse|lageraie eesmärk/iu);
});

test("missing thinning passages retain the cited family relationship without filling the gap with news", async () => {
  const partial = { ...raied, content: `(4) Lubatud on järgmised raied: 1) ${renewalTypes}; (6) ${renewalPurpose}` };
  const response = await search(naturalQuestion, [news, partial]);
  citedWitness(response, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
  assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), /harvendusraie/iu);
  assert.match(response.clarification, /harvendusraie/iu);
});

test("the maintenance category needs the full visible point, not just the occurrence of thinning", async () => {
  const truncatedAt = raied.content.indexOf(thinningType) + thinningType.indexOf("harvendusraie") + "harvendusraie".length;
  assert.ok(truncatedAt > 0);
  const cap = raied.summary.length + truncatedAt;
  const outsidePoint = {
    ...raied,
    content: `(4) Lubatud on järgmised raied: 1) ${renewalTypes}; 2) hooldusraie, mille hulka kuuluvad valgustusraie ja sanitaarraie; 3) harvendusraie. (6) ${renewalPurpose}`,
  };
  for (const source of [withCopyDirective(raied, `max-snippet:${cap}`), outsidePoint]) {
    const response = await search(naturalQuestion, [source]);
    citedWitness(response, /uuendusraie.*(?:laiem|hõlmab).*lagerai.*turberai/iu, raied, renewalTypes);
    assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), /harvendusraie.*hooldusraie/iu);
    assert.match(response.clarification, /harvendusraie/iu);
    assert.ok(response.sources.every((item) => (item.evidenceExcerpt?.length || 0) <= cap));
  }
});

test("a missing or withheld family passage cannot turn the clearcut definition into an equivalence answer", async () => {
  for (const sources of [
    [lageraie, withCopyDirective(raied, "nosnippet")],
    [lageraie, { ...raied, content: raied.content.replace(renewalTypes, "uuendusraie, mille hulka kuulub turberaie") }],
  ]) {
    const response = await search(naturalQuestion, [news, ...sources]);
    citedWitness(response, /lageraie korral raiutakse/iu, lageraie, "Lageraie korral raiutakse");
    assert.doesNotMatch(claims(response).map(({ text }) => text).join(" "), /uuendusraie.*(?:laiem|hõlmab)/iu);
    assert.match(response.clarification, /lageraie.*uuendusraie/iu);
    if (sources[1].retrieval === "approved-page-hydration") assert.equal(response.sources.some((source) => source.id === raied.id), false);
    else citedWitness(response, /harvendusraiet.*tiheduse ja koosseisu/iu, raied, thinningPurpose);
  }
});

test("hidden, filtered and off topic law rows cannot support a taxonomy answer", async () => {
  const hidden = await search(naturalQuestion, [news], [news, raied]);
  assert.deepEqual(hidden.answer.introCitations, []);
  assert.deepEqual(hidden.answer.parts, []);
  for (const [query, filters] of [
    [naturalQuestion, { category: "not-the-law-category" }],
    ["Kuidas erinevad lageraie ja harvendusraie kaitsealal?", {}],
    ["Mis vahe on uuendusraie ja harvendusraie mõjul elurikkusele?", {}],
    ["Mis vahe on lageraiel ja harvendusraiel ning millal on need lubatud?", {}],
  ]) {
    const ranked = rankPublicSearchCandidates(query, [news], { intentDocuments: [raied], filters });
    assert.equal(ranked.some((source) => source.id === raied.id), false, query);
  }
});
