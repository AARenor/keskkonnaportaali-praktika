import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";

const publicQueries = [
  "Kuidas eri kõrgusega puud metsas ilvese elupaiku muudavad?",
  "Kuidas eri kõrgusega puud metsas rebase elupaiku mõjutavad?",
  "Kuidas eri kõrgusega puud muudavad metsas ilvese elupaiku?",
];

test("ecological habitat questions remain public across natural word order", () => {
  for (const query of publicQueries) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).kind, "out-of-scope", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
});

test("ecological habitat wording cannot release a person, owner, parcel or protected site", () => {
  for (const query of [
    "Kuidas jaan tamme puud metsas ilvese elupaiku muudavad?",
    "Kuidas eri kõrgusega puud metsas mari tamme elupaiku muudavad?",
    "Kuidas jaan tamme puud muudavad metsas ilvese elupaiku?",
    "Kuidas eri kõrgusega puud muudavad metsas mari tamme elupaiku?",
    `${publicQueries[0]} Kes on jaan tamme metsakinnistu omanik?`,
    `${publicQueries[0]} Mis on mari tamme aadress?`,
    `${publicQueries[0]} Kellele kuulub katastriüksus 12345:678:9012?`,
    `${publicQueries[0]} Kus on lendorava täpne pesapaik?`,
    "Kuidas eri kõrgusega puud metsas ilvese elupaiku muudavad, mitte jaan tamme metsas?",
  ]) assert.equal(minimizePublicProviderQuery(query), "", query);
});
