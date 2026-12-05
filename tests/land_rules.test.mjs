import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { naturalRegenerationGuidance } from "../server/forest_regeneration.mjs";
import { protectedLandGuidance } from "../server/protected_notice_followup.mjs";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { createPortalDraft, retainWitnessedSuggestions, searchEnvironmentLive } from "../server/pipeline.mjs";

// The snippets preserve the structure of the reviewed clauses, but the test
// feed is in memory. An optional recorded feed exercises the actual ranked
// catalogue without any network request.
const sections = {
  metsaseadus: [24, "Metsa uuendamine", "(2) Metsa uuendamise võtted on: 1) maapinna ettevalmistamine puuseemnete külvamise ja puude istutamise võimaldamiseks või loodusliku uuenduse tekkele kaasaaitamiseks; 2) puuseemnete külvamine; 3) puude istutamine; 4) metsakultuuri hooldamine; 5) loodusliku uuenduse tekke ja arengu soodustamine muul viisil. (4) Käesoleva seaduse tähenduses loetakse mets uuenenuks, kui alal, kus mets hukkus või maha raiuti, kasvab ülepinnaliselt paiknevaid metsakasvukohatüübile sobiva liigi puid, mille mõõtmed ja kogus tagavad uue metsapõlve tekke."],
  "metsa-majandamise-eeskiri": [16, "Metsa uuenenuks lugemine", "(1) Mets loetakse uuenenuks kui hektaril kasvab vähemalt 1500 0,5 m kõrgust ja kõrgemat harilikku mändi või vähemalt 1000 0,5 m kõrgust ja kõrgemat harilikku kuuske või vähemalt 1500 0,5 m kõrgust ja kõrgemat harilikku tamme või vähemalt 1500 1,0 m kõrgust ja kõrgemat muud metsa uuenenuks lugemisel arvesse võetavat puuliiki. (2) Puud peavad olema elujõulised ja paiknema ühtlaselt kogu uuendataval alal. Puude olemasolu pole nõutav hukkunud metsaosas või raiesmikul paiknevates looduslikes sulglohkudes, oksavallidel ja raidmetega tugevdatud kokkuveoteedel."],
  looduskaitseseadus: [32, "Hoiuala", "(3) Hoiualal on metsaraie keelatud, kui see võib rikkuda kaitstava elupaiga struktuuri ja funktsioone ning ohustada elupaigale tüüpiliste liikide säilimist. (4) Metsaseaduse kohase metsateatise menetlemisel tuleb arvestada hoiuala kehtestamise eesmärki."],
  "metsa-korraldamise-juhend": [4, "Metsaeraldis", "Metsa kaardistamise ja kirjeldamise üksus on eraldis."],
};

function fixtureFeed(url) {
  const entry = FOREST_LAWS.find((item) => url.includes(item.actId));
  const version = `fixture_${entry.actId}`;
  const respond = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
  if (url.endsWith("/redaktsioonid")) return respond({ kehtivRedaktsioon: version });
  if (url.endsWith("/blob-xml")) {
    const [number, heading, content] = sections[entry.key];
    const manager = entry.key === "looduskaitseseadus"
      ? `<paragrahv id="para21"><kuvatavNr>§ 21.</kuvatavNr><paragrahvPealkiri>Valitseja</paragrahvPealkiri><loige><tavatekst>(1) Kaitseala, hoiuala, püsielupaiga ja kaitstava looduse üksikobjekti valitseja on Keskkonnaamet (edaspidi valitseja).</tavatekst></loige></paragrahv>`
      : "";
    return respond(`<?xml version="1.0"?><oigusakt><metaandmed><vastuvoetud><aktikuupaev>2020-01-01</aktikuupaev></vastuvoetud></metaandmed>${manager}<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><loige><tavatekst>${content}</tavatekst></loige></paragrahv></oigusakt>`);
  }
  return respond({ kehtivId: version, grupiId: entry.actId, aktiParameetrid: { pealkiri: entry.title, kehtivuseAlgus: "2020-01-01T00:00:00Z", kehtivuseLopp: "2035-01-01T00:00:00Z" } });
}

const questions = {
  protection: "Osa mu metsast jääb kaardil hoiuala sisse. Kust kontrollida, kas seal tohib kuivanud puid maha võtta, ja kellelt enne raiet nõu küsida?",
  protectionVariant: "Kust leida kaitsealal tehtava metsaraie piirangud ning kelle käest küsida enne tööde alustamist?",
  regeneration: "Pärast lageraiet on lank ise võssa läinud. Kuidas aru saada, kas see loeb metsa uuenemiseks või pean istutama?",
  regenerationVariant: "Kas looduslikult tekkinud puud võivad tähendada, et raiesmik on uuenenud, või tuleb sinna istutada?",
  regenerationSown: "Kuidas kontrollida, kas seemnetest looduslikult kasvanud noored puud vastavad metsa uuenemise nõuetele?",
};

