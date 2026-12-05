import assert from "node:assert/strict";
import test from "node:test";
import {
  currentForestLawDocuments,
  currentForestLawSectionMatches,
  focusedLawSection,
  lawNumberSections,
  refreshForestLaws,
  resetForestLawsForTests,
  topicalLawSection,
} from "../server/law-texts.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { sourceResourceKey, sourceWitnessKey } from "../server/source-identity.mjs";
import { sourceCanSupportPublicCitation } from "../server/source-registry.mjs";

const INVENTORY_ID = "131052024011";
const ORIGIN = "https://www.riigiteataja.ee";
const DAY_MS = 86_400_000;

function summarySection(number, title, clauses) {
  return `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${title}</paragrahvPealkiri>${clauses.map(([nr, text]) => `<loige id="para${number}lg${nr}"><kuvatavNr>(${nr})</kuvatavNr><tavatekst>${text}</tavatekst></loige>`).join("")}</paragrahv>`;
}

const INVENTORY_CLAUSES = [
  summarySection(4, "Metsaeraldis", [[1, "Metsa kaardistamise ja kirjeldamise üksus on eraldis. Eraldis on pindalalt terviklik metsaosa, mis on piisavalt ühetaoline ühesuguste majandamisvõtete rakendamiseks."]]),
  summarySection(7, "Metsaeraldise kirjeldamine", [[1, "Metsaeraldise kohta märgitakse inventeerimise käigus eraldise number."], [6, "Puistuelement on puuliigi ühesuguse tekkeviisi ja vanusega põlvkond."]]),
  summarySection(9, "Rinded", [[1, "Puistus eristatakse: 1) esimene rinne ehk puistu põhirinne, millel on puistus suurim kõrgus; 2) teine rinne, mille keskmine kõrgus on vahemikus 25–75% esimese rinde keskmisest kõrgusest ja on vähemalt 4 m."]]),
  summarySection(10, "Rinnete viisi arvutatavad ja määratavad takseertunnused", [[1, "Esimese rinde kõrguseks loetakse rinde enamuspuuliigi kõrgust."], [2, "Rinde hektaritagavara arvutatakse puistuelementide hektaritagavarade summana."]]),
  summarySection(11, "Puuliigid ja peapuuliik", [[3, "Peapuuliik on kasvukohatingimusi, puistu koosseisu ja seisundit arvestades majanduslikult kõige enam sobiv esimese rinde puuliik."], [4, "Enamuspuuliik on esimese rinde suurima tagavaraga puuliik."]]),
  summarySection(12, "Puistuelementide viisi määratavad takseertunnused", [[2, "Puistuelemendi koosseisukordaja määratakse puistuelemendi tagavara suhtena rinde üldisesse tagavarasse."]]),
];

function feed({ id = INVENTORY_ID, status = 200, xmlStatus = 200, firstSpeciesLayer = "suurima tagavaraga" } = {}) {
  const calls = [];
  const sections = [...INVENTORY_CLAUSES, ...Array.from({ length: 19 }, (_, j) =>
    summarySection(j + 20, `Muu säte ${j}`, [[1, "Metsa kasutamise kavandamisel arvestatakse metsa majandamise tingimustega."]]))];
  const xml = `<oigusakt><metaandmed><vastuvoetud></vastuvoetud><avaldamismarge><RTosa>RT I</RTosa><avaldamineKuupaev>2024-05-31</avaldamineKuupaev><RTartikkel>11</RTartikkel></avaldamismarge></metaandmed>${sections.join("").replace("suurima tagavaraga", firstSpeciesLayer)}</oigusakt>`;
  const fetchImpl = async (value) => {
    calls.push(value);
    const url = new URL(value);
    assert.equal(url.origin, ORIGIN);
    if (url.pathname.endsWith("/131082018008")) return Response.json({
      grupiId: 331768, kehtivId: id,
      aktiParameetrid: { pealkiri: "Metsa korraldamise juhend", kehtivuseAlgus: "2024-12-31T22:00:00Z" },
    }, { status });
    if (url.pathname.endsWith("/331768/redaktsioonid")) return Response.json({ kehtivRedaktsioon: id });
    if (url.pathname.endsWith(`/${id}/blob-xml`)) return new Response(xml, { status: xmlStatus });
    return new Response(null, { status: 503 });
  };
  return { calls, fetchImpl };
}

const INVENTORY_PREFIX = "law-metsa-korraldamise-juhend-";
const inventory = (items) => items.filter((source) => source.id.startsWith(INVENTORY_PREFIX));

