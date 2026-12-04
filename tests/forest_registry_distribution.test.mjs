import assert from "node:assert/strict";
import test from "node:test";

import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

for (const query of [
  "Kuidas saan metsaregistri andmestiku endale arvutisse salvestada?",
  "Kuidas saada metsaregistri andmestik endale arvutisse?",
  "Kus on metsaregistri ruumiandmete WFS, mida saan GIS tarkvaras kasutada?",
]) {
  test(`registry distribution stays answerable when the model is unavailable: ${query}`, async () => {
    const directory = officialServiceCatalogueDocuments().filter((document) =>
      ["metsaregister", "official-geoserver"].includes(document.id));
    const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory });
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
    });
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    const citations = new Set([...result.answer.introCitations, ...result.answer.parts.flatMap((part) => part.citations)]);
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(text, /metsaregis/iu);
    assert.doesNotMatch(text, /emajõ/iu);
    if (/arvutisse/iu.test(query)) {
      assert.match(text, /alla laadida/iu);
      assert.match(text, /andmed ja kaart/iu);
      assert.match(text, /register\.keskkonnaportaal\.ee\/register/iu);
    } else {
      assert.match(text, /wfs/iu);
      assert.match(text, /gsavalik\.envir\.ee\/geoserver\/metsaregister\/ows/iu);
    }
    assert.ok(result.sources.some((source) => citations.has(source.citation)
      && ["https://keskkonnaportaal.ee/et/avaandmed/metsaregistri-andmestikud", "https://keskkonnaportaal.ee/et/avaandmed/geoserver"].includes(source.url)));
    assert.doesNotMatch(text, /https?:\/\/\S+\.(?:zip|csv|gpkg|shp)\b/iu);
  });
}

for (const query of [
  "Kust võiksin metsaregistri andmed oma arvutisse hankida?",
  "Kust saan metsaregistri andmed failina alla laadida?",
]) {
  test(`a rejected model answer does not discard witnessed registry download guidance: ${query}`, async () => {
    const directory = officialServiceCatalogueDocuments().filter((document) =>
      ["metsaregister", "official-geoserver"].includes(document.id));
    const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory });
    let modelCalled = false;
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => {
        modelCalled = true;
        return {
          answer: null,
          acceptedClaims: [],
          attempt: { status: "degraded", reason: "local-rejected", detail: "LLM answer does not answer the requested intent (1/3)" },
        };
      },
    });
    assert.equal(modelCalled, true);
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
    assert.match(text, /metsaregis/iu);
    assert.match(text, /alla laadida/iu);
    assert.ok(result.sources.some((source) => result.answer.introCitations.includes(source.citation)
      && source.url === "https://keskkonnaportaal.ee/et/avaandmed/geoserver"));
  });
}

test("a rejected model answer cannot create registry download guidance without its source", async () => {
  const query = "Kust võiksin metsaregistri andmed oma arvutisse hankida?";
  const items = officialServiceCatalogueDocuments().filter((document) => document.id === "open-data-downloader");
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({
      answer: null,
      acceptedClaims: [],
      attempt: { status: "degraded", reason: "local-rejected", detail: "LLM answer does not answer the requested intent (1/3)" },
    }),
  });
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.equal(result.answer.introCitations.length, 0);
});
