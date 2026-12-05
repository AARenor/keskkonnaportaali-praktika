import assert from "node:assert/strict";
import test from "node:test";
import { answersAskedConcept } from "../server/answer_coverage.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const careQuestion = "Kas kaitsealal on metsa hooldamine lubatud?";
const catalogue = officialServiceCatalogueDocuments();
const campfire = catalogue.find((source) => source.id === "campfire-guidance");

// Synthetic statements exercise the wording boundary, not a legal decision.
test("protected-area permission must address the activity actually asked", () => {
  assert.equal(answersAskedConcept(careQuestion, campfire.content), false);
  assert.equal(answersAskedConcept(careQuestion, "Metsa hooldamine parandab puistu tervist. Kaitsealal tohib lõket teha."), false);
  assert.equal(answersAskedConcept(careQuestion, "Metsa hooldamine võib parandada puistu tervist. Kaitsealal tohib lõket teha."), false);
  assert.equal(answersAskedConcept(careQuestion, "Metsa hooldamine parandab puistu tervist, kuid kaitsealal tohib lõket teha."), false);
  assert.equal(answersAskedConcept(careQuestion, "Kaitsealal on metsa hooldamine lubatud kaitsekorras toodud tingimustel."), true);
  assert.equal(answersAskedConcept(careQuestion, "Kaitsealal võib metsa hooldada ja lõket teha üksnes kaitsekorras toodud tingimustel."), true);
  assert.equal(answersAskedConcept("Kas kaitsealal võib metsa hooldada?", "Kaitsealal on metsa hooldamine lubatud kaitsekorras toodud tingimustel."), true);
  assert.equal(answersAskedConcept("Kas Harjumaal kaitsealal tohib metsi hooldada?", "Kaitsealal on metsa hooldamine lubatud kaitsekorras toodud tingimustel."), true);
  assert.equal(answersAskedConcept("Kas kaitsealal on metsahooldus lubatud?", "Kaitsealal on metsa hooldamine lubatud kaitsekorras toodud tingimustel."), true);
});

test("other activities, broad restrictions and forest notices keep their own coverage", () => {
  assert.equal(answersAskedConcept("Kas kaitsealal tohib lõket teha?", campfire.content), true);
  assert.equal(answersAskedConcept("Millised piirangud kehtivad kaitsealal?", "Kaitsealal kehtivad eraldi piirangud."), true);
  assert.equal(answersAskedConcept("Kas kaitsealal tohib metsateatist esitada?", "Kaitsealal võib metsateatise esitada Keskkonnaametile."), true);
  assert.equal(answersAskedConcept("Kas kaitsealal tohib seeni korjata?", "Kaitsealal tohib marju korjata."), false);
  assert.equal(answersAskedConcept("Kas hoiualal on metsa raiumine lubatud?", "Hoiualal võib metsaraiet teha kaitsekorras sätestatud tingimustel."), true);
});

test("the ordinary final reader never presents camping as forest-care permission", async () => {
  const response = await searchEnvironmentLive(careQuestion, {
    deadlineAt: Date.now() + 6_500,
    searchResults: { total: catalogue.length, items: catalogue, evidenceCandidates: catalogue },
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  const text = [response.answer?.intro, ...(response.answer?.parts || []).map((part) => part.text)].filter(Boolean).join(" ");
  assert.doesNotMatch(text, /telki|lõket|lõkke/iu);
  if ((response.answer?.introCitations || []).length || (response.answer?.parts || []).length) {
    assert.match(text, /hoold/iu);
  }
});
