import assert from "node:assert/strict";
import test from "node:test";

import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { citedEvidenceAnswersQuestion, extractAnswersQuery, withRepeatedAnswerNote } from "../server/answer_coverage.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { noticeFilingCandidate } from "../server/notice_query.mjs";
import { createPortalDraft, searchEnvironmentLive } from "../server/pipeline.mjs";

const NOW = Date.parse("2026-11-10T12:00:00Z");

async function search(query) {
  const directory = officialServiceCatalogueDocuments();
  const visible = rankPublicSearchCandidates(noticeFilingCandidate(query) || query, directory, {
    intentDocuments: directory,
    now: NOW,
  }).slice(0, 12);
  return createPortalDraft(query, {
    deadlineAt: Date.now(),
    searchResults: { total: visible.length, items: visible },
  });
}

function answerText(draft) {
  return [draft.answer.intro, ...draft.answer.parts.map((part) => part.text)].join(" ");
}

for (const query of [
  "Millal tuleb metsateatis esitada?",
  "Millal on metsaomanikul vaja metsateatist esitada?",
]) {
  test(`forest notice requirements address the question: ${query}`, async () => {
    const draft = await search(query);
    const text = answerText(draft);
    assert.match(text, /valgustusraie/iu, "the guidance's thinning exception must be stated");
    assert.match(text, /20\s+tihumeetrit[\s\S]*kinnisasja[\s\S]*aastas/iu, "the annual property allowance must be stated with its unit and scope");
    assert.match(text, /metsakahjust/iu, "significant forest damage must be covered");
    assert.doesNotMatch(draft.answer.intro, /^Teatise esitamine, menetlemine või raiet lubav otsus ei tõenda/iu, "the answer must not lead with an unrelated logging disclaimer");
    const cited = new Set([
      ...draft.answer.introCitations,
      ...draft.answer.parts.flatMap((part) => part.citations),
    ]);
    const evidence = draft.sources.filter((source) => cited.has(source.citation))
      .map((source) => source.evidenceExcerpt || "").join(" ");
    assert.match(evidence, /valgustusraie/iu, "a cited excerpt must support the thinning exception");
    assert.match(evidence, /20\s+tihumeetrit/iu, "a cited excerpt must support the annual allowance");
  });
}

test("raieteatise esitamine returns a cited ordered procedure without parcel permission", async () => {
  const draft = await search("raieteatise esitamine");
  const steps = draft.answer.parts.filter((part) => part.role === "step");
  assert.deepEqual(steps.map((part) => part.step), [1, 2, 3, 4]);
  assert.ok(steps.every((part) => part.citations.length > 0));
  assert.equal(draft.answer.parts.some((part) => part.role === "context"), false);
  assert.match(draft.answer.note, /üldjuhis[\s\S]*ei kinnita konkreetse kinnistu raieluba/iu);
});

test("owner wording selects the reviewed notice procedure from the public catalogue", async () => {
  const draft = await search("Olen metsaomanik. Kuidas ma metsateatise esitan?");
  const steps = draft.answer.parts.filter((part) => part.role === "step");
  assert.deepEqual(steps.map((part) => part.step), [1, 2, 3, 4]);
  assert.ok(steps.every((part) => part.citations.length > 0));
  assert.ok(draft.sources.some((source) => source.id === "forest-notice-guidance"));
});

const OWNER_REPORTING_QUERIES = [
  "Kuidas metsaomanik saab oma raiest teatada?",
  "Olen metsaomanik. Kuidas teatan kavandatavast raiest?",
  "Kuhu saab metsaomanik oma plaanitud raiest teatada?",
];
for (const query of OWNER_REPORTING_QUERIES) {
  test(`owner reporting planned felling finds the filing procedure: ${query}`, async () => {
    const draft = await search(query);
    const steps = draft.answer.parts.filter((part) => part.role === "step");
    assert.deepEqual(steps.map((part) => part.step), [1, 2, 3, 4]);
    assert.ok(steps.every((part) => part.citations.length > 0));
    assert.ok(draft.sources.some((source) => source.id === "forest-notice-guidance"));
  });
}

