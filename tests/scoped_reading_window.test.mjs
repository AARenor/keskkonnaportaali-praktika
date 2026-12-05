import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack, selectGeneralReadingSources } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { guidanceEvidenceAppliesToClaim } from "../server/source_applicability.mjs";

const source = (page) => reviewedEuForestGuideDocuments().find(({ id }) => id === `eu-forest-guide-page-${page}`);
const packFor = (query, document) => buildEvidencePack({
  sources: [{ ...document, citation: 1 }], query, plan: { kind: "general-passage-reading" },
});

test("an independent scoped passage survives unrelated binding advice in the same source", () => {
  const query = "Millist rolli täidavad seened metsamullas?";
  const guide = source(24);
  assert.deepEqual(selectGeneralReadingSources(query, [guide]).map(({ id }) => id), [guide.id]);
  const pack = packFor(query, guide);
  assert.equal(pack.complete, true);
  const text = pack.entries[0].content;
  assert.match(text, /Üks metsamulla seisundi oluline mõjur on seened\./u);
  assert.match(text, /Seened toimivad sümbiontide, lagundajate ja patogeenidena/u);
  assert.doesNotMatch(text, /peab kaitsma/u);
  assert.ok(text.length <= 700);
  assert.equal(guidanceEvidenceAppliesToClaim(guide.evidenceScope, text), true);
});

test("the public reader can validate a model claim from the independent scoped passage", async () => {
  const query = "Kuidas seened toimivad metsamullas?";
  const guide = source(24);
  const claim = "Seened toimivad sümbiontide, lagundajate ja patogeenidena, täites metsaökosüsteemides olulisi funktsioone.";
  let calls = 0;
  let validation;
  const result = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 8_000, useCache: false, retainRequest: false,
    searchResults: {
      total: 1, page: 1, pageSize: 12, items: [guide], evidenceCandidates: [guide],
      appliedFilters: { source: "all", category: "", year: null, sort: "relevance" },
    },
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (modelQuery, draft, { evidencePack }) => {
      calls += 1;
      assert.match(evidencePack.entries[0].content, /Üks metsamulla seisundi oluline mõjur on seened/u);
      assert.match(evidencePack.entries[0].content, /Seened toimivad sümbiontide/u);
      validation = validateGroundedAnswer({ intro: claim, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
      return { ...validation, attempt: { provider: "offline-fixture", status: validation.answer ? "ready" : "degraded", reason: validation.rejectionReason || "none" } };
    },
  });
  assert.equal(calls, 1);
  assert.equal(validation.answer?.intro, claim);
  assert.equal(result.answer.intro, claim);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources[0].url, guide.url);
});

test("a scoped passage cannot discard its required preceding directive", () => {
  const query = "Kuidas arvestada metsa funktsioone?";
  const guide = source(22);
  assert.deepEqual(selectGeneralReadingSources(query, [guide]), []);
  const pack = packFor(query, guide);
  assert.equal(pack.complete, false);
  assert.deepEqual(pack.entries, []);
});

test("a permitted antecedent and its dependent sentences stay together", () => {
  const query = "Kuidas aitavad tootmisest kõrvalejäetud alad metsa elurikkust?";
  const guide = source(28);
  assert.deepEqual(selectGeneralReadingSources(query, [guide]).map(({ id }) => id), [guide.id]);
  const pack = packFor(query, guide);
  assert.equal(pack.complete, true);
  assert.match(pack.entries[0].content, /^Vabatahtlikud tootmisest kõrvalejäetud alad/u);
  assert.match(pack.entries[0].content, /Need alad on oluline vahend/u);
  assert.match(pack.entries[0].content, /Need hõlbustavad põhielupaikade/u);
});

test("a causal passage keeps its source qualifier and dependent explanation", () => {
  const query = "Kuidas mõjutab sõraliste toitumine metsa looduslikku uuenemist?";
  const guide = source(30);
  assert.deepEqual(selectGeneralReadingSources(query, [guide]).map(({ id }) => id), [guide.id]);
  const pack = packFor(query, guide);
  assert.equal(pack.complete, true);
  assert.match(pack.entries[0].content, /^Paljudes Euroopa metsades/u);
  assert.match(pack.entries[0].content, /mis takistab looduslikku ja kunstlikku metsauuendust/u);
  assert.match(pack.entries[0].content, /Sellise suure toitumissurve põhjuseks/u);
});

test("scoped passage selection still requires the source's original permission", () => {
  const query = "Millist rolli täidavad seened metsamullas?";
  const guide = source(24);
  const forged = { ...guide, _sourcePolicyBinding: "forged" };
  assert.deepEqual(selectGeneralReadingSources(query, [forged]), []);
  assert.equal(packFor(query, forged).complete, false);
  const expired = Date.now() + 2 * 366 * 24 * 60 * 60 * 1_000;
  assert.deepEqual(selectGeneralReadingSources(query, [guide], { now: expired }), []);
  assert.equal(buildEvidencePack({
    sources: [{ ...guide, citation: 1 }], query, plan: { kind: "general-passage-reading" }, now: expired,
  }).complete, false);
});

test("a dependent subject cannot survive without its unavailable antecedent", () => {
  const query = "Kuidas elupaigapuude omadused muutuvad?";
  const guide = source(23);
  const pack = packFor(query, guide);
  for (const entry of pack.entries) {
    assert.doesNotMatch(entry.content, /Neil puudel|Näiteks on neile omane/u);
  }
});
