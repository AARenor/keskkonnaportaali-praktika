import assert from "node:assert/strict";
import test from "node:test";
import { answersNoticeQualifiers } from "../server/answer_coverage.mjs";
import { OFFICIAL_CITATION_ORIGINS, officialCitationUrlEligibility } from "../server/citation-policy.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { composeOfficialServiceNavigationResponse } from "../server/search_response.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const catalogue = officialServiceCatalogueDocuments();
const FORMS = "https://keskkonnaamet.ee/taotlused-aruanded/elusloodus-looduskaitse/metsanduse-taotlused";
const FORM = "https://keskkonnaamet.ee/sites/default/files/documents/2021-05/Taotlus_metsakaitseekspertiisiks_lisa_4.pdf";
const ADVICE = "https://keskkonnaamet.ee/elusloodus-looduskaitse/metsandus";
const CONSULTANTS = "https://www.eramets.ee/konsulentide_nimekiri/";
const PARTICIPATION = "https://rmk.ee/raagi-kaasa/";
const REGISTER = "https://register.metsad.ee/";

for (const [query, url, actionUrl, direction] of [
  ["Kust saan ligi Metsaportaalile?", REGISTER, REGISTER, /Ava Metsaportaal/u],
  ["Kus on Metsaportaal?", REGISTER, REGISTER, /Ava Metsaportaal/u],
  ["Palun anna Metsaportaali link.", REGISTER, REGISTER, /Ava Metsaportaal/u],
  ["Kuhu saan metsateatise esitada?", REGISTER, REGISTER, /Metsateatise esitamiseks ava Metsaportaal/u],
  ["Kuhu saaksin metsateatise esitada?", REGISTER, REGISTER, /Metsateatise esitamiseks ava Metsaportaal/u],
  ["Kuhu saan metsateatise esitada, kui tahan seda teha veebis?", REGISTER, REGISTER, /Metsateatise veebis esitamiseks ava Metsaportaal/u],
  ["Kust leian metsakaitseekspertiisi taotluse vormi?", FORMS, FORM, /metsakaitseekspertiisi taotlusvorm/iu],
  ["Kust saan metsandusalast nõu?", CONSULTANTS, CONSULTANTS, /Konsulentide kontaktid/u],
  ["Kust leian metsakonsulendi kontaktid Harjumaal?", CONSULTANTS, CONSULTANTS, /üleriigiline.*maakondade järgi/u],
  ["Kust saab Keskkonnaameti metsanduse nõustamise infot?", ADVICE, ADVICE, /Kui soovid metsandusalast nõu/u],
  ["Kuidas RMK metsatööde arutelus kaasa rääkida?", PARTICIPATION, PARTICIPATION, /Räägi kaasa/u],
]) {
  test(`official navigation returns the exact cited service: ${query}`, async () => {
    const items = rankPublicSearchCandidates(query, catalogue, { intentDocuments: catalogue }).slice(0, 12);
    assert.equal(items[0]?.url, url, "the exact request destination must be the leading visible result");
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => { assert.fail("metadata directions must not go to the model"); },
    });
    assert.match(result.answer.intro, direction);
    assert.deepEqual(result.answer.introCitations, [1]);
    const source = result.sources.find((item) => item.citation === 1);
    assert.equal(source?.url, url);
    assert.equal(source?.actionUrl, actionUrl);
    assert.equal(source?.summary, undefined);
    assert.equal(source?.evidenceExcerpt, undefined);
  });
}

test("a forest navigation query requires the exact reviewed destination in its listing", () => {
  const query = "Kust leian metsakaitseekspertiisi taotluse vormi?";
  const source = catalogue.find((item) => item.url === FORMS);
  assert.ok(source);
  for (const witness of [
    { ...source, url: "https://keskkonnaamet.ee/" },
    { ...source, id: "agency-homepage" },
    { ...source, sourceTier: "supplementary" },
    catalogue.find((item) => item.url === ADVICE),
  ]) assert.equal(composeOfficialServiceNavigationResponse(query, [witness]), null);
  const selected = composeOfficialServiceNavigationResponse(query, [{
    ...source, summary: "Unreviewed source summary", content: "Unreviewed source body", actionUrl: "https://keskkonnaamet.ee/",
  }]);
  assert.equal(selected?.sources[0]?.actionUrl, FORM);
  assert.doesNotMatch(JSON.stringify(selected), /Unreviewed source/u);
});

test("ranking does not promote a look-alike official page or add a missing service", () => {
  const query = "Kust leian metsakaitseekspertiisi taotluse vormi?";
  const wrongUrl = "https://keskkonnaamet.ee/";
  const candidates = catalogue.map((source) => source.url === FORMS ? { ...source, url: wrongUrl } : source);
  const ranked = rankPublicSearchCandidates(query, candidates);
  assert.ok(ranked.some((source) => source.url === wrongUrl), "the look-alike must remain an admitted candidate");
  assert.notEqual(ranked[0]?.url, wrongUrl);
  assert.ok(ranked.every((source) => source.url !== FORMS));
});

test("ranking does not promote a form over a mixed eligibility question", () => {
  const query = "Kust leian metsakaitseekspertiisi taotluse vormi ja kas mul on õigus seda esitada?";
  const ranked = rankPublicSearchCandidates(query, catalogue);
  assert.ok(ranked.some((source) => source.url === FORMS));
  assert.notEqual(ranked[0]?.url, FORMS);
});