for (const query of OWNER_REPORTING_QUERIES) {
  test(`owner reporting planned felling survives the public response: ${query}`, async () => {
    const directory = officialServiceCatalogueDocuments();
    const items = rankPublicSearchCandidates(noticeFilingCandidate(query) || query, directory, { intentDocuments: directory, now: NOW }).slice(0, 12);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 5_000,
      recordSearch: async () => {},
      generateAnswer: async () => assert.fail("reviewed notice instructions must not need a model"),
    });
    assert.equal(response.query, query);
    const steps = response.answer.parts.filter((part) => part.role === "step");
    assert.deepEqual(steps.map((part) => part.step), [1, 2, 3, 4]);
    const guide = response.sources.find((source) => source.id === "forest-notice-guidance");
    assert.ok(guide);
    assert.ok(steps.every((part) => part.citations.includes(guide.citation) && guide.evidenceExcerpt.includes(part.text)));
  });
}

test("first person notice wording does not hide a private lookup in another clause", () => {
  const filing = "Ma olen metsaomanik ja soovin esitada metsateatise. Kuidas ma seda teen?";
  assert.equal(containsPrivatePersonLookup(filing), false);
  assert.notEqual(assessSearchQuery(filing).reason, "personal-data-lookup");
  for (const query of [
    `${filing} Kus elab Liira Tolven?`,
    `Kus asub Liira Tolveni kinnistu? ${filing}`,
    `${filing} Näita Liira Tolveni metsamaa.`,
  ]) {
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(assessSearchQuery(query).reason, "personal-data-lookup", query);
  }
});

test("a where to report question does not hide a private-person lookup", () => {
  const filing = "Kuhu saab metsaomanik oma plaanitud raiest teatada?";
  assert.equal(containsPrivatePersonLookup(filing), false);
  const withPrivateRequest = `${filing} Kus elab Liira Tolven?`;
  assert.equal(containsPrivatePersonLookup(withPrivateRequest), true);
  assert.equal(assessSearchQuery(withPrivateRequest).reason, "personal-data-lookup");
});

test("volunteered first-person forestry context is reduced to the public filing intent", () => {
  for (const query of [
    "Ostsin äsja metsakinnistu ja tahan talvel osa metsast maha võtta. Kuhu ja kuidas ma sellest riigile teatan?",
    "Mulle kuulub uus metsakinnistu ja kavatsen sügisel osa metsast maha raiuda. Kuidas ja kuhu pean sellest ametile teada andma?",
    "Ostsin hiljuti ühe metsamaatüki ja plaanin talvel mõned puud maha võtta. Kuidas pean sellest riigile teatama?",
    "Ma soetasin hiljuti väikese metsatüki ja kavatsen talvel veidi raiuda. Kuhu ma peaksin sellest ametile teada andma?",
    "Soetasin endale metsamaa ja kavatsen talvel osa puid raiuda; kuidas saan sellest riigile teada anda?",
  ]) {
    assert.equal(noticeFilingCandidate(query), "Kuidas esitada metsateatist?", query);
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), "Kuidas esitada metsateatist?", query);
  }
});

