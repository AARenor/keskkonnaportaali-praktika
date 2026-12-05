import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";
import { protectedLandGuidance } from "../server/protected_notice_followup.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

// A self-contained, in-memory law feed. It is not the frozen production feed.
const sections = {
  metsaseadus: [24, "Metsa uuendamine", "(2) Metsa uuendamise võtted on: 1) maapinna ettevalmistamine puuseemnete külvamise ja puude istutamise võimaldamiseks või loodusliku uuenduse tekkele kaasaaitamiseks; 2) puuseemnete külvamine; 3) puude istutamine; 4) metsakultuuri hooldamine; 5) loodusliku uuenduse tekke ja arengu soodustamine muul viisil. (4) Käesoleva seaduse tähenduses loetakse mets uuenenuks, kui alal, kus mets hukkus või maha raiuti, kasvab ülepinnaliselt paiknevaid metsakasvukohatüübile sobiva liigi puid, mille mõõtmed ja kogus tagavad uue metsapõlve tekke."],
  "metsa-majandamise-eeskiri": [16, "Metsa uuenenuks lugemine", "(1) Mets loetakse uuenenuks kui hektaril kasvab vähemalt 1500 0,5 m kõrgust ja kõrgemat harilikku mändi või vähemalt 1000 0,5 m kõrgust ja kõrgemat harilikku kuuske või vähemalt 1500 1,0 m kõrgust ja kõrgemat muud metsa uuenenuks lugemisel arvesse võetavat puuliiki. (2) Puud peavad olema elujõulised ja paiknema ühtlaselt kogu uuendataval alal. Puude olemasolu pole nõutav hukkunud metsaosas või raiesmikul paiknevates looduslikes sulglohkudes, oksavallidel ja raidmetega tugevdatud kokkuveoteedel."],
  looduskaitseseadus: [21, "Kaitstava loodusobjekti valitseja", "(1) Kaitseala, hoiuala, püsielupaiga ja kaitstava looduse üksikobjekti valitseja on Keskkonnaamet (edaspidi valitseja)."],
  "metsa-korraldamise-juhend": [4, "Inventeerimise metoodika", "Metsa inventeerimine toimub metsa inventeerimise metoodika järgi metsa kohta käivate andmete kogumiseks."],
};

function fixtureFeed(url) {
  const law = FOREST_LAWS.find((candidate) => url.includes(candidate.actId));
  const version = `fixture_${law.actId}`;
  if (url.endsWith("/redaktsioonid")) return Response.json({ kehtivRedaktsioon: version });
  if (url.endsWith("/blob-xml")) {
    const [number, heading, content] = sections[law.key];
    const xml = `<?xml version="1.0"?><oigusakt><paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><loige><tavatekst>${content}</tavatekst></loige></paragrahv></oigusakt>`;
    return new Response(xml, { headers: { "content-type": "application/xml" } });
  }
  return Response.json({
    kehtivId: version,
    grupiId: law.actId,
    aktiParameetrid: { pealkiri: law.title, kehtivuseAlgus: "2020-01-01", kehtivuseLopp: "2035-01-01" },
  });
}

const originalMinimums = FOREST_LAWS.map((law) => law.minimumSections);
let catalogue;

before(async () => {
  resetForestLawsForTests();
  FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  assert.equal(await refreshForestLaws({ fetchImpl: fixtureFeed, now: Date.now() }), true);
  catalogue = officialServiceCatalogueDocuments();
});

after(() => {
  FOREST_LAWS.forEach((law, index) => { law.minimumSections = originalMinimums[index]; });
  resetForestLawsForTests();
});

function source(id) {
  const match = catalogue.find((candidate) => candidate.id === id);
  assert.ok(match, `missing local fixture source ${id}`);
  return match;
}

