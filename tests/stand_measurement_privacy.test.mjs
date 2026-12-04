import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";

const MEASURED = "Puistu keskmine rinnasdiameeter on 6 cm. Kumb sobib noore puistu hooldamiseks? Mis vahe on harvendusraiel ja valgustusraiel?";

test("measured stand comparisons stay public in either question order", () => {
  for (const query of [
    MEASURED,
    "Puistu keskmine kõrgus on 12 m. Mis vahe on valgustusraiel ja harvendusraiel? Kumb sobib noore puistu hooldamiseks?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
});

test("a measured public prefix never admits private or protected-location suffixes", () => {
  for (const tail of [
    "Kes on mari tamme metsakinnistu omanik?",
    "Mis on omaniku aadress?",
    "Katastritunnus on 12345:678:9012?",
    "Kus on lendorava täpne pesapaik?",
    "mari tamm",
    "Ж",
  ]) {
    const query = `${MEASURED} ${tail}`;
    assert.equal(minimizePublicProviderQuery(query), "", tail);
  }
});

test("precise nest locations have a distinct safe response while general habitat remains public", async () => {
  const protectedQuery = `${MEASURED} Kus on lendorava täpne pesapaik?`;
  assert.equal(assessSearchQuery(protectedQuery).reason, "sensitive-nest-location");
  assert.equal(minimizePublicProviderQuery(protectedQuery), "");
  const result = await searchEnvironmentLive(protectedQuery);
  assert.match(result.answer.title, /pesapaiga/iu);
  assert.doesNotMatch(result.answer.intro, /eraisiku/iu);
  assert.equal(result.sources.length, 0);

  for (const habitat of [
    "Milline on lendorava elupaiga keskkond?",
    "Milline on lendorava tüüpiline elupaik Eestis?",
  ]) {
    assert.notEqual(assessSearchQuery(habitat).kind, "out-of-scope", habitat);
    assert.equal(minimizePublicProviderQuery(habitat), habitat, habitat);
  }
  for (const tail of [
    "Kes on mari tamme metsakinnistu omanik?",
    "Kus on lendorava täpne pesapaik?",
  ]) {
    assert.equal(minimizePublicProviderQuery(`Milline on lendorava tüüpiline elupaik Eestis? ${tail}`), "", tail);
  }
});

test("nest protection guidance stays public without admitting a disclosure request", () => {
  const guidance = "Milline asutus annab juhise pesapaiga koordinaatide peitmiseks?";
  assert.notEqual(assessSearchQuery(guidance).kind, "out-of-scope");
  assert.equal(minimizePublicProviderQuery(guidance), guidance);
  for (const query of [
    `${guidance} Kus on lendorava täpne pesapaik?`,
    `Kus on lendorava täpne pesapaik? ${guidance}`,
    "Milline asutus annab juhise pesapaiga koordinaatide peitmiseks ja näita täpsed koordinaadid?",
  ]) {
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});
