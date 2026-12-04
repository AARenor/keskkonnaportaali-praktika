import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildEvidencePack, evidencePackMatchesSources } from "../server/evidence-pack.mjs";
import { evidenceDocumentsFromListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { forestEvidenceIntent } from "../server/search_query_terms.mjs";
import { sourceCanSupportPublicCitation } from "../server/source-registry.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

// Offline excerpts from the versions checked for these development cases.
// They exercise passage choice, not today's law feed or the final answer.
const NOW = Date.parse("2026-12-04T20:00:00Z");
const RULES = "https://www.riigiteataja.ee/akt/12771900?leiaKehtiv";
const RENEWAL_QUERY = "Pärast lageraiet on lank ise võssa läinud. Kuidas aru saada, kas see loeb metsa uuenemiseks või pean istutama?";
const CLEANUP_QUERY = "Mets on raiutud. Kuidas raielank raidmetest puhastada?";
const ROADS_QUERY = "Metsast tuleb puit välja vedada. Kui laiad tohivad kokkuveoteed langil olla?";
const CRITERION = "(4) Käesoleva seaduse tähenduses loetakse mets uuenenuks, kui alal, kus mets hukkus või maha raiuti, kasvab ülepinnaliselt paiknevaid metsakasvukohatüübile sobiva liigi puid, mille mõõtmed ja kogus tagavad uue metsapõlve tekke.";
const CUTTING_ASIDE = "(1) Uuendusraielangid tuleb raidmetest puhastada hiljemalt ühe aasta jooksul raieõiguse lõppemisest arvates, kui see on vajalik metsa uuenemise tagamiseks.";
const SLASH_DEFINITION = "(2) Raidmeteks loetakse oksad, ladvad, raielangile jäänud tüvepuit, raiutud järelkasv ja raiutud alusmets.";
const CUTTING_METHOD = "(3) Lubatud on järgmised raielankide puhastamise viisid tingimusel, et need ei kahjusta kasvama jäetavaid puid (kaasa arvatud järelkasvu): 1) hunnikutesse või vallidesse kogutud raidmete kõdunema jätmine või põletamine";
const DAMAGE_ASIDE = "(2) Käesoleva seaduse tähenduses loetakse mets oluliselt kahjustatuks, kui kahjustuse tõttu on: 1) metsauuendusalal või noorendiku arenguklassis olevas puistus metsauuendamisel kasutada lubatud puuliikide elujõuliste puude arv väiksem kui metsa uuenenuks lugemiseks nõutav minimaalne puude arv";
const ROAD_WIDTH = "(1) Metsamaterjali kokkuveoks võib rajada kuni 4 m laiusi kokkuveoteid.";
const ROAD_AREA = "(2) Kokkuveoteed ei tohi moodustada enam kui 20% raielangi pindalast.";
const SHELTERWOOD_WIDTH = "(4) Veerraiel võib raiuda lageraie korras langi servast kuni metsa keskmise kõrguse laiuse riba.";

function law(id, act, heading, content, citation) {
  const actTitle = act === RULES ? "Metsa majandamise eeskiri" : "Metsaseadus";
  const locator = `${actTitle} § ${id}.`;
  return {
    id: `${actTitle}-${id}`,
    title: `${locator} ${heading}`,
    summary: heading,
    content,
    citation,
    locator,
    url: `${act}#para${id}`,
    organization: "Riigi Teataja",
    sourceTier: "official",
    retrieval: "official-service-directory",
    tags: ["mets", "seadus"],
    _lawSection: true,
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: act === RULES ? "113062025014" : "112052026020",
  };
}

const slash = law(9, RULES, "Raielankide raidmetest puhastamise viisid ja kord", `${CUTTING_ASIDE} ${SLASH_DEFINITION} ${CUTTING_METHOD}`, 1);
const renewal = law(24, "https://www.riigiteataja.ee/akt/MS", "Metsa uuendamine", CRITERION, 2);
const roads = law(8, RULES, "Metsa kokkuveoteed", `${ROAD_WIDTH} ${ROAD_AREA}`, 3);
const damage = law(41, "https://www.riigiteataja.ee/akt/MS", "Metsateatis", DAMAGE_ASIDE, 4);
const shelterwood = law(5, RULES, "Turberaie", SHELTERWOOD_WIDTH, 5);

function pack(query, sources) {
  return buildEvidencePack({ sources, query, now: NOW });
}

function cappedArticle(directive) {
  const url = "https://keskkonnaamet.ee/naitlik-metsauuenduse-artikkel";
  const summary = "Siit leiad metsa, raiet ja istutamist puudutavad menüüvalikud. ".repeat(20).trim();
  const content = `${summary} `.repeat(4).concat(CRITERION);
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(NOW - 60_000).toISOString();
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
    id: "capped-open-article",
    citation: 1,
    title: "Mets, raie ja istutamine",
    summary,
    content,
    url,
    sourceTier: "official",
    retrieval: "approved-page-hydration",
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: hash,
    _evidenceStatusAt: observedAt,
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
    freshness: { maxAgeMs: 24 * 60 * 60_000 },
  };
}

