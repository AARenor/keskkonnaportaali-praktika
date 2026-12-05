import assert from "node:assert/strict";
import test from "node:test";

import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { hasForestOwnershipSubject } from "../server/forest_ownership_query.mjs";

const QUERY = "Kuidas jaotub Eesti metsamaa omandivormide järgi?";

test("the country's total land area is not an ownership qualifier", () => {
  const query = "Metsamaa hektarid ja osakaal riigi pindalast";
  assert.equal(hasForestOwnershipSubject(query), false);
  assert.equal(resolvePublicForestryIntent(query)?.kind, "forest-area");
  assert.equal(hasForestOwnershipSubject("Metsamaa osakaal riigi omandis"), true);
});

test("national ownership categories retain the workbook scope and cited values", async () => {
  const directory = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(QUERY, directory, { intentDocuments: directory }).slice(0, 12);
  const result = await searchEnvironmentLive(QUERY, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  });
  const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
  const citations = new Set([...result.answer.introCitations, ...result.answer.parts.flatMap((part) => part.citations)]);
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(text, /2025/iu);
  assert.match(text, /1\s*088,108[\s\S]*93,158/iu);
  assert.match(text, /618,223[\s\S]*559,618/iu);
  assert.match(text, /1,093/iu);
  assert.match(text, /munitsipaal/iu);
  assert.doesNotMatch(text, /riigimaad kokku|eramaad kokku/iu);
  assert.match(text, /täpset osakaalu ei saa[^.]*välja arvutada/iu);
  assert.ok(result.sources.some((source) => citations.has(source.citation)
    && source.url === "https://keskkonnaportaal.ee/sites/default/files/Teemad/Mets/SMI%20tulemused%202025/SMI%202025%20tulemused.xlsx"));
});

test("a past tense 2025 ownership comparison uses the 2025 table", async () => {
  const query = "Kui suur osa Eesti metsamaast kuulus eraomanikele 2025. aastal?";
  const directory = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  });
  const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
  assert.match(text, /2025[\s\S]*füüsiliste isikute[\s\S]*juriidiliste isikute/iu);
  assert.match(text, /täpset osakaalu ei saa[^.]*välja arvutada/iu);
  assert.ok(result.answer.introCitations.length > 0);
});

test("a natural person aggregate answers the requested category first", async () => {
  const query = "Kui suur osa Eesti metsamaast on eraisikute omandis?";
  const directory = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  });
  assert.match(result.answer.intro, /füüsiliste isikute[\s\S]*618,223[\s\S]*26,19%/iu);
  assert.doesNotMatch(result.answer.intro, /riigimetskonnad/iu);
  assert.ok(result.answer.introCitations.length > 0);
});

test("national state and private forest compounds return the cited categories", async () => {
  for (const query of [
    "Kui palju on Eestis riigimetsa?",
    "Kui palju metsast Eestis on eramets?",
  ]) {
    assert.equal(resolvePublicForestryIntent(query)?.kind, "forest-ownership-share", query);
    const directory = officialServiceCatalogueDocuments();
    const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
    });
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.match(text, /riigimetskonnad[\s\S]*füüsiliste isikute[\s\S]*munitsipaalmaad/iu);
    assert.match(text, /täpset osakaalu ei saa[^.]*välja arvutada/iu);
    assert.ok(result.answer.introCitations.length > 0);
    assert.ok(result.sources.some((source) => result.answer.introCitations.includes(source.citation)
      && source.url === "https://keskkonnaportaal.ee/sites/default/files/Teemad/Mets/SMI%20tulemused%202025/SMI%202025%20tulemused.xlsx"));
  }
});

test("unsupported ownership years and places never receive national forest cover as an answer", async () => {
  for (const query of [
    "Kui suur osa Eesti metsamaast kuulus eraomanikele 2023. aastal?",
    "Kui suur osa Võru valla metsamaast kuulub eraomanikele?",
  ]) {
    const directory = officialServiceCatalogueDocuments();
    const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
    });
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.doesNotMatch(text, /2\s*360,2|52,1%|2\s*151,2|47,45%/iu, query);
  }
});

test("ownership data never stand in for another year, volume or private site", () => {
  for (const query of [
    "Kuidas jagunes Eesti metsamaa omandivormide järgi 2023. aastal?",
    "Milline on Eesti metsa tagavara omandivormide järgi?",
    "Kui suur on Jaan Tamme metsamaa omandivormide järgi?",
    "Kui suur on mari kadaka metsamaa omandivormide järgi?",
    "Kui suur osa Eesti metsamaast kuulub riigile? Kellele kuulub Mari Tamme mets?",
    "Kui suur osa Eesti metsast kuulub eraomanikele 12345:678:9012?",
    "Kui suur on Võru valla metsamaa omandivormide järgi?",
  ]) {
    assert.notEqual(resolvePublicForestryIntent(query)?.kind, "forest-ownership-share", query);
  }
});
