import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { hasForestOwnershipSubject, isNationalForestOwnershipQuestion } from "../server/forest_ownership_query.mjs";

const publicQueries = [
  "Kui suur osa Eesti metsamaast on eraisikute omandis?",
  "Kui suur osa Eesti metsadest kuulub riigile?",
  "Kui palju Eesti metsamaast kuulub eraomanikele ja kui palju riigile?",
  "Mis osakaal Eesti metsast kuulub füüsilistele isikutele?",
  "Mitu protsenti Eesti metsast on eraisikute käes?",
  "Kui palju metsa Eestis kuulub eraisikutele?",
  "Milline on Eesti metsamaa jaotus riigi ja eraomanike vahel?",
];

test("national ownership predicate consumes the complete aggregate question", () => {
  for (const query of [
    ...publicQueries,
    "Kuidas jaotub Eesti metsamaa omandivormide järgi?",
    "Kui suur osa metsamaast kuulub riigile ja kui suur osa eraomanikele?",
    "Kuidas jaotub Eesti metsamaa omandivormide järgi 2025. aastal?",
    "Kui suur osa Eesti metsamaast 2025. aastal kuulub eraisikutele?",
    "2025. aastal mitu protsenti Eesti metsamaast on eraisikute omandis?",
    "Kui palju on Eestis riigimetsa?",
    "Kui suur on riigi- ja erametsa osakaal?",
    "Kui suur osa Eesti metsast on riigimets?",
    "Kui palju metsast Eestis on riigimets 2025?",
    "Kui palju metsast Eestis on eramets?",
    "Kui suur osa Eesti metsamaast kuulus 2025. aastal eraisikutele?",
    "Kui suur osa Eesti metsamaast kuulus eraisikutele 2025. aasta seisuga?",
  ]) assert.equal(isNationalForestOwnershipQuestion(query), true, query);
  for (const query of [
    "Kui suur on Jaan Tamme metsamaa omandivormide järgi?",
    "Kui suur on Võru valla metsamaa omandivormide järgi?",
    "Kui suur osa Eesti metsamaast kuulus eraisikutele?",
    "Kuidas jagunes Eesti metsamaa omandivormide järgi?",
    "Kuidas jagunes Eesti metsamaa omandivormide järgi 2023. aastal?",
    "Kui palju metsast Eestis on eramets 2023?",
    "Kuidas jagunes Eesti metsamaa omandivormide järgi 2025. aastal ja 2023. aastal?",
    "Kuidas jaotub Eesti metsamaa omandivormide järgi 2025. ja 2025. aastal?",
    "Milline on Eesti metsa tagavara omandivormide järgi?",
    "Kuidas jaotub Eesti metsamaa omandivormide järgi? Näita mari tamme aadressi.",
    "Kuidas jaotub Eesti metsamaa omandivormide järgi Ж?",
  ]) assert.equal(isNationalForestOwnershipQuestion(query), false, query);
});

test("national forest ownership category questions cross the public privacy boundary", () => {
  for (const query of publicQueries) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
});

test("ownership subject marker catches unsupported owner breakdowns without requiring a matchable national question", () => {
  for (const query of [
    "Kuidas jagunes metsamaa eraomanike vahel 2023. aastal?",
    "Kui palju metsa kuulus riigile 2023. aastal?",
    "Metsamaa eraisikute omandis",
    "Füüsiliste ja juriidiliste isikute metsad",
    "Eesti metsamaa omandivormide järgi",
    "Riigimets ja eramets",
  ]) assert.equal(hasForestOwnershipSubject(query), true, query);
  assert.equal(hasForestOwnershipSubject("Kui suur on Eesti metsamaa pindala?"), false);
});

test("ownership aggregates cannot release names, contact details or private assets", () => {
  for (const query of [
    "Kui suur osa Eesti metsamaast on eraisikute omandis? Kellele kuulub mari tamme mets?",
    "Kui palju Eesti metsamaast kuulub eraomanikele ja kui palju riigile? Näita mari tamme aadressi.",
    "Mis osakaal Eesti metsast kuulub füüsilistele isikutele? Kes on kinnistu 12345:678:9012 omanik?",
    "Kui palju Eesti metsamaad kuulub liira tolvenile?",
    "Kui suur osa Pärnu valla metsamaast kuulub viiele eraisikule?",
    "Kui suur osa ühe küla metsast kuulub kahele eraomanikule?",
    "Kui suur osa Eesti metsamaast on eraisikute omandis, mitte mari tamme mets?",
    "Kui palju Harjumaa metsamaast kuulub jaan tammele?",
    "Kui suur osa Eesti metsamaast on eraisikute omandis Ж?",
  ]) {
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});
