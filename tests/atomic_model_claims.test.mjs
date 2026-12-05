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

const trapQuestion = "Kuidas kuuse-kooreüraskid lõhna peale lõksu jäävad?";
const trapLead = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünises olevasse kogumiskasti.";

function trapClaim(content, intro, parts = []) {
  const sources = [{
    url: "https://keskkonnaamet.ee/grounding-fixture",
    organization: "Keskkonnaamet",
    citation: 1,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
    content,
  }];
  const draft = { query: trapQuestion, sources, answer: { title: trapQuestion, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query: trapQuestion });
  assert.equal(pack.complete, true);
  return validateGroundedAnswer({ intro, intro_citations: [1], parts }, draft, trapQuestion, pack);
}

for (const [label, qualifier] of [
  ["ainult öösel", "ainult öösel"],
  ["alati", "alati"],
  ["a decomposed time restriction", "üksnes öösel".normalize("NFD")],
]) {
  test(`a cited trap explanation cannot invent ${label}`, () => {
    const qualified = trapLead.replace("jäävad lõksu", `jäävad ${qualifier} lõksu`);
    const result = trapClaim(trapLead, qualified);
    assert.equal(result.answer, null);
    assert.deepEqual(result.acceptedClaims, []);
  });
}

test("a restriction on flying is not a restriction on being trapped", () => {
  const source = "Kooreüraskid lendavad ainult öösel ja jäävad lõhna peale lõksu.";
  const moved = "Kooreüraskid lendavad ja jäävad lõhna peale ainult öösel lõksu.";
  assert.equal(trapClaim(source, source).answer?.intro, source);
  assert.equal(trapClaim(source, moved).answer, null);
});

test("a restriction elsewhere in the source does not establish a trap's time or place", () => {
  const restricted = trapLead.replace("jäävad lõksu", "jäävad ainult metsaservas lõksu");
  const otherSpecies = restricted.replace("kooreüraskid", "männikärsakad");
  const wrongPlace = restricted.replace("metsaservas", "metsa sees");
  assert.equal(trapClaim(`${trapLead} ${otherSpecies}`, restricted).answer, null);
  assert.equal(trapClaim(restricted, wrongPlace).answer, null);
});

test("a restriction supported for the same operation can retain ordinary local inflection", () => {
  const source = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünise kogumiskasti üksnes öösel.";
  const qualified = source.replace("kogumiskasti üksnes", "kogumiskastis ainult");
  const result = trapClaim(source, qualified);
  assert.equal(result.answer?.intro, qualified, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("a compact restricted claim can omit neutral attribution but keep the same operation", () => {
  const night = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünise kogumiskasti ainult öösel.";
  const equivalent = night.replace("ainult", "üksnes");
  for (const reported of [`Aruande andmetel: ${equivalent}`, `${equivalent.slice(0, -1)}, aruande andmetel.`]) {
    const result = trapClaim(reported, night);
    assert.equal(result.answer?.intro, night, result.rejectionDetail);
    assert.deepEqual(result.answer.introCitations, [1]);
  }
});

test("a compact restriction cannot omit a condition or claim the converse of mitte ainult", () => {
  const night = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünise kogumiskasti ainult öösel.";
  const conditional = night.replace("öösel.", "öösel, kui püünises on piisavalt lõhnaainet.");
  const additive = night.replace("ainult öösel.", "mitte üksnes öösel, vaid ka päeval.");
  assert.equal(trapClaim(conditional, night).answer, null);
  assert.equal(trapClaim(night.replace("öösel.", "öösel, seirajate esialgsel hinnangul."), night).answer, null);
  assert.equal(trapClaim(additive, additive).answer?.intro, additive);
  assert.equal(trapClaim(additive, night).answer, null);
});

test("omitting neutral attribution cannot change the direction or polarity of a restriction", () => {
  const from = "Lõhna peale metsaservast lennanud kooreüraskid jäävad lõksu püünise kogumiskasti üksnes öösel, aruande andmetel.";
  const to = "Lõhna peale metsaserva lennanud kooreüraskid jäävad lõksu püünise kogumiskasti ainult öösel.";
  const affirmed = "Lõhna peale metsaservast lennanud kooreüraskid jäävad lõksu püünise kogumiskasti ainult öösel.";
  assert.equal(trapClaim(from, to).answer, null);
  assert.equal(trapClaim(from.replace("jäävad lõksu", "ei jää lõksu"), affirmed).answer, null);
});

for (const amount of ["100", "sada", "ükssada"]) {
  test(`a trap explanation needs a cited witness for exactly ${amount} at once`, () => {
    const counted = trapLead.replace("jäävad lõksu", `jäävad täpselt ${amount} korraga lõksu`);
    const result = trapClaim(trapLead, counted);
    assert.equal(result.answer, null);
    assert.deepEqual(result.acceptedClaims, []);
  });
}

test("a source's spelled batch count supports the same count in digits", () => {
  const source = "Lõhna peale kohale lennanud kooreüraskid jäävad lõksu püünise kogumiskasti täpselt sada korraga.";
  const numbered = source.replace("kogumiskasti täpselt sada", "kogumiskastis täpselt 100");
  const result = trapClaim(source, numbered);
  assert.equal(result.answer?.intro, numbered, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("withholding an unsupported qualifier does not remove a separate faithful paraphrase", () => {
  const faithful = "Kooreüraskid lendavad lõhna peale püünisesse ja jäävad kogumiskasti lõksu.";
  const qualified = trapLead.replace("jäävad lõksu", "jäävad ainult öösel lõksu");
  const result = trapClaim(trapLead, faithful, [{ text: qualified, citations: [1] }]);
  assert.equal(result.answer?.intro, faithful, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.deepEqual(result.answer.parts, []);
  assert.equal(result.acceptedClaims.length, 1);
});
