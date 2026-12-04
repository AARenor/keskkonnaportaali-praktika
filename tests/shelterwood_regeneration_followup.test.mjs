import assert from "node:assert/strict";
import test from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { contextualRetrievalQuery, conversationContext } from "../server/retrieval_context.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { finalizeFollowUpResult } from "../server/search_followup_result.mjs";
import { shelterwoodRegenerationQuestion } from "../server/forest_regeneration.mjs";
import { forestEvidenceIntent } from "../server/search_query_terms.mjs";

// The relevant clauses of the verified current act. The source does not
// establish any general benefit, rate, or actual success of regeneration.
const paragraph28 = "(4) Lubatud on järgmised raied: 1) uuendusraie, mille hulka kuuluvad lage- ja turberaie; 2) hooldusraie, mille hulka kuuluvad valgustusraie, harvendusraie ning sanitaarraie. (6) Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist.";
const nextStage = "võib järgmise raiejärgu teha siis, kui raielangil on metsakasvukohatüübile sobiva liigi puid käesoleva paragrahvi lõike 7 alusel kehtestatud mõõtmetega ja koguses";
const stageInterval = "peab raiejärkude vahe olema vähemalt viis aastat, mille hulka ei loeta raieaastaid";
const paragraph30 = `(1) Turberaie jaguneb aegjärkseks, häil- ja veerraieks. (2) Aegjärkse raie korral raiutakse uuendamisele kuuluvas metsas puid hajali üle raielangi kahe või enama raiejärguna. (4) Veerraie korral raiutakse uuendamisele kuuluvas metsas puud langi servast lageraie korras korduvate raiejärkudena mitte rohkem kui puistu kõrguse laiuselt. Lageraieala võib laiendada pärast eelmise raiejärguga lagedaks raiutud metsaosa uuenemist. (6) Turberaie tegemisel: 1) ${stageInterval}; 2) ${nextStage}; 3) ei tohi raielangi pindala olla suurem kui kümme hektarit.`;
const section = (number, heading, content) => `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><loige><tavatekst>${content}</tavatekst></loige></paragrahv>`;
const xml = `<?xml version="1.0"?><oigusakt><metaandmed><vastuvoetud><aktikuupaev>2006-06-07</aktikuupaev></vastuvoetud></metaandmed>${section(28, "Raied", paragraph28)}${section(30, "Turberaie", paragraph30)}</oigusakt>`;

function lawFeed(url) {
  const version = "112052026020";
  const respond = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
  if (url.endsWith("/redaktsioonid")) return respond({ kehtivRedaktsioon: version });
  if (url.endsWith("/blob-xml")) return respond(xml);
  return respond({
    kehtivId: version,
    grupiId: 1,
    aktiParameetrid: {
      pealkiri: FOREST_LAWS.find((entry) => url.includes(entry.actId))?.title || "Metsaseadus",
      kehtivuseAlgus: "2020-01-01T00:00:00Z",
      kehtivuseLopp: "2035-01-01T00:00:00Z",
    },
  });
}

const root = "Mis vahe on lageraiel ja turberaiel?";
const previousAnswer = "Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud: 1) seemnepuudeks jäetavad 20–70 hajali või mõnepuuliste gruppidena paiknevat mändi, arukaske, saart, tamme, sangleppa, künnapuud või jalakat ühe hektari kohta ja elujõuline järelkasv; 3) säilikpuud ehk elustiku mitmekesisuse tagamiseks vajalikud puud või nende säilinud püstiseisvad osad tüvepuidu kogumahuga vähemalt viis tihumeetrit ühe hektari kohta, üle viie hektari suurusel raielangil vähemalt kümme tihumeetrit ühe hektari kohta. Turberaie jaguneb aegjärkseks, häil- ja veerraieks. Aegjärkse raie korral raiutakse uuendamisele kuuluvas metsas puid hajali üle raielangi kahe või enama raiejärguna.";
const filler = Array.from({ length: 14 }, (_unused, index) => ({
  id: `regen-nav-${index}`,
  title: `Mets ja raie üldinfo ${index}`,
  summary: "Metsanduse üldine navigeerimise juhis.",
  url: `https://keskkonnaagentuur.ee/uudised/regen-nav-${index}`,
  sourceTier: "official",
  evidencePolicy: "route-only",
  _answerEvidenceEligible: false,
}));