test("named transactions and a private lookup beside a public process stay blocked", () => {
  for (const query of [
    "Ostsin Liira Tolveni metsa. Kuhu pean sellest riigile teatama?",
    "Ostsin liira tolveni metsa ja tahan talvel osa metsast maha võtta. Kuhu ja kuidas ma sellest riigile teatan?",
    "Ostsin metsamaa ja kavatsen liira tolveni kinnistul raiuda. Kuidas sellest riigile teatada?",
    "Ma ostsin metsamaa Liira Tolvenilt. Kuidas sellest riigile teatada?",
    "Kas Liira Tolven müüs mulle metsa? Kuidas sellest riigile teatada?",
    "ostsin liira tolveni metsa. Kuhu pean sellest riigile teatama?",
    "Ma ostsin metsa. Kus elab Liira Tolven? Kuidas sellest riigile teatada?",
    "Ostsin metsamaa. Kes on selle kinnistu omanik? Kuhu teatada?",
    "Ma ostsin metsamaa. Mis on Liira Tolveni isikukood? Kuidas ma teatise esitan?",
  ]) {
    assert.equal(noticeFilingCandidate(query), null, query);
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});

test("generic protected-area conditions do not hide person or parcel lookups", () => {
  for (const query of [
    "Kas see kehtib ka siis, kui kinnistu asub kaitsealal?",
    "Aga mis juhtub siis, kui mu kinnistu asub kaitsealal?",
    "Aga kui see asub kaitsealal?",
    "Kas see kehtib ka siis, kui kinnistu jääb kaitsealale?",
    "Aga kui mets paikneb hoiualal?",
  ]) assert.equal(containsPrivatePersonLookup(query), false, query);
  for (const query of [
    "Kas see kehtib, kui Liira Tolveni kinnistu asub kaitsealal?",
    "Kas see kehtib ka siis, kui Liira Tolveni kinnistu jääb kaitsealale?",
    "Kas see kehtib, kui kinnistu asub kaitsealal? Kus elab Liira Tolven?",
    "Kas see kehtib, kui kinnistu asub kaitsealal ja kes on kinnistu omanik?",
  ]) assert.equal(containsPrivatePersonLookup(query), true, query);
});

test("generic protected-area follow-up and filing context keep private queries blocked", () => {
  for (const query of [
    "Kas see kehtib ka siis, kui kinnistu jääb kaitsealale? Ostsin äsja metsakinnistu ja tahan talvel osa metsast maha võtta. Kuhu ja kuidas ma sellest riigile teatan?",
    "Aga kui see asub kaitsealal? Olen metsaomanik. Kuidas esitan metsateatise?",
    "Kas see kehtib ka siis, kui mu kinnistu asub kaitsealal? Ma olen metsaomanik ja soovin esitada metsateatise. Kuidas ma seda teen?",
  ]) assert.equal(containsPrivatePersonLookup(query), false, query);
  for (const query of [
    "Aga kui see asub kaitsealal? Kuidas esitan Liira Tolveni metsateatise?",
    "Aga kui Liira Tolveni kinnistu asub kaitsealal? Olen metsaomanik. Kuidas esitan metsateatise?",
    "Aga kui see asub kaitsealal? Olen metsaomanik. Kuidas esitan metsateatise? Kus elab Liira Tolven?",
    "Aga kui see asub kaitsealal? Olen metsaomanik. Kuidas esitan metsateatise kinnistul 12345?",
  ]) assert.equal(containsPrivatePersonLookup(query), true, query);
});

for (const query of [
  "Kuidas metsaomanik teatab kahtlasest ebaseaduslikust raiest?",
  "Kuidas metsaomanik teatab naabri raiest?",
  "Kuidas metsaomanik teatab oma metsa kahjustusest?",
  "Kuidas metsaomanik teatab oma raiekahjustusest?",
  "Kuidas metsaomanik teatab oma raiest, kui tööd on lõpetatud?",
  "Kuidas metsaomanik saab oma raiest teatada ja kui suur on riigilõiv?",
]) {
  test(`other reporting questions are not silently replaced with filing instructions: ${query}`, async () => {
    assert.equal(noticeFilingCandidate(query), null);
    const draft = await search(query);
    const steps = draft.answer.parts.filter((part) => part.role === "step");
    assert.notDeepEqual(steps.map((part) => part.step), [1, 2, 3, 4]);
  });
}

test("a property specific filing question retains cited registry lookup guidance", async () => {
  const draft = await search("Kuidas esitada metsateatist oma kinnistule?");
  const propertyContext = draft.answer.parts.find((part) => part.role === "context");
  assert.equal(propertyContext?.title, "Konkreetse kinnistu andmed");
  assert.match(propertyContext?.text || "", /kasutada riiklikku Metsaregistrit ehk Metsaportaali/u);
  assert.ok(propertyContext?.citations.length > 0);
  assert.deepEqual(draft.answer.parts.filter((part) => part.role === "step").map((part) => part.step), [1, 2, 3, 4]);
});

test("forest notice exemptions do not answer an unasked fee question", async () => {
  const draft = await search("Millal ei pea metsateatist esitama?");
  const text = answerText(draft);
  assert.match(text, /valgustusraie/iu);
  assert.match(text, /20\s+tihumeetrit[\s\S]*kinnisasja[\s\S]*aastas/iu);
  assert.doesNotMatch(text, /30\s+eurot/iu);
});
test("notice fee answers do not apply the current amount to a requested past year", async () => {
  const historical = await search("Mis oli metsateatise riigilõiv 2023. aastal?");
  assert.doesNotMatch(answerText(historical), /30\s+eurot|2024/iu);

  const current = await search("Metsateatise riigilõiv?");
  assert.match(answerText(current), /30\s+eurot/iu);
  assert.ok(current.answer.introCitations.length > 0);
});

for (const query of [
  "Millal tuleb metsateatis esitada?",
  "Kas valgustusraie puhul on metsateatist vaja?",
]) {
  test(`a rejected model answer retains the relevant notice guidance: ${query}`, async () => {
    const directory = officialServiceCatalogueDocuments();
    const items = rankPublicSearchCandidates(query, directory, {
      intentDocuments: directory,
    }).slice(0, 12);
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({
        answer: null,
        acceptedClaims: [],
        attempt: { status: "degraded", reason: "local-rejected" },
      }),
    });
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(answerText(result), /valgustusraie/iu);
    assert.match(result.answer.note, /üldjuhise väljavõte/iu);
    assert.ok(result.answer.introCitations.length > 0);
  });
}

