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
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { prepareInventoryTerminology } from "../server/inventory_terminology.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { analyzePublicSearchQuery } from "../server/search_query_assessment.mjs";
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

test("checked inventory terminology finds both ecological and descriptive links", async (t) => {
  resetForestLawsForTests();
  try {
    const now = Date.now();
    await refreshForestLaws({ ...feed(), now });
    const documents = officialServiceCatalogueDocuments();
    for (const [query, expected] of [
      ["Miks aitavad eri kõrgusega puud metsas elurikkust hoida?", "eu-forest-guide-page-15"],
      ["Miks on elurikkusele hea, kui metsas on korraga madalamaid ja kõrgemaid puid?", "eu-forest-guide-page-15"],
      ["Kuidas nimetatakse puistus sama liigi, ühise tekkeviisi ja sama vanusega puude rühma?", `${INVENTORY_PREFIX}para7lg6`],
      ["Kuidas nimetatakse puistus kasvukohale majanduslikult kõige sobivamat esimese rinde liiki?", `${INVENTORY_PREFIX}para11`],
    ]) {
      await t.test(query, () => {
        const ranked = rankPublicSearchCandidates(query, documents, { now });
        assert.equal(ranked[0]?.id, expected);
      });
    }
  } finally {
    resetForestLawsForTests();
  }
});

test("inventory terminology leaves maps, measurements and exact criteria alone", async () => {
  resetForestLawsForTests();
  try {
    const now = Date.now();
    await refreshForestLaws({ ...feed(), now });
    const documents = officialServiceCatalogueDocuments();
    const requests = [
      "Kuidas näen eri kõrgusega puid metsas kaardil, kui uurin elurikkust?",
      "Kui suur on eri kõrgusega puudega puistu puidumaht?",
      "Mis kõrguse juures loetakse eri kõrgusega puud metsa teise rindesse?",
      "Kas eri kõrgusega puudest võib kaitsealal madalamad maha võtta?",
    ];
    const ids = (query) => rankPublicSearchCandidates(query, documents, { now }).slice(0, 36).map(({ id }) => id);
    const withDefinitions = requests.map(ids);
    resetForestLawsForTests();
    assert.deepEqual(requests.map(ids), withDefinitions);
  } finally {
    resetForestLawsForTests();
  }
});

test("the terminology signal requires the checked edition and an applicable use", async () => {
  resetForestLawsForTests();
  try {
    const now = Date.now();
    const analysis = analyzePublicSearchQuery("Miks aitavad eri kõrgusega puud metsas elurikkust hoida?");
    assert.equal(prepareInventoryTerminology(analysis, now), null);
    await refreshForestLaws({ ...feed(), now });
    assert.equal(prepareInventoryTerminology(analysis, now)?.version, INVENTORY_ID);
    assert.equal(prepareInventoryTerminology(analysis, now + DAY_MS + 1), null);
    const equivalence = analyzePublicSearchQuery("Kas eri kõrgusega puud metsas kuuluvad alati eri rinnetesse?");
    assert.equal(prepareInventoryTerminology(equivalence, now), null);
    await refreshForestLaws({ ...feed({ id: "201012027005" }), now: now + 60_000 });
    assert.equal(prepareInventoryTerminology(analysis, now + 60_000), null);
  } finally {
    resetForestLawsForTests();
  }
});