async function followUp(question, sources, now, filters = {}) {
  const retrievalQuery = contextualRetrievalQuery(root, question, []);
  assert.equal(retrievalQuery, question, "the named practice must stay scoped to the follow-up");
  const ranked = rankPublicSearchCandidates(retrievalQuery, [...filler, ...sources], {
    intentDocuments: [...filler, ...sources], now, filters,
  });
  const items = ranked.slice(0, 12);
  const listing = { total: ranked.length, page: 1, pageSize: 12, items, evidenceCandidates: ranked, appliedFilters: filters };
  const startedAt = Date.now();
  const result = await searchEnvironmentLive(question, {
    startedAt, deadlineAt: startedAt + 30_000,
    retrievalQuery, assessmentQuery: retrievalQuery, rootContext: root,
    conversationContext: conversationContext(root, []), allowSafeEllipticalFollowUp: true,
    searchResults: listing, filters, useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
  });
  return finalizeFollowUpResult({ question, checkQuery: retrievalQuery, result, previousAnswers: [previousAnswer], listing });
}

function citedSources(result) {
  const cited = new Set([...(result.answer.introCitations || []), ...result.answer.parts.flatMap((part) => part.citations || [])]);
  return result.sources.filter((source) => cited.has(source.citation));
}

test("a named regeneration follow-up gives only the current law's supported conditions", async () => {
  const minimums = FOREST_LAWS.map((entry) => entry.minimumSections);
  resetForestLawsForTests();
  FOREST_LAWS.forEach((entry) => { entry.minimumSections = 1; });
  try {
    const now = Date.now();
    assert.equal(await refreshForestLaws({ fetchImpl: lawFeed, now }), true);
    const documents = officialServiceCatalogueDocuments();
    const purpose = documents.find((source) => source.id === "law-metsaseadus-para28");
    const shelterwood = documents.find((source) => source.id === "law-metsaseadus-para30");
    assert.ok(purpose);
    assert.ok(shelterwood);
    for (const question of [
      "Ja kuidas mõjutab turberaie metsa uuenemist?",
      "Kuidas turberaie mõjutab metsa uuenemist?",
      "Kuidas on turberaie seotud metsa uuendamisega?",
    ]) {
      const result = await followUp(question, [purpose, shelterwood], now);
      const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
      assert.notEqual(result.answer.eyebrow, "Vastust ei leitud", question);
      assert.match(text, /turberai/iu);
      assert.match(text, /uuen|uuenda/iu);
      assert.match(text, /järgmis[\s\S]{0,80}raiejärg|raiejärg[\s\S]{0,80}järgmis/iu);
      assert.match(text, /sobiva/iu);
      assert.match(text, /tingimus/iu);
      assert.doesNotMatch(text, /võib teha (?:siis, )?kui/iu);
      assert.match(result.answer.note || "", /ei (?:näita|ütle|selgu)[\s\S]*(?:kiiresti|edukalt)/iu);
      const cited = citedSources(result);
      assert.ok(cited.some((source) => source.id === shelterwood.id && source.url.endsWith("#para30")), question);
      assert.ok(cited.some((source) => source.id === purpose.id && source.url.endsWith("#para28")), question);
      assert.ok(cited.every((source) => source.evidenceExcerpt));
      assert.doesNotMatch(text, /alati eduk|kindlasti kiiremini|tõestatult kiiremini/iu);
    }
    const single = await followUp("Ja kuidas mõjutab turberaie metsa uuenemist?", [shelterwood], now);
    assert.notEqual(single.answer.eyebrow, "Vastust ei leitud", "§30 must stand on its own");
    assert.ok(citedSources(single).some((source) => source.id === shelterwood.id));
    const question = "Ja kuidas mõjutab turberaie metsa uuenemist?";
    const replayed = JSON.parse(JSON.stringify(single));
    const withoutProof = finalizeFollowUpResult({ question, checkQuery: question, result: replayed, previousAnswers: [previousAnswer] });
    assert.equal(withoutProof.answer.eyebrow, "Vastust ei leitud");
    const tampered = {
      ...single,
      sources: single.sources.map((source) => ({
        ...source, evidenceExcerpt: String(source.evidenceExcerpt || "").replace(nextStage, "Puuandmed puuduvad."),
      })),
    };
    const withoutSpan = finalizeFollowUpResult({ question, checkQuery: question, result: tampered, previousAnswers: [previousAnswer] });
    assert.equal(withoutSpan.answer.eyebrow, "Vastust ei leitud");
    const condition = await followUp("Millal võib turberaie järgmise raiejärgu teha?", [shelterwood], now);
    assert.notEqual(condition.answer.eyebrow, "Vastust ei leitud");
    assert.doesNotMatch(condition.answer.note || "", /ei (?:näita|ütle|selgu)/iu);
    const conditionText = [condition.answer.intro, ...condition.answer.parts.map((part) => part.text)].join(" ");
    assert.match(conditionText, /viis aastat/iu);
    assert.match(conditionText, /raieaasta/iu);
    assert.match(conditionText, /sobiva/iu);
    const qualified = await followUp("Millal võib turberaie järgmise raiejärgu teha, kui mets on uuenenud?", [shelterwood], now);
    const qualifiedText = [qualified.answer.intro, ...qualified.answer.parts.map((part) => part.text)].join(" ");
    assert.notEqual(qualified.answer.eyebrow, "Vastust ei leitud");
    assert.match(qualifiedText, /viis aastat/iu);
    assert.match(qualifiedText, /raieaasta/iu);
    assert.match(qualifiedText, /sobiva/iu);
    assert.doesNotMatch(qualified.answer.note || "", /kiiresti|edukalt/iu);
    const twoPartQuestion = "Millal võib turberaie järgmise raiejärgu teha ja kuidas mõjutab turberaie metsa uuenemist?";
    const twoPart = await followUp(twoPartQuestion, [purpose, shelterwood], now);
    const twoPartText = [twoPart.answer.intro, ...twoPart.answer.parts.map((part) => part.text)].join(" ");
    assert.equal(twoPart.answer.eyebrow, "Osaline vastus");
    assert.match(twoPartText, /viis aastat/iu);
    assert.match(twoPartText, /raieaasta/iu);
    assert.match(twoPartText, /sobiva/iu);
    assert.match(twoPart.answer.note || "", /ei (?:näita|ütle|selgu)[\s\S]*(?:kiiresti|edukalt)/iu);
    assert.ok(citedSources(twoPart).some((source) => source.id === shelterwood.id));
    const noticeQuestion = "Millal võib turberaie järgmise raiejärgu teha ja kas selleks on vaja metsateatist?";
    assert.equal(shelterwoodRegenerationQuestion(noticeQuestion), null);
    assert.equal(forestEvidenceIntent(noticeQuestion)?.kind, "forest-notice");
    assert.equal(forestEvidenceIntent("Kas metsaomanik tohib oma metsas puid raiuda ilma loata?")?.kind, "forest-notice-exception");
    const oneConditionSource = { ...shelterwood, content: shelterwood.content.replace(stageInterval, "Ajavahemiku andmed puuduvad.") };
    const incomplete = await followUp("Millal võib turberaie järgmise raiejärgu teha?", [oneConditionSource], now);
    assert.notEqual(incomplete.answer.eyebrow, "Vastust ei leitud");
    const incompleteText = [incomplete.answer.intro, ...incomplete.answer.parts.map((part) => part.text)].join(" ");
    assert.match(incompleteText, /üks[\s\S]{0,80}tingimus/iu);
    assert.doesNotMatch(incompleteText, /võib teha (?:siis, )?kui/iu);
    assert.match(incomplete.answer.note || "", /ajavahemik[\s\S]*ei selgu/iu);
    const onlyIntervalSource = { ...shelterwood, content: shelterwood.content.replace(nextStage, "Puuandmed puuduvad.") };
    const timeOnly = await followUp("Millal võib turberaie järgmise raiejärgu teha?", [onlyIntervalSource], now);
    assert.equal(timeOnly.answer.eyebrow, "Osaline vastus");
    assert.match(timeOnly.answer.intro, /viis aastat/iu);
    assert.match(timeOnly.answer.note || "", /üks tingimus[\s\S]*muud[\s\S]*ei selgu/iu);
    const unavailable = [
      [],
      [{ ...shelterwood, _lawVersionId: "obsolete" }],
      [{ ...shelterwood, content: shelterwood.content.replace(nextStage, "Puuandmed puuduvad.") }],
      [{ ...shelterwood, retrieval: "approved-page-hydration", _sourcePolicy: null, _contentHash: "a".repeat(64) }],
    ];
    for (const sources of unavailable) {
      const result = await followUp("Ja kuidas mõjutab turberaie metsa uuenemist?", sources, now);
      assert.equal(result.answer.eyebrow, "Vastust ei leitud");
      assert.deepEqual(citedSources(result), []);
    }
    const filtered = await followUp(question, [purpose, shelterwood], now, { category: "not-the-law-category" });
    assert.deepEqual(citedSources(filtered), []);
    const other = await followUp("Kuidas mõjutab lageraie metsa uuenemist?", [shelterwood], now);
    assert.equal(citedSources(other).some((source) => source.id === shelterwood.id), false);
  } finally {
    FOREST_LAWS.forEach((entry, index) => { entry.minimumSections = minimums[index]; });
    resetForestLawsForTests();
  }
});
