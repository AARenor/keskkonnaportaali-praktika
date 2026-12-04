import assert from "node:assert/strict";
import test from "node:test";

import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { evidenceDocumentsFromListing, publicSearchListing } from "../server/retrieval_listing.mjs";
import { finalizeVisibleAnswerWitnesses } from "../server/search_answer_evidence.mjs";
import { composeSearchResponse, NO_ANSWER_EYEBROW } from "../server/search_response.mjs";

const education = "Mul on mets. Kuidas mõjutab looduslik uuendus metsa geneetilist mitmekesisust?";
const recommendation = "Miks soovitatakse metsade uuendamisel looduslikku uuendust?";
const legal = "Millistel tingimustel on lageraie lubatud?";
const lawText = "Lageraie on lubatud puistus, mis vastab vähemalt ühele järgmistest tingimustest: 1) puistu koosseisu põhjal kaalutud esimese rinde keskmine vanus on võrdne puistu koosseisu põhjal kaalutud esimese rinde raievanusega või sellest suurem; 2) puistu on saavutanud käesoleva paragrahvi lõike 6 punkti 1 alusel kehtestatud keskmise rinnasdiameetri; 3) puistu rinnaspindala või täius on väiksem käesoleva paragrahvi lõike 6 punkti 2 alusel kehtestatust.";
const law = {
  id: "law-section-witness",
  title: "Metsaseadus § 29",
  organization: "Riigi Teataja",
  sourceTier: "official",
  url: "https://www.riigiteataja.ee/akt/MS#para29",
  evidencePolicy: "claim-specific",
  _answerEvidenceEligible: true,
  content: lawText,
};

function guidePassage() {
  return reviewedEuForestGuideDocuments().find(({ content }) => content.includes("geneetilist mitmekesisust"));
}

function answerStages(query, documents, intro, citations) {
  const draft = composeSearchResponse(query, documents);
  const pack = buildEvidencePack({ sources: draft.sources, query });
  const proposed = { ...draft, answer: { ...draft.answer, intro, introCitations: citations } };
  return {
    pack,
    fallback: finalizeVisibleAnswerWitnesses(proposed, query, pack),
    model: validateGroundedAnswer({ intro, intro_citations: citations, parts: [] }, draft, query, pack),
  };
}

test("reviewed voluntary guidance grounds ecological explanations despite ownership context", () => {
  const guide = guidePassage();
  for (const intro of [
    "Looduslik uuendus soodustab metsa geneetilist mitmekesisust.",
    "Metsa geneetilist mitmekesisust soodustab looduslik uuendus.",
  ]) {
    const { pack, fallback, model } = answerStages(education, [guide], intro, [1]);
    assert.equal(pack.complete, true);
    assert.deepEqual(fallback.answer.introCitations, [1]);
    assert.equal(model.answer?.intro, intro, model.rejectionDetail);
    assert.deepEqual(model.answer?.introCitations, [1]);
  }
});

test("reviewed voluntary guidance cannot be promoted into a binding requirement", () => {
  const guide = guidePassage();
  const allowed = "Metsade uuendamisel peaks looduslik uuendus olema valdav lähenemisviis.";
  assert.equal(answerStages(recommendation, [guide], allowed, [1]).model.answer?.intro, allowed);
  for (const overclaim of [
    "Juhis nõuab, et looduslik uuendus oleks metsade uuendamisel valdav lähenemisviis.",
    "Metsade uuendamisel peab looduslik uuendus olema valdav lähenemisviis.",
  ]) {
    const rejected = answerStages(recommendation, [guide], overclaim, [1]);
    assert.equal(rejected.pack.complete, true);
    assert.equal(rejected.fallback.answer.eyebrow, NO_ANSWER_EYEBROW);
    assert.equal(rejected.model.answer, null);
  }
});

test("law can answer a legal question in a mixed listing without making the guide legal evidence", () => {
  const guide = reviewedEuForestGuideDocuments().find(({ content }) => content.includes("Ülestöötamistoimingute"));
  const listing = { total: 2, items: [guide, law] };
  assert.ok(publicSearchListing(listing).items.some((item) => item.url === guide.url));
  assert.deepEqual(evidenceDocumentsFromListing(listing, { query: legal }).map(({ id }) => id), [law.id]);
  const { pack, fallback } = answerStages(legal, listing.items, lawText, [1, 2]);
  assert.deepEqual(pack.entries.map(({ citation }) => citation), [2]);
  assert.deepEqual(fallback.answer.introCitations, [2]);
});

test("guidance is not evidence for site permission or an Estonian measurement", () => {
  const guide = guidePassage();
  for (const query of [
    "Kas minu kinnistul on looduslik uuendus lubatud?",
    "Kas minu kinnistul võib looduslikku uuendust eelistada, et geneetilist mitmekesisust soodustada?",
    "Mitu hektarit metsa uueneb Eestis looduslikult?",
  ]) {
    const draft = composeSearchResponse(query, [guide]);
    const pack = buildEvidencePack({ sources: draft.sources, query });
    assert.deepEqual(pack.entries, [], query);
    assert.equal(draft.sources[0].url, guide.url);
  }
});

test("a reviewed guide link cannot admit altered evidence or lose its scope", () => {
  const guide = guidePassage();
  for (const source of [
    { ...guide, content: "Looduslik uuendus on Eestis kohustuslik." },
    { ...guide, evidenceScope: undefined },
  ]) {
    const draft = composeSearchResponse(education, [source]);
    assert.deepEqual(buildEvidencePack({ sources: draft.sources, query: education }).entries, []);
  }
});

test("a general ecological quantity cannot become a measurement for Estonia or a specific site", () => {
  const guide = reviewedEuForestGuideDocuments().find(({ content }) => content.includes("mitme tuhande liigi"));
  const query = "Mis roll on lagupuidul metsaökosüsteemis?";
  const statement = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";
  const ordinary = answerStages(query, [guide], statement, [1]);
  assert.deepEqual(ordinary.fallback.answer.introCitations, [1]);
  assert.equal(ordinary.model.answer?.intro, statement, ordinary.model.rejectionDetail);
  for (const scope of ["Eesti metsaökosüsteemis", "sinu kinnistul"]) {
    const overclaim = answerStages(query, [guide], statement.replace("metsaökosüsteemis", scope), [1]);
    assert.equal(overclaim.pack.complete, true);
    assert.equal(overclaim.fallback.answer.eyebrow, NO_ANSWER_EYEBROW);
    assert.equal(overclaim.model.answer, null);
  }
});
