import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";

// The filing procedure is the contiguous reviewed Keskkonnaameti extract in
// forestry-public.mjs. The separate map sentence exercises same-source leakage.
const intro = "Metsateatis esitatakse kavandatavate raiete kohta.";
const steps = [
  "Ava metsaregister.",
  "Logi sisse ID-kaardi, Mobiil-ID või Smart-IDga.",
  "Vali oma kinnistu.",
  "Täida metsateatise vorm ja esita see.",
];
const query = "Kuidas metsateatis esitada?";
const source = {
  id: "procedure-source-order",
  citation: 1,
  title: "Metsateatis ja metsaregister",
  url: "https://www.keskkonnaamet.ee/elusloodus-looduskaitse/metsandus/metsateatis-ja-metsaregister",
  content: `Metsateatis esitatakse kavandatavate raiete kohta, välja arvatud valgustusraie, ning metsaregistrisse kandmata oluliste metsakahjustuste kohta. Esitamise sammud Metsaregistris: (1) ${steps[0]} (2) ${steps[1]} (3) ${steps[2]} (4) ${steps[3]} Vali kaardil metsateatise kihi värv.`,
  evidencePolicy: "claim-specific",
  _answerEvidenceEligible: true,
};

function validate(parts) {
  const draft = { answer: { title: query, intro, introCitations: [1], parts: [] }, sources: [source] };
  return validateGroundedAnswer({
    intro,
    intro_citations: [1],
    parts: parts.map((text) => ({ text, citations: [1] })),
  }, draft, query, buildEvidencePack({ sources: [source], query }));
}

test("same subject in an unrelated instruction does not make it a filing step", () => {
  const result = validate([...steps, "Vali kaardil metsateatise kihi värv."]);
  assert.deepEqual(result.answer?.parts.map((part) => part.text), steps, result.rejectionDetail);
});

test("a map task mentioning metsateatis does not become a filing procedure", () => {
  const otherSource = {
    ...source,
    content: `${intro} Metsaportaali kaardi kasutamise sammud: (1) Vali kaardil metsateatise kihi värv. (2) Salvesta kiht.`,
  };
  const draft = { answer: { title: query, intro, introCitations: [1], parts: [] }, sources: [otherSource] };
  const result = validateGroundedAnswer({
    intro,
    intro_citations: [1],
    parts: [{ text: "Vali kaardil metsateatise kihi värv.", citations: [1] }],
  }, draft, query, buildEvidencePack({ sources: [otherSource], query }));
  assert.deepEqual(result.answer?.parts, [], result.rejectionDetail);
});

test("filing steps follow source order even when the proposal reverses them", () => {
  const result = validate([...steps].reverse());
  assert.deepEqual(result.answer?.parts.map((part) => [part.step, part.text]), steps.map((text, index) => [index + 1, text]), result.rejectionDetail);
});

test("terse source supported filing steps need not repeat the subject", () => {
  const proposed = [steps[0], "Logi sisse.", "Vali kinnistu.", steps[3]];
  const result = validate(proposed);
  assert.deepEqual(result.answer?.parts.map((part) => part.text), [steps[0], steps[1], "Vali kinnistu.", steps[3]], result.rejectionDetail);
});

test("terse login retains the source authentication methods", () => {
  const result = validate([steps[0], "Logi sisse.", steps[2], steps[3]]);
  assert.equal(result.answer?.parts[1]?.text, "Logi sisse ID-kaardi, Mobiil-ID või Smart-IDga.", result.rejectionDetail);
  assert.deepEqual(result.answer?.parts[1]?.citations, [1]);
});

test("a grounded answer on another topic remains available", () => {
  const otherQuery = "Mis on metsaandmed?";
  const otherIntro = "Metsaandmed koondavad eri viisidel kogutud metsa kohta käiva teabe.";
  const otherDetail = "Metsaandmed sisaldavad kinnistu metsainventeerimise andmeid.";
  const otherSource = {
    ...source,
    id: "forest-data",
    title: "Metsaandmed",
    content: `${otherIntro} ${otherDetail}`,
  };
  const draft = { answer: { title: otherQuery, intro: otherIntro, introCitations: [1], parts: [] }, sources: [otherSource] };
  const result = validateGroundedAnswer({ intro: otherIntro, intro_citations: [1], parts: [{ text: otherDetail, citations: [1] }] }, draft, otherQuery, buildEvidencePack({ sources: [otherSource], query: otherQuery }));
  assert.equal(result.answer?.intro, otherIntro, result.rejectionDetail);
  assert.deepEqual(result.answer?.parts.map((part) => part.text), [otherDetail], result.rejectionDetail);
});