test("the public answer binds inventory and ecological quotations separately", async (t) => {
  resetForestLawsForTests();
  try {
    await refreshForestLaws({ ...feed(), now: Date.now() });
    const catalogue = officialServiceCatalogueDocuments();
    const law = catalogue.find(({ id }) => id === `${INVENTORY_PREFIX}para9`);
    const habitat = catalogue.find(({ id }) => id === "eu-forest-guide-page-15");
    const element = catalogue.find(({ id }) => id === `${INVENTORY_PREFIX}para7lg6`);
    const why = "Miks aitavad eri kõrgusega puud metsas elurikkust hoida?";
    const speciesQuestions = [
      "Kuidas mõjutavad eri kõrgusega puud metsas ilvese elupaiku?",
      "Kuidas eri kõrgusega puud metsas ilvese elupaiku muudavad?",
    ];
    const naming = "Kuidas nimetatakse puistus sama liigi, ühise tekkeviisi ja sama vanusega puude rühma?";
    const ranked = rankPublicSearchCandidates(why, catalogue).slice(0, 36);
    assert.ok(ranked.some(({ url }) => url === law.url));
    assert.ok(ranked.some(({ url }) => url === habitat.url));
    const cases = [
      [why, [law, habitat], ["elupaiku", "puistu põhirinne"]],
      [why, [law], ["puistu põhirinne"]],
      [why, [habitat], ["elupaiku"]],
      [naming, [element], ["Puistuelement on"]],
      [why, ranked, ["elupaiku", "puistu põhirinne"]],
      ...speciesQuestions.map((question) => [question, [law, habitat], ["elupaiku", "puistu põhirinne"]]),
      [why, [law, habitat], ["elupaiku"], true],
    ];
    for (const [query, visible, wanted, expired] of cases) {
      await t.test(wanted.join(", ") + (expired ? " (expired definition)" : speciesQuestions.includes(query) ? ` (${query})` : ""), async () => {
        if (expired) {
          resetForestLawsForTests();
          await refreshForestLaws({ ...feed(), now: Date.now() - DAY_MS - 1 });
        }
        let modelCalls = 0;
        const events = [];
        const listing = {
          items: visible.slice(0, 12), evidenceCandidates: visible, total: visible.length,
          page: 1, pageSize: 12, pageCount: Math.ceil(visible.length / 12), hasMore: visible.length > 12,
        };
        const run = createSearchJobRun({
          kind: "search",
          scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters: {} },
          clientKey: "inventory-fixture",
          acquireSlot: async () => () => {},
          listing: async () => listing,
          publishListing: publicSearchListing,
          emptyListing: () => ({ ...listing, total: 0, items: [] }),
          answerSearch: (options) => searchEnvironmentLive(query, {
            ...options, useCache: false,
            generateAnswer: async () => { modelCalls += 1; throw new Error("offline fixture"); },
            recordSearch: async () => ({ status: "disabled" }),
          }),
          fallbackAnswer: () => ({ answer: null, sources: [] }),
          blockedPayload: () => ({ searchResults: { total: 0, items: [] }, answer: null }),
          flow: streamListingThenAnswer,
          listingDeadline: (startedAt) => startedAt + 20_000,
          listingWindow: () => 1_000,
          answerDeadline: (now) => now + 20_000,
          transportReserveMs: 250,
        });
        await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
        assert.equal(modelCalls, 0);
        const reply = events.find(({ type }) => type === "answer")?.payload?.result;
        assert.ok(reply?.answer, "expected a terminal public answer event");
        const claims = [
          [reply.answer?.intro, reply.answer?.introCitations],
          ...(reply.answer?.parts || []).map((part) => [part.text, part.citations]),
        ];
        assert.equal(claims.length, wanted.length);
        for (const fragment of wanted) {
          const [text, citations] = claims.find(([claim]) => claim?.includes(fragment)) || [];
          assert.ok(text, JSON.stringify(reply.answer));
          assert.equal(citations?.length, 1);
          const source = reply.sources.find(({ citation }) => citation === citations[0]);
          assert.equal(source?.url, (fragment === "elupaiku" ? habitat : fragment === "Puistuelement on" ? element : law).url);
          assert.ok(source.evidenceExcerpt.includes(text));
        }
        assert.equal(reply.answer.eyebrow, query === naming ? "Allikapõhine vastus" : "Osaline vastus");
        if (speciesQuestions.includes(query)) {
          assert.doesNotMatch(claims.map(([text]) => text).join(" "), /\bilves\w*\b/iu);
          assert.match(reply.answer.note, /ei näita, kuidas muutub kindla liigi elupaik või mis juhtub konkreetsel metsaalal/u);
        }
      });
    }
  } finally {
    resetForestLawsForTests();
  }
});
