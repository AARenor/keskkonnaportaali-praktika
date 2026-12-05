import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { prepareRankedSearchResults } from "../server/retrieval.mjs";

const questions = [
  "Kui sageli võib metsamaa seisund muutuda?",
  "Kui kiiresti võib metsamaa kuivada?",
  "Kui kiiresti saab metsamaa kuivada?",
  "Kui sageli võiks metsaeraldis muutuda?",
  "Kui kõrge peab puistu olema, et seda küpseks peetaks?",
  "Kui kiiresti võib metsamaa muutuda selle kuivamisega?",
];

test("frequency and degree questions about a forest asset are not an owner lookup", async () => {
  for (const query of questions) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).kind, "out-of-scope", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
  const listing = await prepareRankedSearchResults(questions[2], { deadlineAt: Date.now() + 10_000 });
  assert.notEqual(listing.mode, "blocked-before-retrieval");
  assert.ok(listing.items.length > 0);
});

test("modal frame never releases owner, contact, parcel or nest lookup", () => {
  for (const query of [
    "Kui kiiresti võib liira tolveni metsamaa kuivada?",
    "Kui sageli võib mari tamme metsamaa seisund muutuda?",
    "Kui sageli võib metsamaa seisund muutuda? Kes on mari tamme metsakinnistu omanik?",
    "Kui kiiresti võib metsamaa kuivada, mitte liira tolveni metsamaa?",
    "Kui kiiresti võib metsamaa kuivada liira tolveni?",
    "Kui kiiresti võib metsamaa katastriüksusel 12345:678:9012 kuivada?",
    "Kui kiiresti võib metsamaa kuivada? Mis on mari tamme aadress?",
    "Kui kiiresti võib metsamaa kuivada? Kus on lendorava täpne pesapaik?",
  ]) assert.equal(minimizePublicProviderQuery(query), "", query);
});
