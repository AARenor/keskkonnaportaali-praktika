import test from "node:test";
import assert from "node:assert/strict";
import { answerPartsPresentation } from "../src/answer_parts.js";

test("procedure parts sort into cited one based steps without merging claims", () => {
  const presentation = answerPartsPresentation({
    format: "procedure",
    parts: [
      { role: "step", step: 2, title: "Esita teatis", text: "Esita teatis enne raiet.", citations: [3] },
      { role: "step", step: 1, title: "Kontrolli tingimusi", text: "Kontrolli kinnistu piiranguid.", citations: [1, 2] },
      { title: "Õiguslik alus", text: "Teatis ei ole luba.", citations: [4] },
    ],
  });

  assert.equal(presentation.format, "procedure");
  const [steps, context] = presentation.blocks;
  assert.equal(steps.kind, "steps");
  assert.equal(context.part.title, "Õiguslik alus");
  assert.deepEqual(steps.parts.map(({ step, citations }) => ({ step, citations })), [
    { step: 1, citations: [1, 2] },
    { step: 2, citations: [3] },
  ]);
});

test("distinct source claims stay in separate answer sections", () => {
  const presentation = answerPartsPresentation({
    format: "general",
    parts: [
      { title: "Õiguslik määratlus", text: "Seadus määratleb metsa nii.", citations: [1, 2] },
      { title: "Statistiline määratlus", text: "Statistika kasutab teist mõõdikut.", citations: [3] },
    ],
  });

  assert.deepEqual(presentation.blocks.map(({ part: { title, citations } }) => ({ title, citations })), [
    { title: "Õiguslik määratlus", citations: [1, 2] },
    { title: "Statistiline määratlus", citations: [3] },
  ]);
  assert.ok(presentation.blocks.every((block) => block.kind === "section"));
});

test("a compound answer preserves the position of its cited procedure in either question order", () => {
  const definition = { title: "Lageraie", text: "Lageraie selgitus.", citations: [2] };
  const filing = [
    { role: "step", step: 1, text: "Ava metsaregister.", citations: [1] },
    { role: "step", step: 2, text: "Vali kinnistu.", citations: [1] },
  ];
  for (const [parts, order] of [
    [[definition, ...filing], ["section", "steps"]],
    [[...filing, definition], ["steps", "section"]],
  ]) {
    const result = answerPartsPresentation({ format: "compound", parts });
    assert.equal(result.format, "compound");
    assert.deepEqual(result.blocks.map((block) => block.kind), order);
    assert.deepEqual(result.blocks.find((block) => block.kind === "steps").parts, filing);
    assert.deepEqual(result.blocks.find((block) => block.kind === "section").part, definition);
  }
});
