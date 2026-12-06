import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

// "talved" is mapped to the root kliima by queryTerms. An answer that names the
// question's own word states the asked subject, so it must not be rejected for
// lacking the normalized topic word.
test("the question's own word satisfies a root added by topic substitution", () => {
  const query = "Kas talved on muutunud sajusemaks?";
  const intro = "Talved on muutunud sajusemaks.";
  const document = officialServiceCatalogueDocuments().find((item) => item.id === "precipitation-change");
  assert.ok(document);
  const sources = [{ ...document, citation: 1 }];
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, pack);
  assert.equal(verdict.answer?.intro, intro, verdict.rejectionDetail);
  assert.deepEqual(verdict.answer?.introCitations, [1]);
});