test("a renewal criterion beats a cutting rule that mentions renewal as its purpose", () => {
  const sources = [slash, roads, renewal];
  const ranked = rankPublicSearchCandidates(RENEWAL_QUERY, sources, { now: NOW });
  assert.equal(ranked[0]?.id, renewal.id);
  const evidence = pack(RENEWAL_QUERY, sources);
  assert.deepEqual(evidence.entries.map(({ citation }) => citation), [2]);
  assert.equal(evidence.entries[0].content, CRITERION);
  assert.equal(evidencePackMatchesSources(evidence, sources, { now: NOW }), true);
});

test("a direct classification question keeps an affirmative definition without a condition", () => {
  const query = "Mets on raiutud. Mida loetakse raidmeteks?";
  const evidence = pack(query, [renewal, slash]);
  assert.deepEqual(evidence.entries.map(({ citation }) => citation), [slash.citation]);
  assert.equal(evidence.entries[0].content, SLASH_DEFINITION);
});

test("ordinary elaboration still asks for the same definition in either word order", () => {
  for (const question of [
    "Mida täpsemalt loetakse raidmeteks?",
    "Mida täpsemalt raidmeteks loetakse?",
    "Mida raidmeteks siis täpsemini loetakse?",
    "Mida raidmeteks lihtsate sõnadega nimetatakse?",
  ]) {
    const evidence = pack(`Mets on raiutud. ${question}`, [renewal, slash]);
    assert.deepEqual(evidence.entries.map(({ content }) => content), [SLASH_DEFINITION], question);
  }
});

test("a plain definition or an unrelated condition cannot substitute for a count or a different condition", () => {
  const unrelatedCondition = {
    ...slash,
    citation: 6,
    content: "(2) Oksad loetakse raidmeteks, kui need on jäänud langile vähemalt 2 aastaks.",
  };
  for (const question of [
    "Mitu oksa loetakse raidmeteks?",
    "Kui mitu oksa loetakse raidmeteks?",
    "Mida täpsemalt loetakse raidmeteks talvel?",
    "Mida täpsemalt loetakse raidmeteks, kui ala on üleujutatud?",
  ]) {
    const evidence = pack(`Mets on raiutud. ${question}`, [slash, unrelatedCondition]);
    assert.equal(evidence.complete, false, question);
    assert.deepEqual(evidence.entries, [], question);
  }
});

test("a positive conditional classification does not answer an explicit negative question", () => {
  const affirmativeRule = {
    ...slash,
    content: "Oksad loetakse raidmeteks, kui need on pärast raiet langile jäänud.",
  };
  const evidence = pack("Mets on raiutud. Mida täpsemalt ei loeta raidmeteks?", [affirmativeRule]);
  assert.equal(evidence.complete, false);
});

test("a different definition or a reference to a definition does not answer the term asked", () => {
  const query = "Mets on raiutud. Mida loetakse raidmeteks?";
  const reference = {
    ...slash,
    title: "Raidmete määratlus",
    content: "Käesolev juhend viitab eeskirjale, mis ütleb, mida loetakse raidmeteks.",
  };
  const negative = {
    ...roads,
    content: "Raidmeteks ei loeta kasvama jäetud puid, isegi kui need asuvad raielangil.",
  };
  const evidence = pack(query, [reference, damage, negative]);
  assert.equal(evidence.complete, false);
  assert.deepEqual(evidence.entries, []);
});

