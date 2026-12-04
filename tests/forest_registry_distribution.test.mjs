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
      assert.doesNotMatch(text, /\bwfs\b/iu);
    } else {
      assert.match(text, /wfs/iu);
      assert.match(text, /(?:loo|luua|lisa|lisada)[\s\S]*ühendus/iu);
      assert.match(text, /vali[\s\S]*kiht/iu);
      assert.match(text, /gsavalik\.envir\.ee\/geoserver\/metsaregister\/ows/iu);
    }
    assert.ok(result.sources.some((source) => citations.has(source.citation)
      && ["https://keskkonnaportaal.ee/et/avaandmed/metsaregistri-andmestikud", "https://keskkonnaportaal.ee/et/avaandmed/geoserver"].includes(source.url)));
    assert.doesNotMatch(text, /https?:\/\/\S+\.(?:zip|csv|gpkg|shp)\b/iu);
  });
}
