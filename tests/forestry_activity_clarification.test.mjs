import assert from "node:assert/strict";
import test from "node:test";

import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const documents = officialServiceCatalogueDocuments();
const searchResults = { items: documents, total: documents.length };

async function readAnswer(query) {
  return searchEnvironmentLive(query, {
    searchResults,
    useCache: false,
    recordSearch: async () => {},
    generateAnswer: async () => null,
    // Keep this test offline: hydration is skipped when less than 500 ms remain.
    deadlineAt: Date.now() + 450,
  });
}

function answerText(result) {
  return [result.answer?.intro, ...(result.answer?.parts || []).map((part) => part.text), result.clarification]
    .filter(Boolean).join(" ");
}

test("an unnamed forestry activity requires the activity, not personal location", async () => {
  for (const query of [
    "Kas metsas selle töö jaoks luba vaja?",
    "Millised nõuded kehtivad metsas selle töö tegemisel?",
    "Kas ma pean selle töö jaoks metsas luba küsima?",
    "Kellelt küsida metsas selle töö jaoks luba?",
  ]) {
    const result = await readAnswer(query);
    const text = answerText(result);
    assert.match(text, /millis(?:e|t) (?:töö|tegevus)/iu, query);
    assert.doesNotMatch(text, /aadress|katastritunnus|isiku nimi/iu, query);
    assert.deepEqual(result.answer.introCitations, [], query);
  }
});

test("general forestry and an explicitly named activity are not treated as unnamed", async () => {
  const general = await readAnswer("Mis on metsateatis?");
  assert.match(answerText(general), /kavandatava/iu);
  assert.ok(general.answer.introCitations.length > 0);
  assert.doesNotMatch(answerText(general), /millis(?:e|t) (?:töö|tegevus)/iu);

  const explicit = await readAnswer("Kas metsas selle harvendusraie jaoks luba vaja?");
  assert.doesNotMatch(answerText(explicit), /millis(?:e|t) (?:töö|tegevus)/iu);
  const namedAfterReference = await readAnswer("Kas metsas selle töö, istutamise jaoks luba vaja?");
  assert.doesNotMatch(answerText(namedAfterReference), /millis(?:e|t) (?:töö|tegevus)/iu);

  const overview = await readAnswer("Mida ma pean metsas lubade kohta teadma?");
  const generalPermission = await readAnswer("Kellelt küsida metsas luba?");
  assert.doesNotMatch(answerText(generalPermission), /millis(?:e|t) (?:töö|tegevus)/iu);
  assert.doesNotMatch(answerText(overview), /millis(?:e|t) (?:töö|tegevus)/iu);
});

test("an unrelated unresolvable question is not converted into an activity clarification", async () => {
  const result = await readAnswer("Milline on metsa pindala planeedil Neptuun?");
  assert.doesNotMatch(answerText(result), /millis(?:e|t) (?:töö|tegevus)/iu);
  assert.deepEqual(result.answer.introCitations, []);
});
