import assert from "node:assert/strict";
import test from "node:test";
import * as law from "../server/law-texts.mjs";
import { comparisonSubjectCoverage, comparisonSubjects } from "../server/comparison_query.mjs";
import { rankPublicSearchCandidates, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import * as evidence from "../server/search_evidence.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

// Real §28(6) and §28(7) point 2 in the verified 2026 act. Point 1 is
// deliberately between the point 2 purpose and the sentence's opening.
const renewal = "Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist.";
const thinning = "metsa väärtuse tõstmiseks, metsa tiheduse ja koosseisu reguleerimiseks ning lähitulevikus väljalangevate puude puidu kasutamise võimaldamiseks (harvendusraie)";
const section28 = `(4) Lubatud on järgmised raied: 1) uuendusraie, mille hulka kuuluvad lage- ja turberaie; 2) hooldusraie, mille hulka kuuluvad valgustusraie, harvendusraie ning sanitaarraie. (6) ${renewal} (7) Hooldusraiet tehakse: 1) puude valgus- ja toitetingimuste parandamiseks ning metsa liigilise koosseisu kujundamiseks (valgustusraie); 2) ${thinning}; 3) metsa sanitaarse seisundi parandamiseks (sanitaarraie).`;
const section41 = "(1) Metsaomanik või tema esindaja (edaspidi esitaja) esitab Keskkonnaametile metsateatise: 1) kavandatava raie kohta, välja arvatud valgustusraie ja käesoleva seaduse § 28 lõikes 4 nimetatud raie, kui seda kavandatakse riigi julgeoleku, sealhulgas sõjalise riigikaitse tagamiseks; 2) metsaregistrisse kandmata oluliste metsakahjustuste kohta.";
const sectionXml = (number, heading, content) => `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><loige><tavatekst>${content}</tavatekst></loige></paragrahv>`;
const syntheticRegrowth = "(1) Raiesmik loetakse uuenenuks, kui hektaril kasvab vähemalt 1600 puud. (2) Puud peavad olema elujõulised ja paiknema ühtlaselt.";
const xml = `<?xml version="1.0"?><oigusakt><metaandmed><vastuvoetud><aktikuupaev>2006-06-07</aktikuupaev></vastuvoetud></metaandmed>${sectionXml(28, "Raied", section28)}${sectionXml(41, "Metsateatis", section41)}${sectionXml(75, "Metsa uuenenuks lugemiseks nõutav puude minimaalne arv hektaril", syntheticRegrowth)}</oigusakt>`;

function lawFeed(url) {
  const version = "112052026020";
  const respond = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
  if (url.endsWith("/redaktsioonid")) return respond({ kehtivRedaktsioon: version });
  if (url.endsWith("/blob-xml")) return respond(xml);
  return respond({
    kehtivId: version,
    grupiId: 1,
    aktiParameetrid: {
      pealkiri: law.FOREST_LAWS.find((entry) => url.includes(entry.actId))?.title || "Metsaseadus",
      kehtivuseAlgus: "2020-01-01T00:00:00Z",
      kehtivuseLopp: "2035-01-01T00:00:00Z",
    },
  });
}

async function withCurrentLaw(check) {
  const now = Date.now();
  const minimums = law.FOREST_LAWS.map((entry) => entry.minimumSections);
  law.resetForestLawsForTests();
  law.FOREST_LAWS.forEach((entry) => { entry.minimumSections = 1; });
  try {
    assert.equal(await law.refreshForestLaws({ fetchImpl: lawFeed, now }), true);
    const sources = officialServiceCatalogueDocuments();
    const purpose = sources.find((source) => source.id === "law-metsaseadus-para28");
    const notice = sources.find((source) => source.id === "law-metsaseadus-para41");
    assert.ok(purpose);
    assert.ok(notice);
    await check({ now, purpose, notice });
  } finally {
    law.FOREST_LAWS.forEach((entry, index) => { entry.minimumSections = minimums[index]; });
    law.resetForestLawsForTests();
  }
}

test("current law exposes each purpose with exact separately visible witness spans", async () => {
  await withCurrentLaw(({ now, purpose }) => {
    assert.equal(typeof law.currentLawPurposeDescription, "function");
    const options = { now };
    for (const form of ["uuendusraie", "uuendusraiest", "uuendusraiel"]) {
      const description = law.currentLawPurposeDescription(form, [purpose], options);
      assert.equal(description?.text, renewal);
      assert.equal(description.minimumText, renewal);
      assert.deepEqual(description.witnessSpans, [renewal]);
      assert.equal(description.sourceId, purpose.id);
      assert.equal(description.sourceUrl, purpose.url);
    }
    for (const form of ["harvendusraie", "harvendusraiel", "harvendusraiet"]) {
      const description = law.currentLawPurposeDescription(form, [purpose], options);
      assert.ok(description, form);
      assert.match(description.text, /Hooldusraiet tehakse/u);
      assert.match(description.text, /metsa väärtuse tõstmiseks/u);
      assert.match(description.text, /\(harvendusraie\)/u);
      assert.doesNotMatch(description.text, /valgustusraie|sanitaarraie|Uuendusraiet/u);
      assert.equal(description.minimumText, description.text);
      assert.equal(description.sourceId, purpose.id);
      assert.equal(description.sourceUrl, purpose.url);
      assert.ok(description.witnessSpans.length >= 2);
      for (const span of description.witnessSpans) assert.ok(purpose.content.includes(span), span);
      assert.ok(description.witnessSpans.some((span) => span.includes("Hooldusraiet tehakse")));
      assert.ok(description.witnessSpans.some((span) => span.includes(thinning)));
    }
    assert.equal(law.currentLawPurposeDescription("turberaie", [purpose], options), null);
  });
});

test("legal purposes require the same current visible source and every permitted span", async () => {
  await withCurrentLaw(({ now, purpose }) => {
    assert.equal(typeof law.currentLawPurposeDescription, "function");
    const get = (topic, sources, clock = now) => law.currentLawPurposeDescription(topic, sources, { now: clock });
    for (const sources of [
      [],
      [{ ...purpose, url: "https://www.riigiteataja.ee/akt/MS#para29" }],
      [{ ...purpose, _lawVersionId: "obsolete" }],
      [{ ...purpose, _lawSection: false }],
      [{ ...purpose, sourceTier: "other" }],
      [{ ...purpose, _answerEvidenceEligible: false }],
      [{ ...purpose, retrieval: "approved-page-hydration", _sourcePolicy: null, _contentHash: "a".repeat(64) }],
    ]) {
      assert.equal(get("uuendusraie", sources), null);
      assert.equal(get("harvendusraie", sources), null);
    }
    assert.equal(get("uuendusraie", [purpose], now + 25 * 60 * 60 * 1000), null);
    assert.equal(get("harvendusraie", [purpose], now + 25 * 60 * 60 * 1000), null);
    const noRenewal = { ...purpose, content: purpose.content.replace(renewal, "Metsa uuendatakse pärast raiet.") };
    assert.equal(get("uuendusraie", [noRenewal]), null);
    assert.ok(get("harvendusraie", [noRenewal]));
    const noThinning = { ...purpose, content: purpose.content.replace(thinning, "Muud hooldusraie tingimused.") };
    assert.equal(get("harvendusraie", [noThinning]), null);
    assert.ok(get("uuendusraie", [noThinning]));
    const noLead = { ...purpose, content: purpose.content.replace("Hooldusraiet tehakse:", "Hooldusraie liigid:") };
    assert.equal(get("harvendusraie", [noLead]), null);
  });
});

test("adjacent operands are comparison subjects without admitting trailing qualifiers", () => {
  for (const query of [
    "Mille poolest erineb harvendusraie uuendusraiest?",
    "Mis vahe on harvendusraiel ja uuendusraiel?",
  ]) assert.equal(comparisonSubjects(query).length, 2, query);
  assert.deepEqual(comparisonSubjects("Mille poolest erineb harvendusraie uuendusraiest 2023. aastal?"), []);
  assert.equal(typeof evidence.plainPurposeComparisonSubjects, "function");
  assert.equal(evidence.plainPurposeComparisonSubjects("Mille poolest erineb harvendusraie uuendusraiest?").length, 2);
  for (const query of [
    "Mis vahe on harvendusraiel ja uuendusraiel 2023. aastal?",
    "Mis vahe on harvendusraiel ja uuendusraiel ning kuidas see mõjutab elurikkust?",
    "Mis vahe on harvendusraiel ja uuendusraiel ning kui kaua üks kestab?",
    "Männid vs kuused",
  ]) assert.deepEqual(evidence.plainPurposeComparisonSubjects(query), [], query);
});

test("purpose sentences count only for the practices they name", () => {
  const query = "Mis vahe on harvendusraiel ja uuendusraiel?";
  const thinningPurpose = `Hooldusraiet tehakse ${thinning}.`;
  assert.deepEqual(comparisonSubjectCoverage(query, [renewal, thinningPurpose]).missing, []);
  const otherPurpose = "Hooldusraiet tehakse metsa sanitaarse seisundi parandamiseks (sanitaarraie).";
  assert.deepEqual(comparisonSubjectCoverage(query, [renewal, otherPurpose]).missing, ["harvendusraiel"]);
  assert.deepEqual(comparisonSubjectCoverage(query, [renewal, `${otherPurpose} Harvendusraie:`]).missing, ["harvendusraiel"]);
});

test("compound ranking retains both current purpose and notice sections on page one", async () => {
  await withCurrentLaw(({ now, purpose, notice }) => {
    const distractors = Array.from({ length: 10 }, (_unused, index) => ({
      id: `purpose-nav-${index}`,
      title: `Harvendusraie uuendusraie metsateatis ülevaade ${index}`,
      summary: "Metsanduse üldine navigeerimise juhis.",
      url: `https://keskkonnaagentuur.ee/uudised/purpose-nav-${index}`,
      sourceTier: "official",
      evidencePolicy: "route-only",
      _answerEvidenceEligible: false,
    }));
    for (const query of [
      "Mille poolest erineb harvendusraie uuendusraiest ja kas mõlemal on vaja metsateatist?",
      "Kas harvendusraieks ja uuendusraieks on vaja metsateatist? Mille poolest erineb harvendusraie uuendusraiest?",
    ]) {
      const ranked = rankPublicSearchCandidates(query, [...distractors, notice], {
        intentDocuments: [...distractors, purpose, notice], now,
      });
      const visible = ranked.slice(0, 12);
      assert.ok(visible.some((source) => source.id === purpose.id), query);
      assert.ok(visible.some((source) => source.id === notice.id), query);
      assert.equal(visible.find((source) => source.id === purpose.id).content, purpose.content);
    }
    const query = "Mille poolest erineb harvendusraie uuendusraiest ja kas mõlemal on vaja metsateatist?";
    const filtered = rankPublicSearchCandidates(query, [notice], {
      intentDocuments: [purpose, notice], now, filters: { category: "not-the-law-category" },
    });
    assert.equal(filtered.some((source) => source.id === purpose.id), false);
    for (const unavailableNotice of [
      { ...notice, _lawVersionId: "obsolete" },
      { ...notice, _answerEvidenceEligible: false },
      { ...notice, content: notice.content.replace("välja arvatud valgustusraie", "valgustusraie") },
      { ...notice, retrieval: "approved-page-hydration", _sourcePolicy: null, _contentHash: "a".repeat(64) },
    ]) {
      const ranked = rankPublicSearchCandidates(query, [], { intentDocuments: [purpose, unavailableNotice], now });
      assert.equal(ranked.some((source) => source.id === notice.id), false);
    }
    // Law freshness belongs to the independently verified active feed, not
    // an invented timestamp on the projected catalogue document.
    const staleRanked = rankPublicSearchCandidates(query, [notice], {
      intentDocuments: [purpose, notice], now: now + 25 * 60 * 60 * 1000,
    });
    assert.equal(staleRanked.some((source) => source.id === purpose.id), false);
    const withheld = { ...purpose, content: purpose.content.replace(thinning, "Hooldusraie andmed puuduvad.") };
    const withheldRanked = rankPublicSearchCandidates(query, [notice], { intentDocuments: [withheld, notice], now });
    assert.equal(withheldRanked.some((source) => source.id === purpose.id), false);
    const nonmatch = "Millal tuleb esitada metsateatis ja kuidas seda menetletakse?";
    const unrelated = rankPublicSearchCandidates(nonmatch, [notice], { intentDocuments: [purpose, notice], now });
    assert.equal(unrelated.some((source) => source.id === purpose.id), false);
  });
});

test("current topical law takes priority over an unrelated statistical plan", async () => {
  await withCurrentLaw(({ now, notice }) => {
    const catalogue = officialServiceCatalogueDocuments();
    const section = catalogue.find((source) => source.id === "law-metsaseadus-para75");
    const statistics = catalogue.find((source) => source.id === "forest-smi-2025-tables");
    assert.ok(section);
    assert.ok(statistics);
    const query = "Millal loetakse mets uuenenuks ja kui palju peab kasvama noori puid?";
    const documents = [statistics, section];
    const ranked = rankPublicSearchCandidates(query, documents, { intentDocuments: documents, now });
    assert.equal(ranked[0].id, section.id);
    assert.equal(ranked[0].content, syntheticRegrowth);
    assert.equal(selectAnswerEvidence(query, ranked, { now }), null);

    const area = "Kui palju on Eestis metsamaad?";
    assert.equal(selectAnswerEvidence(area, documents, { now })?.directDocumentId, statistics.id);
    const expired = { ...section, _lawVersionId: "obsolete" };
    const stale = rankPublicSearchCandidates(query, [statistics, expired], { intentDocuments: [statistics, expired], now });
    assert.notEqual(stale[0]?._focusedLawTopic, true);
    const unrelated = rankPublicSearchCandidates(query, [statistics, notice], { intentDocuments: [statistics, notice], now });
    assert.notEqual(unrelated[0]?._focusedLawTopic, true);
  });
});
