import assert from "node:assert/strict";
import test from "node:test";
import { answerEvidenceNamesQuestionSubject } from "../server/answer_coverage.mjs";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";

// The shipped failure: a mushroom-events page was accepted as the answer to a
// question about where forest data come from, because "metsaandide" shares a
// character prefix with the misspelled "metsandmed".
const MUSHROOM_EXCERPT = "Septembris-oktoobris toimub üle Eesti seenenäituseid ja ühiseid seeneretki, kus metsaandide määramisel tulevad appi mükoloogid. Esileht Uudised Mükoloogid jagavad riigimetsas seenetarkust.";

test("a neighbouring page does not speak to a forest-data question", () => {
  assert.equal(answerEvidenceNamesQuestionSubject("Kus metsandmed tulevad", MUSHROOM_EXCERPT), false);
});

test("a cited passage on the asked subject is accepted", () => {
  const excerpt = "Metsamaa pindala oli 2025. aastal 2 360,2 tuhat ha ja 2016. aastal 2 313,6 tuhat ha.";
  assert.equal(answerEvidenceNamesQuestionSubject("Kui palju on Eestis metsamaad?", excerpt), true);
});

test("an empty question or evidence never matches", () => {
  assert.equal(answerEvidenceNamesQuestionSubject("", MUSHROOM_EXCERPT), false);
  assert.equal(answerEvidenceNamesQuestionSubject("Kus metsandmed tulevad", ""), false);
});

test("data-origin phrasing routes to the reviewed data-source evidence", () => {
  for (const question of [
    "Kus metsandmed tulevad",
    "Kust metsaandmed tulevad",
    "Kust pärinevad metsaandmed",
    "Kus metsandusandmed tulevad",
  ]) {
    assert.equal(resolvePublicForestryIntent(question)?.kind, "forest-data-sources", question);
  }
});

test("the data-origin route does not capture an area or a method question", () => {
  assert.equal(resolvePublicForestryIntent("Kui palju on Eestis metsamaad?")?.kind, "forest-area");
  assert.notEqual(resolvePublicForestryIntent("Kuidas metsaandmeid kogutakse?")?.kind, "forest-data-sources");
});
