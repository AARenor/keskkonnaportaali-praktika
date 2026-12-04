import assert from "node:assert/strict";
import test from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const sections = {
  29: [
    "Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud: 1) seemnepuudeks jäetavad 20–70 hajali või mõnepuuliste gruppidena paiknevat mändi, arukaske, saart, tamme, sangleppa, künnapuud või jalakat ühe hektari kohta ja elujõuline järelkasv; 3) säilikpuud ehk elustiku mitmekesisuse tagamiseks vajalikud puud või nende säilinud püstiseisvad osad tüvepuidu kogumahuga vähemalt viis tihumeetrit ühe hektari kohta, üle viie hektari suurusel raielangil vähemalt kümme tihumeetrit ühe hektari kohta.",
    "Lageraie on lubatud ainult tingimustele vastavas puistus.",
  ],
  30: [
    "Turberaie jaguneb aegjärkseks, häil- ja veerraieks.",
    "Aegjärkse raie korral raiutakse uuendamisele kuuluvas metsas puid hajali üle raielangi kahe või enama raiejärguna.",
    "Häilraie korral raiutakse uuendamisele kuuluv mets häiludena korduvate raiejärkudena.",
    "Veerraie korral raiutakse uuendamisele kuuluvas metsas puud langi servast korduvate raiejärkudena.",
    "Turberaiet võib teha puistus, mis vastab seaduses nimetatud tingimustele.",
  ],
};
const xml = `<?xml version="1.0"?><oigusakt><metaandmed><vastuvoetud><aktikuupaev>2006-06-07</aktikuupaev></vastuvoetud></metaandmed>${Object.entries(sections).map(([number, paragraphs]) => `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${number === "29" ? "Lageraie" : "Turberaie"}</paragrahvPealkiri>${paragraphs.map((text, index) => `<loige><kuvatavNr>(${index + 1})</kuvatavNr><tavatekst>${text}</tavatekst></loige>`).join("")}</paragrahv>`).join("")}</oigusakt>`;

function lawFeed(url) {
  const version = "112052026020";
  const respond = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
  if (url.endsWith("/redaktsioonid")) return respond({ kehtivRedaktsioon: version });
  if (url.endsWith("/blob-xml")) return respond(xml);
  const title = FOREST_LAWS.find((law) => url.includes(law.actId))?.title || "Metsaseadus";
  return respond({
    kehtivId: version,
    grupiId: 1,
    aktiParameetrid: { pealkiri: title, kehtivuseAlgus: "2020-01-01T00:00:00Z", kehtivuseLopp: "2035-01-01T00:00:00Z" },
  });
}

test("current visible legal activity descriptions answer the comparison with both citations", async () => {
  const minimums = FOREST_LAWS.map((law) => law.minimumSections);
  resetForestLawsForTests();
  FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  try {
    assert.equal(await refreshForestLaws({ fetchImpl: lawFeed, now: Date.now() }), true);
    const sources = officialServiceCatalogueDocuments().filter((source) =>
      ["law-metsaseadus-para29", "law-metsaseadus-para30"].includes(source.id));
    assert.equal(sources.length, 2);
    const query = "Mis vahe on lageraiel ja turberaiel?";
    const distractors = Array.from({ length: 15 }, (_unused, index) => ({
      id: `generic-${index}`,
      title: `Lageraie ja turberaie: vahe ülevaade number${index} lisateema${index}`,
      summary: "Üldine metsanduslik suunis.",
      content: "Üldine metsanduslik suunis.",
      url: `https://keskkonnaagentuur.ee/uudised/generic-${index}`,
      sourceTier: "official",
      evidencePolicy: "route-only",
      _answerEvidenceEligible: false,
    }));
    const ranked = rankPublicSearchCandidates(query, [...distractors, ...sources], { intentDocuments: sources });
    const visible = ranked.slice(0, 12);
    for (const source of sources) {
      assert.ok(visible.some((item) => item.id === source.id), `not on first page: ${source.id}`);
    }
    const startedAt = Date.now();
    const result = await searchEnvironmentLive(query, {
      startedAt,
      deadlineAt: startedAt + 5_000,
      searchResults: { total: ranked.length, page: 1, pageSize: 12, items: visible, evidenceCandidates: ranked },
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => assert.fail("verified legal text is not an unrestricted model proposal"),
    });
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.match(result.answer.intro, /Lageraie.*ühe aasta.*erand/u);
    assert.match(result.answer.intro, /(?:[Aa]egjärk\w*.*turberai|[Tt]urberai\w*.*aegjärk).*kahe/u);
    assert.doesNotMatch(result.answer.intro, /1\)|3\)|hektar/u);
    assert.deepEqual(new Set(result.answer.introCitations.map((citation) =>
      result.sources.find((source) => source.citation === citation)?.id)),
    new Set(sources.map((source) => source.id)));
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(text, /seemnepuu[\s\S]*säilikpuud/u);
    assert.match(text, /häil- ja veerraieks/u);
    assert.doesNotMatch(text, /on lubatud|võib teha puistus/u);
    const citations = [...result.answer.introCitations, ...result.answer.parts.flatMap((part) => part.citations)];
    for (const source of sources) {
      assert.ok(result.sources.some((item) => item.id === source.id && citations.includes(item.citation)), source.id);
    }
  } finally {
    FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
    resetForestLawsForTests();
  }
});