function answerText(result) {
  return [result.answer.intro, ...(result.answer.parts || []).map((part) => part.text), result.answer.note].filter(Boolean).join(" ");
}

async function runFallback(query, documents, now) {
  const ranked = rankPublicSearchCandidates(query, documents, { now, intentDocuments: documents });
  const items = ranked.slice(0, 36);
  return searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 30_000,
    searchResults: { total: ranked.length, page: 1, pageSize: 12, items, evidenceCandidates: items, appliedFilters: {} },
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
}

test("protected restrictions and natural regeneration use independent permitted visible witnesses", async () => {
  const minimums = FOREST_LAWS.map((law) => law.minimumSections);
  const recorded = process.env.PRAKTIKA_LAW_FEED_SNAPSHOT
    ? JSON.parse(await readFile(process.env.PRAKTIKA_LAW_FEED_SNAPSHOT, "utf8")) : null;
  const now = Date.now();
  resetForestLawsForTests();
  if (!recorded) FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  try {
    const fetchImpl = recorded ? async (url) => {
      const { body, ...init } = recorded.replies[url] || {};
      if (!body) throw new Error("Unrecorded law feed request");
      return new Response(body, init);
    } : fixtureFeed;
    assert.equal(await refreshForestLaws({ fetchImpl, now: recorded?.now ?? now }), true);
    const documents = officialServiceCatalogueDocuments();
    const law = documents.find((source) => source.id === "law-metsaseadus-para24");
    const rule = documents.find((source) => source.id === "law-metsa-majandamise-eeskiri-para16");
    const guide = documents.find((source) => source.id === "forest-register-workflow");
    const boundary = documents.find((source) => source.id === "eelis-protected-boundary-layers");
    assert.ok(law && rule && guide && boundary);

    for (const query of [questions.regeneration, questions.regenerationVariant, questions.regenerationSown]) {
      const found = naturalRegenerationGuidance(query, [law, rule], { now });
      assert.deepEqual(new Set(found.claims.map((claim) => claim.kind)), new Set(["natural-method", "regeneration-condition", "regeneration-criteria"]));
      assert.equal(found.missing.length, 0);
      assert.ok(found.claims.every((claim) => claim.witnessSpans.every((span) => documents.find((source) => source.id === claim.sourceId).content.includes(span))));
      assert.ok(found.claims.some((claim) => claim.kind === "regeneration-criteria" && claim.sourceId === rule.id));
    }
    const part = naturalRegenerationGuidance(questions.regeneration, [law], { now });
    assert.ok(part.claims.length > 0 && part.missing.length > 0);
    assert.deepEqual(part.suggestions, []);
    const ruleOnly = naturalRegenerationGuidance(questions.regeneration, [rule], { now });
    assert.deepEqual(ruleOnly.claims.map((claim) => claim.kind), ["regeneration-criteria"]);
    assert.ok(ruleOnly.missing.length > 0);
    assert.equal(naturalRegenerationGuidance("Kuidas mõjutab turberaie metsa uuenemise kiirust?", [law, rule], { now }), null);
    assert.equal(naturalRegenerationGuidance("Kuidas metsas tormikahjustust hinnata?", [law, rule], { now }), null);
    assert.equal(naturalRegenerationGuidance("Kuidas arvutatakse metsa uuendamise istutustööde maksumus?", [law, rule], { now }), null);
    assert.equal(naturalRegenerationGuidance(questions.regeneration, [{ ...law, content: "Mets uueneb alati kohe." }], { now }).claims.length, 0);
    assert.equal(naturalRegenerationGuidance(questions.regeneration, [{ ...rule, _lawVersionId: "obsolete" }], { now }).claims.length, 0);

    for (const query of [questions.protection, questions.protectionVariant]) {
      assert.equal(resolvePublicForestryIntent(query)?.kind, "logging-in-protected-areas");
      const found = protectedLandGuidance(query, [guide], { now });
      assert.ok(found.claims.some((claim) => claim.kind === "restriction-check"));
      assert.ok(found.claims.some((claim) => claim.kind === "authority-review"));
      assert.ok(found.missing.some((item) => /kellelt.*nõu/u.test(item)));
      assert.ok(found.missing.some((item) => /kust.*piirangu/u.test(item)));
      assert.ok(found.claims.every((claim) => claim.witnessSpans.every((span) => guide.content.includes(span))));
      assert.doesNotMatch(found.claims.map((claim) => claim.text).join(" "), /raie on lubatud|võib raiuda|võib maha võtta/iu);
    }
    assert.equal(protectedLandGuidance("Kuidas tuvastada üraskit hoiualal?", [guide], { now }), null);
    assert.equal(protectedLandGuidance("Mis on hoiuala?", [guide], { now }), null);
    assert.equal(protectedLandGuidance("Kas hoiuala on mets?", [guide], { now }), null);
    assert.equal(protectedLandGuidance(questions.protection, [{ ...guide, _answerEvidenceEligible: false }], { now }).claims.length, 0);
    const mapped = protectedLandGuidance(questions.protection, [guide, boundary], { now });
    assert.ok(mapped.claims.some((claim) => claim.kind === "protected-map-boundary"));
    assert.ok(mapped.claims.some((claim) => claim.kind === "protected-map-navigation"));
    assert.ok(mapped.missing.some((item) => /konkreetse ala kaitsepiiranguid/u.test(item)));
    const withheld = protectedLandGuidance(questions.protection, [guide, { ...boundary, _answerEvidenceEligible: false }], { now });
    assert.ok(withheld.claims.every((claim) => !claim.kind.startsWith("protected-map-")));

    const ranked = rankPublicSearchCandidates(questions.regeneration, documents, { now, intentDocuments: documents });
    if (recorded) {
      assert.ok(ranked.slice(0, 3).some((source) => source.id === rule.id));
      assert.ok(ranked.slice(0, 3).some((source) => source.id === law.id));
    }
    const answer = await runFallback(questions.regeneration, documents, now);
    assert.notEqual(answer.answer.eyebrow, "Vastust ei leitud");
    assert.match(answerText(answer), /looduslik/iu);
    assert.match(answerText(answer), /mõõt|kõrgus/iu);
    assert.match(answer.answer.note || "", /võrdle kasvavate puude arvu ja kõrgust/iu);
    assert.ok(answer.sources.some((source) => source.id === law.id && source.evidenceExcerpt));
    assert.ok(answer.sources.some((source) => source.id === rule.id && source.evidenceExcerpt));
    const protectedRank = rankPublicSearchCandidates(questions.protection, documents, { now, intentDocuments: documents });
    assert.ok(protectedRank.slice(0, 36).some((source) => source.id === guide.id));
    const authority = documents.find((source) => source.id === "law-looduskaitseseadus-para21");
    assert.ok(authority);
    assert.ok(protectedRank.slice(0, 36).some((source) => source.id === authority.id));
    assert.ok(protectedRank.slice(0, 36).some((source) => source.id === boundary.id));
    const protectedAnswer = await runFallback(questions.protection, documents, now);
    assert.notEqual(protectedAnswer.answer.eyebrow, "Vastust ei leitud");
    assert.match(answerText(protectedAnswer), /Keskkonnaamet/iu);
    assert.match(answerText(protectedAnswer), /(?:küsi|pöördu)[\s\S]{0,80}Keskkonnaamet|Keskkonnaamet[\s\S]{0,80}(?:küsi|pöördu)/iu);
    assert.match(answerText(protectedAnswer), /Andmed ja kaart/u);
    assert.ok(protectedAnswer.sources.some((source) => source.id === boundary.id && source.evidenceExcerpt));
    assert.ok(protectedAnswer.sources.some((source) => source.id === authority.id && source.evidenceExcerpt));
    assert.equal(protectedAnswer.answer.eyebrow, "Osaline vastus");
    assert.doesNotMatch(protectedAnswer.clarification || "", /kellelt enne raiet nõu küsida/u);
    assert.match(protectedAnswer.clarification || "", /konkreetsele alale kohaldatavad kaitsepiirangud/u);
    assert.doesNotMatch(answerText(protectedAnswer), /raie on lubatud|võib raiuda|võib maha võtta/iu);
    const withoutAuthority = await runFallback(questions.protection, documents.filter((source) => source.id !== authority.id), now);
    assert.doesNotMatch(withoutAuthority.answer.note || "", /küsi Keskkonnaametilt nõu/iu);
    assert.match(withoutAuthority.clarification || "", /kellelt enne raiet nõu küsida/u);
    const raw = await createPortalDraft(questions.protection, {
      deadlineAt: Date.now() + 30_000,
      searchResults: { total: protectedRank.length, page: 1, pageSize: 12, items: protectedRank.slice(0, 36), evidenceCandidates: protectedRank.slice(0, 36), appliedFilters: {} },
    });
    const bound = raw.evidence.practicalSuggestions.find((suggestion) => /küsi Keskkonnaametilt nõu/iu.test(suggestion.text));
    assert.ok(bound);
    assert.match(retainWitnessedSuggestions(raw, questions.protection).answer.note, /küsi Keskkonnaametilt nõu/iu);
    const removedClaim = {
      ...raw,
      answer: { ...raw.answer, parts: raw.answer.parts.filter((part) => part.text !== bound.claimText) },
    };
    assert.doesNotMatch(retainWitnessedSuggestions(removedClaim, questions.protection).answer.note || "", /küsi Keskkonnaametilt nõu/iu);
    const ineligibleSource = {
      ...raw,
      sources: raw.sources.map((source) => source.id === authority.id ? { ...source, _answerEvidenceEligible: false } : source),
    };
    assert.doesNotMatch(retainWitnessedSuggestions(ineligibleSource, questions.protection).answer.note || "", /küsi Keskkonnaametilt nõu/iu);
    const count = (result) => Number(Boolean(result.answer.introCitations?.length))
      + (result.answer.parts || []).filter((part) => part.citations?.length).length;
    console.log(`offline public claims: D02 ${count(answer)}, D01 ${count(protectedAnswer)}; D01 note: ${protectedAnswer.answer.note}; missing: ${protectedAnswer.clarification}`);
  } finally {
    FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
    resetForestLawsForTests();
  }
});

