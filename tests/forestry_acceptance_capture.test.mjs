import assert from "node:assert/strict";
import test from "node:test";

import { reviewView } from "../scripts/evaluate_forestry_acceptance.mjs";

const source = { citation: 1, title: "Allikas", url: "https://keskkonnaportaal.ee/example" };
const witness = new Set([source]);
const result = (answer, extra = {}) => ({ answer, sources: [source], ...extra });

test("captures visible advice separately without attributing nearby citations to it", () => {
  for (const refs of [[], [1]]) {
    const view = reviewView(result({
      eyebrow: "Osaline vastus", intro: "Allika sisu.", introCitations: refs,
      note: "Enne raiet küsi Keskkonnaametilt nõu.",
      internalOnly: "hidden field",
    }, { clarification: "Kohalikud piirangud vajavad kontrolli.", hidden: "hidden field" }), witness);
    assert.deepEqual(view.sections, [{ text: "Allika sisu.", refs }]);
    assert.equal(view.note, "Enne raiet küsi Keskkonnaametilt nõu.");
    assert.equal(view.clarification, "Kohalikud piirangud vajavad kontrolli.");
    assert.equal(JSON.stringify(view).includes("hidden field"), false);
    assert.equal(view.invalidCitation, false);
  }
});

test("captures only notes and clarification rendered in the actual card", () => {
  const redundant = "Vastuses kasutatakse ainult kuvatud ametlikke allikaid. Õigusliku või asukohapõhise otsuse puhul kontrolli alati algallikat.";
  assert.equal(reviewView(result({ intro: "x", note: redundant }), witness).note, undefined);
  const noAnswer = result({ eyebrow: "Vastust ei leitud", intro: "x", note: "peidetud" }, { clarification: "peidetud" });
  const hidden = reviewView(noAnswer, witness, { listing: { items: [{}] } });
  assert.equal(hidden.note, undefined);
  assert.equal(hidden.clarification, undefined);
  assert.equal(reviewView(noAnswer, witness, { listing: { items: [] } }).note, "peidetud");
  assert.equal(reviewView(result({ intro: "x", note: "peidetud" }), witness, { followUp: true }).note, undefined);
  assert.equal(reviewView(result({ eyebrow: "Osaline vastus", intro: "x", note: "nähtav" }), witness, { followUp: true }).note, "nähtav");
  assert.equal(reviewView(result({ eyebrow: "Osaline vastus", intro: "nähtav", note: "nähtav" }), witness, { followUp: true }).note, undefined);
  assert.equal(reviewView(result({ eyebrow: "Vastust ei leitud", intro: "x", note: "nähtav" }), witness, { followUp: true }).note, "nähtav");
  assert.equal(reviewView(result({ intro: "x" }, { clarification: "peidetud" }), witness, { followUp: true }).clarification, undefined);
});

test("visible fields are bounded without altering section or citation identity", () => {
  const view = reviewView(result({ intro: "x", introCitations: [1], note: "n".repeat(5000) }, { clarification: "c".repeat(5000) }), witness);
  assert.equal(view.note.length, 4000);
  assert.equal(view.clarification.length, 4000);
  assert.deepEqual(view.sections, [{ text: "x", refs: [1] }]);
  assert.equal(view.sources[0].citation, 1);
  assert.equal(view.sources[0].visible, true);
});

test("records visible section headings without inventing numbered step headings", () => {
  const view = reviewView(result({
    format: "procedure",
    parts: [
      { title: "Kontrolli piiranguid", text: "Esimene osa", citations: [1] },
      { role: "step", step: 1, title: "Samm 1", text: "Teine osa", citations: [] },
    ],
  }), witness);
  assert.deepEqual(view.sections, [
    { title: "Kontrolli piiranguid", text: "Esimene osa", refs: [1] },
    { text: "Teine osa", refs: [] },
  ]);
});
