import assert from "node:assert/strict";
import test from "node:test";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { analyzePublicSearchQuery, assessSearchQuery } from "../server/search_query_assessment.mjs";

const catalogue = officialServiceCatalogueDocuments().filter(({ sourceTier }) => sourceTier === "official");
const rank = (query) => rankPublicSearchCandidates(query, catalogue, { intentDocuments: catalogue });

for (const query of [
  "Kas eri kõrgusel kasvavad puud ja põõsad on metsloomadele kasulikud?",
  "Miks on metsloomadele kasulik, kui puistu on mitmekihiline?",
  "Kuidas mõjutab metsa mitmekihilisus ilvese elupaiku?",
]) {
  test(`a forest habitat question retains habitat links: ${query}`, () => {
    assert.equal(assessSearchQuery(query).kind, "answerable");
    const routes = analyzePublicSearchQuery(query).candidateRouteClasses;
    assert.equal(routes.includes("official_indicator_or_report"), false);
    const ranked = rank(query).slice(0, 12);
    assert.notEqual(ranked[0]?.id, "wildlife-status-2025");
    const habitat = ranked.find(({ id }) => id === "eu-forest-guide-page-15");
    assert.match(habitat?.content || "", /Puistukihtide mitmekesisus pakub arvukaid elupaiku/u);
  });
}

test("an ecological effect on animal abundance is not a request for a count", () => {
  const query = "Kuidas mõjutab metsa mitmekihilisus metsloomade arvukust?";
  assert.equal(analyzePublicSearchQuery(query).candidateRouteClasses.includes("official_indicator_or_report"), false);
  assert.notEqual(rank(query)[0]?.id, "wildlife-status-2025");
});

for (const [query, expectedRoute, expectedSource] of [
  ["Kas metsloomade arvukus on kasvanud?", "official_indicator_or_report", "wildlife-status-2025"],
  ["Kui palju põtru elab Eestis?", "official_indicator_or_report", "moose-population-2025"],
  ["Kust leian ulukite seireandmed?", "official_data_or_api", "wildlife-status-2025"],
  ["Millal algab linnujaht Eestis?", "official_indicator_or_report", "bird-hunting-season-2026"],
]) {
  test(`requested wildlife report or guidance keeps its specialist lead: ${query}`, () => {
    assert.equal(analyzePublicSearchQuery(query).primaryRouteClass, expectedRoute);
    const ranked = rank(query);
    assert.equal(ranked[0]?.id, expectedSource);
    assert.equal(ranked.some(({ id }) => id === "eu-forest-guide-page-15"), false);
  });
}