async function draftAndFinal(query, items) {
  const searchResults = { total: items.length, page: 1, pageSize: 12, items, evidenceCandidates: items, appliedFilters: {} };
  const options = { searchResults, deadlineAt: Date.now() + 15_000 };
  const draft = await createPortalDraft(query, options);
  const final = await searchEnvironmentLive(query, {
    ...options,
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  return { draft, final };
}

const authorityNote = "Enne raiet küsi Keskkonnaametilt nõu.";
const regenerationNote = "Enne istutamise otsust võrdle kasvavate puude arvu ja kõrgust eeskirja nõuetega.";

test("owner action notes survive offline draft, public projection and React rendering", async () => {
  const cases = [
    {
      id: "D01",
      query: "Osa mu metsast jääb kaardil hoiuala sisse. Kust kontrollida, kas seal tohib kuivanud puid maha võtta, ja kellelt enne raiet nõu küsida?",
      items: [source("forest-register-workflow"), source("eelis-protected-boundary-layers"), source("law-looduskaitseseadus-para21")],
      note: authorityNote,
      witness: "Kaitseala, hoiuala, püsielupaiga ja kaitstava looduse üksikobjekti valitseja on Keskkonnaamet",
    },
    {
      id: "D02",
      query: "Pärast lageraiet on lank ise võssa läinud. Kuidas aru saada, kas see loeb metsa uuenemiseks või pean istutama?",
      items: [source("law-metsa-majandamise-eeskiri-para16"), source("law-metsaseadus-para24")],
      note: regenerationNote,
      witness: "Puud peavad olema elujõulised ja paiknema ühtlaselt kogu uuendataval alal.",
    },
  ];
  const vite = await createServer({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "silent",
    esbuild: { jsx: "automatic" }, server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom",
  });
  try {
    const { default: SearchResults } = await vite.ssrLoadModule("/src/SearchResults.jsx");
    for (const item of cases) {
      const { draft, final } = await draftAndFinal(item.query, item.items);
      assert.equal(draft.answer.note, item.note, `${item.id} draft`);
      assert.equal(final.answer.note, item.note, `${item.id} final`);
      assert.ok(final.sources.some((candidate) => candidate.evidenceExcerpt?.includes(item.witness)), `${item.id} visible witness`);
      const html = renderToStaticMarkup(createElement(SearchResults, {
        result: final, query: item.query, busy: false, error: "", onSearch: () => undefined,
        onHome: () => undefined, answerTextOf: () => "",
      }));
      assert.ok(html.includes(item.note), `${item.id} rendered note`);
      console.log(`${item.id}: draft note, final note, source excerpt and React output match`);
    }
  } finally {
    await vite.close();
  }
});

test("case-specific advice uses the manager of the named protected area, not a generic contact", async () => {
  const manager = source("law-looduskaitseseadus-para21");
  const guide = source("forest-register-workflow");
  const genericContact = source("forest-advice-directory");
  for (const query of [
    "Kust kontrollida metsaraie piiranguid, kui alal on püsielupaik, ja kellelt küsida enne raiet?",
    "Kust kontrollida metsaraie piiranguid kaitsealal ning kellelt küsida enne raiet?",
  ]) {
    const without = protectedLandGuidance(query, [guide, genericContact]);
    assert.deepEqual(without.suggestions, []);
    assert.ok(without.missing.some((value) => /kellelt enne raiet nõu küsida/u.test(value)));
    const changedActor = { ...manager, content: manager.content.replace("Keskkonnaamet", "Maa-amet") };
    assert.deepEqual(protectedLandGuidance(query, [guide, changedActor]).suggestions, []);
    assert.deepEqual(protectedLandGuidance(query, [guide, { ...manager, _answerEvidenceEligible: false }]).suggestions, []);
    const unproven = await draftAndFinal(query, [guide, genericContact]);
    assert.doesNotMatch(unproven.draft.answer.note || "", /küsi Keskkonnaametilt nõu/iu);
    assert.doesNotMatch(unproven.final.answer.note || "", /küsi Keskkonnaametilt nõu/iu);
    assert.match(unproven.final.clarification || "", /kellelt enne raiet nõu küsida/u);
    const withManager = protectedLandGuidance(query, [guide, genericContact, manager]);
    assert.ok(withManager.claims.some((claim) => claim.kind === "authority-manager" && claim.sourceId === manager.id));
    assert.deepEqual(withManager.suggestions.map(({ text }) => text), [authorityNote]);
    const { draft, final } = await draftAndFinal(query, [guide, genericContact, manager]);
    assert.equal(draft.answer.note, authorityNote);
    assert.equal(final.answer.note, authorityNote);
    assert.ok(final.sources.some((candidate) => candidate.url === manager.url && candidate.evidenceExcerpt?.includes("valitseja on Keskkonnaamet")));
    assert.doesNotMatch(JSON.stringify(final.answer), /raie on lubatud|võib raiuda|võib maha võtta/iu);
  }
  const anotherArea = protectedLandGuidance(
    "Kust kontrollida metsaraie piiranguid Natura alal ja kellelt küsida enne raiet?",
    [guide, genericContact, manager],
  );
  assert.deepEqual(anotherArea.suggestions, []);
  assert.ok(anotherArea.missing.some((value) => /kellelt enne raiet nõu küsida/u.test(value)));
  const nearbyQuery = "Kust kontrollida Natura alal metsaraie piiranguid, kui läheduses asub kaitseala, ja kellelt küsida enne raiet?";
  const nearbyArea = protectedLandGuidance(nearbyQuery, [guide, genericContact, manager]);
  assert.deepEqual(nearbyArea.suggestions, []);
  const nearbyFinal = await draftAndFinal(nearbyQuery, [guide, genericContact, manager]);
  assert.doesNotMatch(nearbyFinal.final.answer.note || "", /küsi Keskkonnaametilt nõu/iu);
});
