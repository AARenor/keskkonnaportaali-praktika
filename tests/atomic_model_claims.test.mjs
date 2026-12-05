import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

test("separate supported claims survive rejection without removing a condition from a claim", () => {
  const query = "Milliseid andmeid sisaldab metsaregister?";
  const supported = "Metsaregister sisaldab metsainventeerimise, metsateatiste, metsauuenduse, metsakaitseekspertiiside ja välitööde andmeid.";
  const unsupported = "Metsaregistri andmed aeguvad 2099. aastal.";
  const sources = [{ ...officialServiceCatalogueDocuments().find((item) => item.id === "metsaregister"), citation: 1 }];
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const validate = (text) => validateGroundedAnswer({
    intro: unsupported,
    intro_citations: [1],
    parts: [{ text, citations: [1] }, { text: unsupported, citations: [1] }],
  }, draft, query, pack);

  const independent = validate(supported);
  assert.equal(independent.answer?.intro, supported, independent.rejectionDetail);
  assert.equal(independent.acceptedClaims.length, 1);
  assert.deepEqual(independent.answer.introCitations, [1]);
  assert.doesNotMatch(JSON.stringify(independent.answer), /2099/u);

  const conditioned = validate(`${supported.slice(0, -1)} ainult 2099. aastal.`);
  assert.equal(conditioned.answer, null);
  assert.equal(conditioned.rejectionReason, "local-rejected");
  assert.deepEqual(conditioned.acceptedClaims, []);
});