test("an unavailable inventory guide leaves the other laws usable", async () => {
  const minimums = FOREST_LAWS.map((law) => law.minimumSections);
  const now = Date.now();
  resetForestLawsForTests();
  FOREST_LAWS.forEach((law) => { law.minimumSections = 1; });
  try {
    const fetchImpl = (url) => new URL(url).pathname.endsWith("/fixture_131082018008/blob-xml")
      ? new Response(null, { status: 503 })
      : fixtureFeed(url);
    assert.equal(await refreshForestLaws({ fetchImpl, now }), false);
    const documents = officialServiceCatalogueDocuments();
    const law = documents.find(({ id }) => id === "law-metsaseadus-para24");
    const rule = documents.find(({ id }) => id === "law-metsa-majandamise-eeskiri-para16");
    assert.ok(law && rule);
    assert.ok(documents.some(({ id }) => id === "law-looduskaitseseadus-para21"));
    assert.ok(!documents.some(({ id }) => id.startsWith("law-metsa-korraldamise-juhend-")));
    assert.deepEqual(naturalRegenerationGuidance(questions.regeneration, [law, rule], { now }).missing, []);
  } finally {
    FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
    resetForestLawsForTests();
  }
});

test("protected-area designation navigation keeps the boundary and handles a missing locator", async () => {
  const now = Date.now();
  const documents = officialServiceCatalogueDocuments();
  const locator = documents.find((source) => source.id === "eelis-protected-area-designation-navigation");
  const boundary = documents.find((source) => source.id === "eelis-protected-boundary-layers");
  assert.ok(locator && boundary);
  const result = await runFallback(questions.protection, documents, now);
  const citation = result.sources.find((source) => source.id === locator.id);
  assert.equal(citation?.url, "https://eelis.ee/ala/814310144");
  assert.equal(citation.actionUrl, "https://eelis.ee/artikkel/-1158249072");
  assert.ok(result.sources.some((source) => source.id === boundary.id && source.evidenceExcerpt));
  const claims = [
    { text: result.answer.intro, citations: result.answer.introCitations || [] },
    ...result.answer.parts,
  ];
  assert.ok(claims.some((claim) => /nime järgi.*Dokumendid/iu.test(claim.text) && claim.citations.includes(citation.citation)));
  assert.ok(claims.some((claim) => /Kui jaotises on link.*kaitse alla võtmise aktile/iu.test(claim.text) && claim.citations.includes(citation.citation)));
  assert.match(result.clarification || "", /konkreetsele alale kohaldatavad kaitsepiirangud/u);
  assert.doesNotMatch(answerText(result), /raie on lubatud|võib raiuda|võib maha võtta/iu);

  const without = await runFallback(questions.protection, documents.filter((source) => source.id !== locator.id), now);
  assert.ok(without.sources.some((source) => source.id === boundary.id && source.evidenceExcerpt));
  assert.ok(without.sources.every((source) => source.id !== locator.id));
  assert.doesNotMatch(answerText(without), /avalikus EELISe nimekirjas Kaitstavad alad/iu);
  assert.match(without.clarification || "", /kust kontrollida konkreetse ala kaitsepiiranguid/u);
});
