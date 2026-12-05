import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack, evidencePackMatchesSources } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { buildLlmRequest } from "../server/llm_prompt.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { splitTextPassages } from "../server/search_evidence.mjs";
import { sourceCanSupportPublicCitation } from "../server/source-registry.mjs";

test("the model is told to cite the evidence citation value, not its array position", () => {
  const query = "Millised tegurid mõjutavad metsa majandamise majanduslikku elujõulisust?";
  const navigation = officialServiceCatalogueDocuments().find((source) => (
    source.evidencePolicy === "route-only" && !sourceCanSupportPublicCitation(source).eligible
  ));
  const guide = reviewedEuForestGuideDocuments().find((source) => source.id === "eu-forest-guide-page-34");
  assert.ok(navigation);
  assert.ok(guide);
  const sources = [{ ...navigation, citation: 1 }, { ...guide, citation: 2 }];
  const draft = {
    sources,
    answer: { title: query, intro: "", introCitations: [], parts: [], note: "" },
    evidence: { kind: "ranked-search-results", answerable: true },
  };
  const pack = buildEvidencePack({ sources, query });
  assert.equal(pack.complete, true);
  assert.equal(evidencePackMatchesSources(pack, sources), true);
  assert.deepEqual(pack.entries.map((entry) => entry.citation), [2]);

  const request = buildLlmRequest({ selectedModel: "fixture/model", query, evidence: pack.entries });
  const instructions = request.body.input[0].content[0].text;
  const user = JSON.parse(request.body.input[1].content[0].text);
  assert.deepEqual(user.evidence.map((entry) => entry.citation), [2]);
  assert.match(instructions, /citation-välja täisarvu/iu);
  assert.match(instructions, /mitte kirje järjekorranumbrit/iu);
  assert.doesNotMatch(instructions, /allikas 1 on ainult järjestuse esimene kirje/iu);
  assert.match(user.outputContract.citation_rule, /citation-välja/iu);

  const sentence = splitTextPassages(pack.entries[0].content).find((text) => /tegurid/iu.test(text));
  assert.ok(sentence);
  const answer = (citation) => validateGroundedAnswer(
    { intro: sentence, intro_citations: [citation], parts: [] }, draft, query, pack,
  );
  const actualCitation = answer(2);
  assert.ok(actualCitation.answer);
  assert.deepEqual(actualCitation.answer.introCitations, [2]);
  assert.equal(actualCitation.acceptedClaims.length, 1);
  const arrayPosition = answer(1);
  assert.equal(arrayPosition.answer, null);
  assert.deepEqual(arrayPosition.acceptedClaims, []);
});

test("the model is told to keep causal context and source uncertainty together", () => {
  const query = "Miks on metsa juurdekasv viimastel aastatel vähenenud?";
  const official = officialServiceCatalogueDocuments().find((source) => source.id === "forest-condition-review");
  assert.ok(official);
  const sources = [{ ...official, citation: 1 }];
  const draft = {
    sources,
    answer: { title: query, intro: "", introCitations: [], parts: [], note: "" },
    evidence: { kind: "ranked-search-results", answerable: true },
  };
  const pack = buildEvidencePack({ sources, query });
  assert.equal(pack.complete, true);
  assert.equal(evidencePackMatchesSources(pack, sources), true);

  const request = buildLlmRequest({ selectedModel: "fixture/model", query, evidence: pack.entries });
  const instructions = request.body.input[0].content[0].text;
  assert.match(instructions, /nimeta samas lauses nii käsitletav asi/iu);
  assert.match(instructions, /ebakindlust näitavad sõnad alles/iu);
  assert.match(instructions, /oletust ei tohi esitada kindla asjaoluna/iu);

  const answer = (intro) => validateGroundedAnswer(
    { intro, intro_citations: [1], parts: [] }, draft, query, pack,
  );
  const faithful = answer("Metsa juurdekasv on viimastel aastatel vähenenud tõenäoliselt põudadest tingituna.");
  assert.ok(faithful.answer);
  assert.equal(faithful.acceptedClaims.length, 1);
  const reversed = answer("Metsa juurdekasv on viimastel aastatel suurenenud tõenäoliselt põudadest tingituna.");
  assert.equal(reversed.answer, null);
  assert.deepEqual(reversed.acceptedClaims, []);
});