test("the words in a title and a classification of a different thing do not supply a renewal rule", () => {
  const boilerplate = {
    ...slash,
    citation: 4,
    title: "Millal loetakse raiutud mets uuenenuks?",
    summary: "Metsa uuenenuks lugemise nõuded",
  };
  const evidence = pack(RENEWAL_QUERY, [boilerplate, damage]);
  assert.equal(evidence.complete, false);
  assert.deepEqual(evidence.entries, []);
});

test("a late criterion in the body survives without the article's introductory navigation copy", () => {
  const introduction = "Pärast lageraiet on lank ise võssa läinud. Sel lehel on metsa raiete ja istutamise menüü.";
  const article = {
    ...renewal,
    summary: introduction,
    content: `${introduction}\n`.repeat(100).concat(CRITERION),
  };
  const evidence = pack(RENEWAL_QUERY, [article]);
  assert.equal(evidence.complete, true);
  assert.equal(evidence.entries[0].content, CRITERION);
});

test("the listing and pack keep a late permitted body span instead of spending its cap on an excerpt", () => {
  const article = cappedArticle(`max-snippet:${CRITERION.length}`);
  const listing = { items: [article] };
  assert.equal(evidenceDocumentsFromListing(listing, { now: NOW })[0]?.content, undefined);
  const [projected] = evidenceDocumentsFromListing(listing, { now: NOW, query: RENEWAL_QUERY });
  assert.equal(projected?.content, CRITERION);
  assert.equal(projected?.summary, undefined);
  const evidence = pack(RENEWAL_QUERY, [projected]);
  assert.equal(evidence.entries[0]?.content, CRITERION);
  assert.equal(evidencePackMatchesSources(evidence, [projected], { now: NOW }), true);
});

test("the listing cannot recover a prohibited, expired or over-cap passage", () => {
  for (const directive of [
    "nosnippet",
    `unavailable-after: ${new Date(NOW - 1).toISOString()}`,
    `max-snippet:${CRITERION.length - 1}`,
  ]) {
    const sources = evidenceDocumentsFromListing({ items: [cappedArticle(directive)] },
      { now: NOW, query: RENEWAL_QUERY });
    assert.ok(sources.every((source) => !source.content), directive);
    assert.equal(pack(RENEWAL_QUERY, sources).complete, false, directive);
  }
});

test("asking about cleanup or width keeps the corresponding body, not the renewal rule", () => {
  for (const [query, expected, witness] of [
    [CLEANUP_QUERY, slash, CUTTING_METHOD],
    [ROADS_QUERY, roads, ROAD_WIDTH],
  ]) {
    const sources = [renewal, roads, slash, shelterwood];
    const ranked = rankPublicSearchCandidates(query, sources, { now: NOW });
    assert.equal(ranked[0]?.id, expected.id, query);
    const evidence = pack(query, sources);
    assert.deepEqual(evidence.entries.map(({ citation }) => citation), [expected.citation], query);
    assert.ok(evidence.entries[0].content.includes(witness), query);
  }
});

test("a matched but withheld fetched body is still not evidence", () => {
  const withheld = {
    ...renewal,
    id: "withheld-renewal",
    url: "https://keskkonnaamet.ee/elusloodus-looduskaitse/metsandus/metsauuendus",
    locator: undefined,
    evidencePolicy: "claim-specific",
    _contentKind: "fetched-html",
    retrieval: "approved-page-hydration",
  };
  const evidence = pack(RENEWAL_QUERY, [slash, withheld]);
  assert.equal(evidence.complete, false);
  assert.deepEqual(evidence.entries, []);
});

