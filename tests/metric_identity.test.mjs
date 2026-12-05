import assert from "node:assert/strict";
import test from "node:test";

import { givesAskedAmount } from "../server/answer_coverage.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

test("per hectare forest measurements require a matching measured unit and subject", () => {
  const query = "Kui suur on Eesti metsamaa puidutagavara hektari kohta?";
  assert.equal(givesAskedAmount(query, "Metsamaa pindala on 2 360,2 tuhat hektarit ja kasvava metsa tagavara 466 miljonit m³."), false);
  assert.equal(givesAskedAmount(query, "Metsamaa kasvava metsa tagavara on 197,5 m³/ha."), true);
  assert.equal(givesAskedAmount("Kui suur on Eesti metsa juurdekasv hektari kohta?", "Metsamaa juurdekasv oli 6,6 tihumeetrit hektari kohta aastas."), true);
  assert.equal(givesAskedAmount(query, "Puidutagavara oli 466 miljonit m³ ning juurdekasv 6,6 tihumeetrit hektari kohta aastas."), false);
  assert.equal(givesAskedAmount(query, "Puidutagavara oli 466 miljonit m³. Juurdekasv oli 6,6 tihumeetrit hektari kohta aastas."), false);
});

test("duration and forestry event counts cannot be replaced by area or percentages", () => {
  assert.equal(givesAskedAmount("Kui kaua metsateatise läbivaatamine kestab?", "Metsateatiste arv kasvas 12 protsenti."), false);
  assert.equal(givesAskedAmount("Kui kaua metsateatise läbivaatamine kestab?", "Metsateatise läbivaatamine kestab 15 tööpäeva."), true);
  assert.equal(givesAskedAmount("Mitu metsatulekahju Eestis oli?", "Metsatulekahjude pindala oli 80 hektarit."), false);
  assert.equal(givesAskedAmount("Mitu metsatulekahju Eestis oli?", "Eestis toimus 60 metsatulekahju."), true);
  assert.equal(givesAskedAmount("Mitu metsatulekahju Eestis oli?", "Metsatulekahjude arvu ei ole avaldatud."), true);
});
test("ranked public answer cannot substitute total stock for stock per hectare", async () => {

  const query = "Kui suur on Eesti metsamaa puidutagavara hektari kohta?";
  const directory = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now(),
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  });
  const text = [result.answer.intro, ...result.answer.parts.map((part) => part.text)].join(" ");
  assert.doesNotMatch(text, /466\s+miljonit\s+m³/iu);
});

test("a correct per hectare source remains usable on timeout", async () => {
  const query = "Kui suur on Eesti metsa juurdekasv hektari kohta?";
  const directory = officialServiceCatalogueDocuments();
  const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
  const result = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now(),
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  });
  assert.match(result.answer.intro, /6,6\s+tihumeetrit hektari kohta/iu);
  assert.ok(result.answer.introCitations.length > 0);
});
