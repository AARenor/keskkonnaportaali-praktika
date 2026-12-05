import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { EU_FOREST_GUIDE_META, EU_FOREST_GUIDE_PASSAGES } from "../server/eu_forest_guide_data.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";

const questions = [
  "Kuidas säilitada metsas erinevate liikide elupaiku?",
  "Kuidas kaitsta metsas eri liikide elupaiku?",
  "Miks säilitada metsades erinevate loomade elupaiku?",
];

test("generic forest habitat questions pass the public input boundary", () => {
  for (const query of questions) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).kind, "out-of-scope", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
});

test("habitat questions do not release named people, private holdings or sensitive sites", () => {
  for (const query of [
    "Kuidas säilitada metsas jaan tamme liikide elupaiku?",
    "Kuidas säilitada metsas erinevate liikide elupaiku? Kellele kuulub jaan tamme mets?",
    "Kuidas säilitada metsas erinevate liikide elupaiku, mitte mari tamme metsas?",
    "Kuidas säilitada metsas viie eraomaniku liikide elupaiku?",
    "Kuidas säilitada metsas erinevate liikide elupaiku? Mis on mari tamme aadress?",
    "Kuidas säilitada metsas erinevate liikide elupaiku? Kellele kuulub katastriüksus 12345:678:9012?",
    "Kuidas säilitada metsas erinevate liikide elupaiku? Kus on lendorava täpne pesapaik?",
  ]) assert.equal(minimizePublicProviderQuery(query), "", query);
});

test("the ordinary question has a locally available, reading-permitted official guide route", () => {
  const query = questions[0];
  const documents = officialServiceCatalogueDocuments();
  const ranked = rankPublicSearchCandidates(query, documents, { intentDocuments: documents });
  const source = ranked.find((entry) => entry.id === "eu-forest-guide-page-23");
  assert.ok(source);
  assert.match(EU_FOREST_GUIDE_META.attribution, /CC BY 4\.0/u);
  assert.match(EU_FOREST_GUIDE_PASSAGES.find((entry) => entry.page === 23).excerpt, /mikroelupai[kg]/u);
});