test("a withheld body neither supplies navigation facts nor hides the approved link", async () => {
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: CONSULTANTS, finalUrl: CONSULTANTS, observedAt, contentKind: "fetched-html",
    bodyHash: "a".repeat(64), artifactHash: "b".repeat(64),
    robotsObservation: { status: "allowed", origin: new URL(CONSULTANTS).origin, checkedAt: observedAt },
    html: '<main><p>Publisher text</p></main><meta name="robots" content="nosnippet">',
    headerInstances: [],
  });
  const source = {
    ...catalogue.find((entry) => entry.url === CONSULTANTS),
    content: "Withheld publisher text",
    summary: "Withheld publisher text",
    _contentHash: "b".repeat(64),
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
  const query = "Kust saan metsandusalast nõu?";
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: 1, items: [source] },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => { assert.fail("the withheld source body is not a model input"); },
  });
  assert.equal(result.sources[0]?.url, CONSULTANTS);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources[0]?.evidenceExcerpt, undefined);
  assert.doesNotMatch(JSON.stringify(result), /Withheld publisher text/u);
});

test("filing coverage ignores the asker's verb, not a protected-area qualifier", () => {
  const direction = "Metsateatise esitamiseks ava Metsaportaal.";
  assert.equal(answersNoticeQualifiers("Kuhu saan metsateatise esitada?", direction), true);
  const qualified = "Kuhu saaksin kaitsealal metsateatise esitada?";
  assert.equal(answersNoticeQualifiers(qualified, direction), false);
  assert.equal(composeOfficialServiceNavigationResponse(qualified, catalogue), null);
});

for (const query of [
  "Kust leian metsakaitseekspertiisi taotluse vormi ja kas mul on õigus seda esitada?",
  "Kuidas RMK metsatööde arutelus kaasa rääkida ja miks neid töid tehakse?",
  "Kus on Metsaportaal ja kui palju metsa Eestis on?",
  "Kust saan metsandusalast nõu ja mis on Jaan Tamme kodune telefoninumber?",
  "Kas RMK peab mind metsatööde arutelule kutsuma?",
  "Kuhu saata täidetud metsakaitseekspertiisi taotluse vorm?",
]) {
  test(`navigation does not replace a private or factual request: ${query}`, () => {
    assert.equal(composeOfficialServiceNavigationResponse(query, catalogue), null);
  });
}

for (const query of [
  "Kust leian Metsaportaali kasutusjuhendi?",
  "Kust leian Metsaportaali kasutajatoe?",
  "Kust leian Metsaportaali otsingu?",
  "Kust leian Metsaportaali kaardikihi?",
  "Kust leian Metsaportaali juhendi metsateatise esitamiseks?",
  "Kuhu saan Metsaportaalis metsateatise esitada?",
  "Anna Metsaportaali kasutusjuhendi link.",
  "Kuhu saan metsateatise esitada, kui maa kuulub teisele inimesele?",
  "Kuhu saan metsateatise paberkandjal esitada?",
]) {
  test(`the portal itself is not a substitute for its document or feature: ${query}`, () => {
    const portal = catalogue.find((source) => source.url === REGISTER);
    assert.equal(composeOfficialServiceNavigationResponse(query, [portal]), null);
  });
}

test("mentioning the portal does not hide a reviewed form the user actually requests", () => {
  const query = "Kust leian Metsaportaali kaudu metsakaitseekspertiisi taotluse vormi?";
  const draft = composeOfficialServiceNavigationResponse(query, catalogue);
  assert.equal(draft?.sources[0]?.url, FORMS);
  assert.equal(draft?.sources[0]?.actionUrl, FORM);
});

for (const query of [
  "Kust leian metsakonsulendi kontaktid Harjumaal?",
  "Kust saan Tartu vallas metsandusalast nõu?",
]) {
  test(`generic advice pages do not answer regional contact requests: ${query}`, () => {
    const agency = catalogue.find((source) => source.url === ADVICE);
    assert.equal(composeOfficialServiceNavigationResponse(query, [agency]), null);
  });
}

test("a general agency contact question is not a request for forestry advice", () => {
  const adviceSources = catalogue.filter((source) => [ADVICE, CONSULTANTS].includes(source.url));
  assert.equal(composeOfficialServiceNavigationResponse("Kust leian Keskkonnaameti kontaktid?", adviceSources), null);
});

test("the consultants directory permits only its exact navigation URL, not its origin", () => {
  const canonical = officialCitationUrlEligibility(CONSULTANTS);
  assert.equal(canonical.eligible, true);
  assert.equal(canonical.reason, "reviewed-navigation-url");
  assert.equal(OFFICIAL_CITATION_ORIGINS.has("https://www.eramets.ee"), false);
  const source = catalogue.find((entry) => entry.url === CONSULTANTS);
  assert.equal(source?.evidencePolicy, "route-only");
  assert.equal(source?._answerEvidenceEligible, false);
  assert.equal(source?.content, undefined);
  for (const url of [
    "https://www.eramets.ee/metsauhistute-kaart/",
    "https://www.eramets.ee/konsulentide_nimekiri",
    "https://eramets.ee/konsulentide_nimekiri/",
    `${CONSULTANTS}?county=harju`,
    `${CONSULTANTS}#harju`,
    `${CONSULTANTS}file.pdf`,
  ]) assert.equal(officialCitationUrlEligibility(url).eligible, false, url);
});