test("notice filing guidance does not answer questions about processing or expiry", () => {
  const filingGuidance = "Metsateatis esitatakse kavandatavate raiete kohta, välja arvatud valgustusraie.";
  assert.equal(extractAnswersQuery("Kui kaua metsateatist menetletakse?", filingGuidance), false);
  assert.equal(extractAnswersQuery("Millal lõpeb metsateatise kehtivus?", filingGuidance), false);
  assert.equal(extractAnswersQuery("Mitu metsateatist esitati?", filingGuidance), false);
});

test("review duration requires a cited processing period, not filing or validity", () => {
  const timing = "Keskkonnaamet vaatab teatise läbi 15 tööpäeva jooksul; kui vaja kooskõlastust või ekspertiisi, võib menetlus kesta kuni 30 tööpäeva.";
  const validity = "Raiet lubav metsateatis kehtib 24 kuud metsaregistris registreerimisest.";
  const filing = "Metsateatis esitatakse Metsaregistri kaudu enne raiet.";
  const answer = { introCitations: [1], parts: [] };
  const timingQuery = "Kui kaua metsateatist menetletakse?";
  assert.equal(citedEvidenceAnswersQuestion(timingQuery, answer, [{ citation: 1, evidenceExcerpt: timing }]), true);
  for (const evidenceExcerpt of [filing, validity]) {
    assert.equal(citedEvidenceAnswersQuestion(timingQuery, answer, [{ citation: 1, evidenceExcerpt }]), false);
  }
  assert.equal(citedEvidenceAnswersQuestion("Kui kaua kestab metsateatise menetlus 2023. aastal?", answer, [
    { citation: 1, evidenceExcerpt: timing },
  ]), false);
  assert.equal(citedEvidenceAnswersQuestion("Kui kaua kestab metsateatise menetlus ja mis on riigilõiv?", answer, [
    { citation: 1, evidenceExcerpt: timing },
  ]), false);
  for (const qualifier of ["menetlustasu", "läbivaatamistasu", "kestlikkus"]) {
    assert.equal(citedEvidenceAnswersQuestion(`Kui kaua kestab metsateatise menetlus ja mis on ${qualifier}?`, answer, [
      { citation: 1, evidenceExcerpt: timing },
    ]), false, qualifier);
  }
});

test("combined notice questions require cited filing instructions as well as a processing period", () => {
  const query = "Kui kaua menetlus kestab? Kuidas esitada metsateatist?";
  const timing = "Keskkonnaamet vaatab teatise läbi 15 tööpäeva jooksul; kui vaja kooskõlastust või ekspertiisi, võib menetlus kesta kuni 30 tööpäeva.";
  const steps = "Esitamise sammud Metsaregistris: Ava metsaregister. Logi sisse. Vali oma kinnistu. Täida metsateatise vorm ja esita see.";
  const answer = { introCitations: [1], parts: [] };
  for (const evidenceExcerpt of [timing, steps]) {
    assert.equal(citedEvidenceAnswersQuestion(query, answer, [{ citation: 1, evidenceExcerpt }]), false);
  }
  assert.equal(citedEvidenceAnswersQuestion(query, answer, [{ citation: 1, evidenceExcerpt: `${steps} ${timing}` }]), true);
  assert.equal(citedEvidenceAnswersQuestion("Kuidas esitada metsateatist ja kui kaua selle menetlemine kestab?", answer, [
    { citation: 1, evidenceExcerpt: `${steps} ${timing}` },
  ]), true);
  assert.equal(citedEvidenceAnswersQuestion(`${query} Kas see kehtib hoiualal?`, answer, [
    { citation: 1, evidenceExcerpt: `${steps} ${timing}` },
  ]), false);
});

