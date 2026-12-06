import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";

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
