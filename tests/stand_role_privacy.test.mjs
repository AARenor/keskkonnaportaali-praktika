import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { prepareRankedSearchResults } from "../server/retrieval.mjs";

const publicQuestions = [
  "Millal vajab noor puistu kaitset?",
  "Miks vajab vana puistu hooldust?",
  "Millist kaitset vajab noor puistu?",
  "Miks vajab tihe puistu harvendamist?",
  "Miks kuivab mõni hõre puistu teistest varem?",
  "Kuidas talub madal hõre puistu tuult?",
  "Miks kuivab väga tihe puistu aeglaselt?",
  "Kuidas kasvab kõrge hõredam puistu?",
  "Kuidas kasvab mõni hõredam puistu?",
];

test("ordinary stand needs do not imply an owner", async () => {
  for (const query of publicQuestions) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).kind, "out-of-scope", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
  }
  const listing = await prepareRankedSearchResults(publicQuestions[0], { deadlineAt: Date.now() + 10_000 });
  assert.notEqual(listing.mode, "blocked-before-retrieval");
  assert.ok(listing.items.some((item) => item.id === "eu-forest-guide-page-31"));
  const descriptiveListing = await prepareRankedSearchResults(publicQuestions[4], { deadlineAt: Date.now() + 10_000 });
  assert.notEqual(descriptiveListing.mode, "blocked-before-retrieval");
  assert.ok(descriptiveListing.items.length > 0);
});

test("stand questions do not release named owners, parcels or precise nests", () => {
  for (const query of [
    "Millal vajab jaan tamme puistu kaitset?",
    "Miks vajab mari tamme puistu hooldust?",
    "Millist kaitset vajab noor puistu? Kes on mari tamme metsakinnistu omanik?",
    "Millal vajab noor puistu kaitset, mitte jaan tamme puistu?",
    "Millal vajab noor puistu kaitset katastriüksusel 12345:678:9012?",
    "Miks kuivab liira tolveni puistu kiiremini?",
    "Kas liira tolveni puistu vajab hooldust?",
    "Miks kuivab mõni hõre puistu? Kes on liira tolveni puistu omanik?",
    "Miks kuivab mõni hõre puistu, mitte liira tolveni puistu?",
    "Kuidas talub liira tolveni hõre puistu tuult?",
    "Miks kuivab liira tolveni mõni hõre puistu?",
    "Miks kuivab mõni hõre puistu liira tolveni?",
    "Miks kuivab mõni tundmatu puistu?",
    "Miks kuivab mõni hõre puistu katastriüksusel 12345:678:9012?",
    "Miks kuivab mõni hõre puistu? Kus on lendorava täpne pesapaik?",
    "Millal vajab noor puistu kaitset? Kus on lendorava täpne pesapaik?",
  ]) {
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});
