import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack, selectGeneralReadingSources } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { sourceResourceKey, sourceWitnessKey } from "../server/source-identity.mjs";

const question = "Kuidas toetab lagupuit metsa elurikkust?";
const pages = reviewedEuForestGuideDocuments();
const broad = pages.find(({ id }) => id === "eu-forest-guide-page-7");
const specific = pages.find(({ id }) => id === "eu-forest-guide-page-26");

// Both witnesses are actually reviewed extracts from the same publication.
test("the ordinary model pack keeps the best eligible page of a publication", () => {
  assert.equal(sourceResourceKey(broad.url), sourceResourceKey(specific.url));
  assert.notEqual(sourceWitnessKey(broad), sourceWitnessKey(specific));
  const listing = rankPublicSearchCandidates(question, [broad, specific], {
    filters: { source: "all", category: "", year: null, sort: "relevance" },
  });
  assert.ok(listing.some(({ id }) => id === broad.id));
  assert.ok(listing.some(({ id }) => id === specific.id));
  assert.equal(selectGeneralReadingSources(question, [broad])[0]?.id, broad.id);
  assert.equal(selectGeneralReadingSources(question, [specific])[0]?.id, specific.id);

  const selected = selectGeneralReadingSources(question, [broad, specific]);
  assert.deepEqual(selected.map(({ id }) => id), [specific.id]);
  const pack = buildEvidencePack({
    sources: selected.map((source, index) => ({ ...source, citation: index + 1 })),
    query: question,
    plan: { kind: "general-passage-reading" },
  });
  assert.equal(pack.entries.length, 1);
  assert.equal(pack.entries[0].url, specific.url);
  assert.equal(pack.entries[0].locator.replace(/\s+/gu, " "), specific.locator);
  assert.ok(pack.entries[0].content.includes("Lagupuit omab metsaökosüsteemis olulist rolli"));
  assert.ok(pack.entries[0].content.length <= 700);
});

test("duplicate and denied witnesses do not hide an eligible page", () => {
  const denied = { ...specific, _sourcePolicyBinding: "not-the-reviewed-policy" };
  assert.deepEqual(selectGeneralReadingSources(question, [denied, specific, specific]).map(({ id }) => id), [specific.id]);
});