test("the ordinary law catalogue publishes only checked inventory concepts, with distinct same-act witnesses", async () => {
  resetForestLawsForTests();
  try {
    const now = Date.now();
    const { fetchImpl, calls } = feed();
    const pending = refreshForestLaws({ fetchImpl, now });
    assert.equal(refreshForestLaws({ fetchImpl: () => assert.fail("refresh must share the same request"), now }), pending);
    await pending;
    const documents = inventory(officialServiceCatalogueDocuments());
    assert.deepEqual(documents.map(({ id }) => id.slice(INVENTORY_PREFIX.length)), ["para4", "para7lg6", "para9", "para10", "para11", "para12"]);
    for (const [anchor, phrase] of [
      ["para4", "Eraldis on pindalalt terviklik metsaosa"],
      ["para7lg6", "Puistuelement on puuliigi ühesuguse tekkeviisi ja vanusega põlvkond"],
      ["para9", "teine rinne, mille keskmine kõrgus"],
      ["para10", "rinde enamuspuuliigi kõrgust"],
      ["para11", "Enamuspuuliik on esimese rinde suurima tagavaraga puuliik"],
      ["para12", "puistuelemendi tagavara suhtena"],
    ]) {
      const source = documents.find(({ id }) => id === INVENTORY_PREFIX + anchor);
      assert.equal(source.evidenceScope, "estonian-forest-inventory-definition");
      assert.equal(source.url, `${ORIGIN}/et/akt/${INVENTORY_ID}#${anchor}`);
      assert.match(source.locator, /RT I, 31\.05\.2024, 11.*01\.01\.2025/u);
      assert.ok(source.content.includes(phrase));
      assert.equal(currentForestLawSectionMatches(source, { now }), true);
      assert.equal(sourceCanSupportPublicCitation(source, { now }).eligible, true);
    }
    assert.doesNotMatch(documents[1].content, /eraldise number/u);
    assert.equal(new Set(documents.map(({ url }) => sourceResourceKey(url))).size, 1);
    assert.equal(new Set(documents.map(sourceWitnessKey)).size, documents.length);
    assert.equal(calls.filter((url) => url.endsWith(`/${INVENTORY_ID}/blob-xml`)).length, 1);
  } finally {
    resetForestLawsForTests();
  }
});

test("inventory definitions do not flow through ordinary legal shortcuts and go stale or change with the feed", async () => {
  resetForestLawsForTests();
  try {
    const now = Date.now();
    await refreshForestLaws({ ...feed(), now });
    const documents = inventory(officialServiceCatalogueDocuments());
    const original = documents.find(({ id }) => id.endsWith("-para11"));
    assert.ok(original);
    assert.equal(focusedLawSection("Mis on enamuspuuliik?", documents), null, "inventory definitions require their scoped reader");
    assert.equal(topicalLawSection("Kas teise rinde kõrguse tõttu võib raiuda?", documents), null);
    assert.equal(topicalLawSection("Kas puistu rinded tõendavad elurikkust?", documents), null);
    assert.deepEqual(lawNumberSections("Kui suur täius lubab teist rinnet raiuda?", documents), []);
    assert.equal(currentForestLawSectionMatches({ ...original, evidenceScope: undefined }, { now }), false);
    await refreshForestLaws({ ...feed({ status: 503 }), now: now + 60_000 });
    assert.equal(currentForestLawSectionMatches(original, { now: now + 60_000 }), true);
    assert.equal(currentForestLawSectionMatches(original, { now: now + DAY_MS + 1 }), false);
    assert.equal(sourceCanSupportPublicCitation(original, { now: now + DAY_MS + 1 }).eligible, false);
    assert.deepEqual(inventory(currentForestLawDocuments({ now: now + DAY_MS + 1 })), []);
    const next = "201012027005";
    await refreshForestLaws({ ...feed({ id: next, xmlStatus: 503 }), now: now + 90_000 });
    assert.equal(currentForestLawSectionMatches(original, { now: now + 90_000 }), false, "confirmed supersession invalidates old text even if the new body is unavailable");
    assert.deepEqual(inventory(currentForestLawDocuments({ now: now + 90_000 })), []);
    await refreshForestLaws({ ...feed({ id: next, firstSpeciesLayer: "suurima mõõdetud tagavaraga" }), now: now + 120_000 });
    assert.equal(currentForestLawSectionMatches(original, { now: now + 120_000 }), false);
    const replacement = inventory(currentForestLawDocuments({ now: now + 120_000 })).find(({ id }) => id.endsWith("-para11"));
    assert.match(replacement.url, /201012027005#para11$/u);
    assert.match(replacement.content, /suurima mõõdetud tagavaraga/u);
  } finally {
    resetForestLawsForTests();
  }
});