test("practical storm monitoring admits the reviewed beetle guide rather than the data dashboard", () => {
  const catalogue = officialServiceCatalogueDocuments();
  for (const query of [
    "Eelmise tormiga kukkus mu metsas mitu kuuske. Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima?",
    "Kuidas kooreüraski pärast tormimurdu jälgida?",
  ]) {
    assert.equal(forestEvidenceIntent(query)?.kind, "bark-beetle-guidance", query);
    const sources = rankPublicSearchCandidates(query, catalogue, { intentDocuments: catalogue, now: NOW });
    const lead = sources[0];
    const guide = sources.slice(0, 5).find(({ id }) => id === "bark-beetle-guidance");
    assert.ok(guide, query);
    assert.equal(sourceCanSupportPublicCitation(guide, { now: NOW }).eligible, true, query);
    assert.match(pack(query, [{ ...guide, citation: 1 }]).entries[0]?.content, /näripuru/u);
    if (query.startsWith("Eelmise")) {
      const plan = selectAnswerEvidence(query, sources.slice(0, 5));
      const risk = sources.find(({ id }) => id === "portal-et-teemad-mets-kuuse-kooreurask-3b2882");
      assert.match(risk?.content, /tormi.+arvukus kasvada/u);
      assert.equal(plan.strong, false, "storm risk and signs do not prove the missing breeding mechanism");
    } else {
      assert.equal(lead?.id, guide.id);
    }
  }
  assert.equal(forestEvidenceIntent("Millised on kuuse-kooreüraski seire andmed 2026. aastal?")?.kind, "bark-beetle-monitoring");
  assert.equal(forestEvidenceIntent("Kuidas jälgida kooreüraski seire andmeid pärast tormi?")?.kind, "bark-beetle-monitoring");
  assert.notEqual(forestEvidenceIntent("Torm murdis metsas kuuski. Miks jälgida tuuleheiteid ja millal väljub praam?")?.kind, "bark-beetle-guidance");
  assert.notEqual(forestEvidenceIntent("Miks jälgida kooreüraskit pärast tormi ja millal väljub praam?")?.kind, "bark-beetle-guidance");
});

test("a parcel inventory lookup admits the verified workflow, without turning into a private or historic lookup", () => {
  const catalogue = officialServiceCatalogueDocuments();
  for (const query of [
    "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?",
    "Kust leian metsatüki takseerandmed?",
  ]) {
    assert.equal(forestEvidenceIntent(query)?.kind, "property-forest-data", query);
    const sources = rankPublicSearchCandidates(query, catalogue, { intentDocuments: catalogue, now: NOW });
    assert.equal(sources[0]?.id, "metsaregister", query);
    const workflow = sources.slice(0, 5).find(({ id }) => id === "forest-register-workflow");
    assert.ok(workflow, query);
    assert.equal(sourceCanSupportPublicCitation(workflow, { now: NOW }).eligible, true, query);
    assert.match(pack(query, [{ ...workflow, citation: 1 }]).entries[0]?.content, /inventeerimisandmeid/u);
  }
  assert.notEqual(forestEvidenceIntent("Metsatükk jäi mulle. Kust vaatan pärandimaksu, kui inventeerimisandmeid pole?")?.kind, "property-forest-data");
  assert.notEqual(forestEvidenceIntent("Metsatükk jäi mulle. Kust näen kehtivaid metsa inventeerimisandmeid ja millal väljub praam?")?.kind, "property-forest-data");
  assert.notEqual(forestEvidenceIntent("Kust leian metsatüki 2007. aasta inventeerimisandmed?")?.kind, "property-forest-data");
});

test("registry evidence cannot fill the missing-data action with unverified law text", () => {
  const query = "Kust leian metsatüki takseerandmed ja mida teha, kui andmeid pole?";
  const catalogue = officialServiceCatalogueDocuments();
  const forgedLaw = {
    ...law(12, "https://www.riigiteataja.ee/akt/MS", "Metsa inventeerimine", "Isikul peab olema tegevusluba metsakorraldustööde tegemiseks.", 4),
    id: "law-metsaseadus-para12",
    _lawVersionId: "112052026020",
  };
  const sources = [...catalogue, forgedLaw];
  const ranked = rankPublicSearchCandidates(query, sources, { intentDocuments: sources, now: NOW });
  const plan = selectAnswerEvidence(query, ranked.slice(0, 10), { now: NOW, preRanked: true });
  assert.ok(plan.supportingDocumentIds.includes("metsaregister"));
  assert.equal(plan.strong, false);
  assert.equal(plan.supportingDocumentIds.includes(forgedLaw.id), false);
});