test("a notice filing procedure need not repeat the asker's identity", () => {
  const steps = "Esitamise sammud Metsaregistris: Ava metsaregister. Logi sisse. Vali oma kinnistu. Täida metsateatise vorm ja esita see.";
  assert.equal(extractAnswersQuery("Olen metsaomanik. Kuidas ma metsateatise esitan?", steps), true);
  assert.equal(extractAnswersQuery("Kuidas ma esitan metsateatise hoiualal?", steps), false);
  assert.equal(extractAnswersQuery("Kuidas ma esitan metsateatise 2023. aastal?", steps), false);
});

test("repeated follow-ups require relevant evidence from one currently cited source", () => {
  const question = "Kas valgustusraie puhul on metsateatist vaja?";
  const answer = { introCitations: [1], parts: [] };
  const guidance = {
    citation: 1,
    evidenceExcerpt: "Metsateatis esitatakse kavandatavate raiete kohta, välja arvatud valgustusraie.",
  };
  assert.equal(citedEvidenceAnswersQuestion(question, answer, [guidance]), true);
  assert.equal(citedEvidenceAnswersQuestion("Kui kaua metsateatist menetletakse?", answer, [guidance]), false);
  assert.equal(citedEvidenceAnswersQuestion("Kas nii?", answer, [guidance]), false);
  assert.equal(citedEvidenceAnswersQuestion(question, { introCitations: [], parts: [] }, [guidance]), false);
  assert.equal(citedEvidenceAnswersQuestion(question, answer, [{ ...guidance, citation: 2 }]), false);
  assert.equal(citedEvidenceAnswersQuestion(question, { introCitations: [1, 2], parts: [] }, [
    { citation: 1, evidenceExcerpt: "Metsateatise saab esitada Metsaregistri kaudu." },
    { citation: 2, evidenceExcerpt: "Valgustusraie tehakse noore metsa hooldamiseks." },
  ]), false);
});

test("a repeated answer keeps its source caveat within the note limit", () => {
  const caveat = "Kontrolli kehtivat seadust.";
  const result = withRepeatedAnswerNote({ note: caveat });
  assert.ok(result.note.startsWith(caveat));
  assert.match(result.note, /kordab/iu);
  assert.equal(withRepeatedAnswerNote(result).note, result.note);
  const longCaveat = "Kontrolli kehtivat seadust. ".repeat(25);
  assert.equal(withRepeatedAnswerNote({ note: longCaveat }).note, longCaveat);
});

test("fanout enabled keeps unrelated questions free of notice text but notice questions answered", async () => {
  const fanout = { subqueryCount: 2, mergedCandidates: 12 };
  const draftWithFanout = async (query) => {
    const directory = officialServiceCatalogueDocuments();
    const items = rankPublicSearchCandidates(query, directory, {
      intentDocuments: directory,
      now: Date.parse("2026-11-25T12:00:00Z"),
    }).slice(0, 12);
    return createPortalDraft(query, {
      deadlineAt: Date.now() + 4_000,
      searchResults: { total: items.length, items, fanout },
    });
  };

  const unrelated = await draftWithFanout("Kuidas registreerida metsa?");
  assert.equal(unrelated.answer.eyebrow, "Vastust ei leitud");
  assert.doesNotMatch(answerText(unrelated), /metsateatis\w*/iu);

  const notice = await draftWithFanout("Kui kaua metsateatist menetletakse?");
  assert.match(answerText(notice), /(?:15|30)\s+tööpäeva/u);
});
