import assert from "node:assert/strict";
import { test } from "node:test";
import { composeSearchResponse } from "../server/search_response.mjs";
import { publicResponse } from "../server/search_public_response.mjs";

// A card with no answer still shows what its sources actually say about the
// question, projected under the publisher's snippet permission. The stored
// summary of a corpus page is a boilerplate page head and must not stand in
// for that sentence.

const document = (overrides = {}) => ({
  id: "litter-layer",
  title: "Metsamulla kõdukiht",
  url: "https://keskkonnaamet.ee/et/naide-kodu",
  organization: "Keskkonnaamet",
  type: "Juhend",
  retrieval: "official-directory",
  sourceTier: "official",
  summary: "Esileht Uudised Metsamulla kõdukiht",
  content: [
    "Metsamulla kõdukiht katab mullapinda ja laguneb aeglaselt.",
    "Kõdukiht annab mullale toitaineid ning hoiab niiskust.",
    "Muu tekst järgneb siin.",
  ].join(" "),
  ...overrides,
});

test("a no-answer card shows the source sentence about the question", () => {
  const draft = composeSearchResponse("Kas metsamullal olev kõdukiht on metsale kasulik?", [document()], {
    answerable: false,
    hasRelevantResults: true,
  });
  const summary = publicResponse(draft).sources[0].summary;
  assert.match(summary, /kõdukiht/iu);
  assert.doesNotMatch(summary, /^Esileht Uudised/u);
});

test("a source without a matching sentence keeps its own summary", () => {
  const draft = composeSearchResponse("Kas metsamullal olev kõdukiht on metsale kasulik?", [
    document({ content: "Päikesepaiste ja tuul mõjutavad metsa mikrokliimat. See lause ei käsitle mulda." }),
  ], { answerable: false, hasRelevantResults: true });
  assert.equal(publicResponse(draft).sources[0].summary, "Esileht Uudised Metsamulla kõdukiht");
});

test("an answerable card shows its evidence excerpt instead of a snippet", () => {
  const draft = composeSearchResponse("Kas metsamullal olev kõdukiht on metsale kasulik?", [
    document({ evidenceExcerpt: "Kõdukiht hoiab mullas niiskust." }),
  ], { answerable: true, hasRelevantResults: true });
  // The draft carries the source as retrieved, because the evidence snapshot
  // hash covers the summary and a rewrite here would detach its proof.
  assert.equal(draft.sources[0].summary, "Esileht Uudised Metsamulla kõdukiht");
  const published = publicResponse(draft).sources[0];
  assert.equal(published.evidenceExcerpt, "Kõdukiht hoiab mullas niiskust.");
  assert.equal(published.summary, undefined);
});
