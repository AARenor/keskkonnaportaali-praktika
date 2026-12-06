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

// Estonian compounds fuse words: "kuuse-kooreüraski" carries the pest root
// urask inside its last part, with no word boundary. An answer naming that
// compound states the pest and the stand, so it must not be rejected for
// missing "urask" or "mets".
test("a fused compound names the pest root inside it", () => {
  const query = "Kuidas ennetada kuuse-kooreüraski kahjustusi kuusikus?";
  const intro = "Kuuse-kooreüraski kahjustusi saab vähendada püünispuude kasutamise ja õigeaegse väljaveoga.";
  const sources = [{
    citation: 1,
    url: "https://keskkonnaportaal.ee/et/kuuse-kooreurask-juhis",
    title: "Kuuse-kooreürask",
    organization: "Kliimaministeerium",
    content: intro,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
  }];
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, pack);
  assert.equal(verdict.answer?.intro, intro, verdict.rejectionDetail);
  assert.deepEqual(verdict.answer?.introCitations, [1]);
});
