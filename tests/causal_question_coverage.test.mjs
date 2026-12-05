import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";
import { relationshipClaimHasPassageWitness } from "../server/proposition-grounding.mjs";
import { claimHasVisibleWitness } from "../server/search_answer_evidence.mjs";
import { assertClaimGrounding, groundingValidationContext } from "../server/llm_claim_grounding.mjs";

// Synthetic text and an explicitly observed, current permission decision.
// This does not claim that the example text was fetched from the publisher.
function syntheticSource(content, citation = 1) {
  const url = `https://keskkonnaamet.ee/naidis-metsakaitse/${citation}`;
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 2_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    html: '<meta name="robots" content="all">',
    headerInstances: [],
  });
  return {
    id: `synthetic-question-coverage-${citation}`, citation, url, title: "Metsakaitse näidis", summary: "", content,
    organization: "Keskkonnaamet", type: "Sisuleht", sourceTier: "official",
    retrieval: "approved-page-hydration", evidencePolicy: "versioned", _answerEvidenceEligible: true,
    _evidenceVersion: hash, _evidenceStatusAt: observedAt, _contentHash: hash,
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy), freshness: { maxAgeMs: 60_000 },
  };
}

function finalize(query, intro, sourceText = intro) {
  const source = syntheticSource(sourceText);
  const sources = [source];
  const draft = { answer: { title: query, intro, introCitations: [1], parts: [] }, sources };
  const evidencePack = buildEvidencePack({ sources, query });
  const entry = evidencePack.entries.find((candidate) => candidate.citation === 1);
  assert.ok(entry && sourceText.split(/(?<=\.)\s+/u).every((sentence) => entry.content.includes(sentence)),
    "the allowed synthetic passages must be visible to the validator");
  assert.equal(entry.url, source.url);
  return validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, evidencePack);
}

const beetle = "Tormimurrus võib kooreürask sigida ja levida lähedal kasvavatele kuuskedele.";

test("a cited causal risk answers why to monitor without echoing the action verb", () => {
  const result = finalize("Miks jälgida kooreüraskit tormimurrus?", beetle);
  assert.equal(result.answer?.intro, beetle, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.acceptedClaims.length, 1);
});

test("a causal risk also answers the alternative wording of the question", () => {
  const result = finalize("Miks tasub tormimurrus kooreüraskit jälgida?", beetle);
  assert.equal(result.answer?.intro, beetle, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("a causal mechanism answers a personal observation question", () => {
  const text = "Tormimurrus soodustab värske puit kooreüraski paljunemist.";
  const result = finalize("Miks peaksin jälgima kooreüraskit tormimurrus?", text);
  assert.equal(result.answer?.intro, text, result.rejectionDetail);
});

test("a directly linked consequence in the same cited sentence answers why", () => {
  const text = "Tormimurrus võib kooreürask sigida, mistõttu ta levib lähedal kasvavatele kuuskedele.";
  const result = finalize("Miks jälgida kooreüraskit tormimurrus?", text);
  assert.equal(result.answer?.intro, text, result.rejectionDetail);
});

test("a named process can be answered by its verb while the time stays explicit", () => {
  const text = "Pärast tormi võib kooreürask sigida ja levida lähedal kasvavatele kuuskedele.";
  const result = finalize("Miks pärast tormi jälgida kooreüraski levikut?", text);
  assert.equal(result.answer?.intro, text, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("the after relation may be reworded only for the same event", () => {
  const query = "Miks tasub tormi järel jälgida kooreüraski levikut?";
  const correct = "Pärast tormi võib kooreürask sigida ja levida lähedal kasvavatele kuuskedele.";
  const wrong = "Pärast põuda võib tormimurrus kooreürask sigida ja levida lähedal kasvavatele kuuskedele.";
  const accepted = finalize(query, correct);
  assert.equal(accepted.answer?.intro, correct, accepted.rejectionDetail);
  assert.equal(finalize(query, wrong).answer, null);
});

test("a different subject and observation action accept their cited causal risk", () => {
  const text = "Männikus võib juurepess põhjustada noorte puude kuivamist.";
  const result = finalize("Miks uurida juurepessu männikus?", text);
  assert.equal(result.answer?.intro, text, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("topic mentions or an unrelated causal sentence do not answer why", () => {
  const query = "Miks jälgida kooreüraskit tormimurrus?";
  for (const text of [
    "Tormimurrus on kooreüraskile pühendatud õppepäev.",
    "Tormimurrus on kooreüraskile pühendatud õppepäev. Põud võib põhjustada noorte puude kuivamist.",
    "Kooreüraskit tuleb tormimurrus jälgida. Põud põhjustab noorte kuuskede kuivamist.",
    "Tormimurrus käsitleb juhend kooreüraskit, põud põhjustab noorte kuuskede kuivamist.",
    "Juhend tutvustab kooreüraskit tormimurrus ja põud kahjustab kuuski.",
  ]) {
    const result = finalize(query, text);
    assert.equal(result.answer, null, text);
  }
});

test("the causal shortcut cannot answer a different action, subject, condition, comparison or year", () => {
  for (const query of [
    "Kuidas jälgida kooreüraskit tormimurrus?",
    "Miks mürgitada kooreüraskit tormimurrus?",
    "Miks jälgida ja mürgitada kooreüraskit tormimurrus?",
    "Miks jälgida männikärsakat tormimurrus?",
    "Miks jälgida kooreüraskit pärast tormi?",
    "Miks jälgida kooreüraskit põuas?",
    "Miks jälgida kooreüraskit tormimurrus ja põuas?",
    "Miks jälgida kooreüraskit kaitsealal tormimurrus?",
    "Miks võrrelda kooreüraskit ja männikärsakat tormimurrus?",
    "Miks jälgida kooreüraskit tormimurrus 2024. aastal?",
  ]) {
    const result = finalize(query, beetle);
    assert.equal(result.answer, null, query);
  }
});

test("a causal answer cannot add an unsupported factual claim", () => {
  const unsupported = "Tormimurrus võib kooreürask sigida ja levida lähedal kasvavatele mändidele.";
  const result = finalize("Miks jälgida kooreüraskit tormimurrus?", unsupported, beetle);
  assert.equal(result.answer, null);
});

test("two sources cannot be spliced into a causal relationship either one lacks", () => {
  const query = "Miks lageraie mõjutab elurikkust ja mulda?";
  const habitat = "Lageraie mõjutab elurikkust, sest muudab metsaelupaiku.";
  const soil = "Lageraie mõjutab mulda, sest rasked masinad tihendavad mullapinda.";
  const sources = [syntheticSource(habitat, 1), syntheticSource(soil, 2)];
  const draft = {
    answer: { title: query, intro: habitat, introCitations: [1], parts: [] },
    sources,
    evidence: { answerIntent: "multi-source-synthesis" },
  };
  const evidencePack = buildEvidencePack({ sources, query });
  assert.deepEqual(evidencePack.entries.map(({ url }) => url), sources.map(({ url }) => url));
  const separate = validateGroundedAnswer({
    intro: habitat, intro_citations: [1], parts: [{ text: soil, citations: [2] }],
  }, draft, query, evidencePack);
  assert.equal(separate.answer?.intro, habitat, separate.rejectionDetail);
  assert.equal(separate.answer?.parts[0]?.text, soil, separate.rejectionDetail);
  assert.deepEqual(separate.answer.parts[0].citations, [2]);
  const merged = "Lageraie mõjutab elurikkust, sest rasked masinad tihendavad mullapinda.";
  const result = validateGroundedAnswer({ intro: merged, intro_citations: [1, 2], parts: [] }, draft, query, evidencePack);
  assert.equal(result.answer, null, "neither cited passage links soil compaction to biodiversity");
});

test("the observation reason cannot be assembled from separately cited subjects", () => {
  const query = "Miks jälgida kooreüraskit tormimurrus?";
  const breeding = "Tormimurrus võib kooreürask sigida.";
  const spreading = "Põua korral võivad kuusekahjurid levida lähedal kasvavatele kuuskedele.";
  const sources = [syntheticSource(breeding, 1), syntheticSource(spreading, 2)];
  const draft = { answer: { title: query, intro: breeding, introCitations: [1], parts: [] }, sources };
  const evidencePack = buildEvidencePack({ sources, query });
  assert.deepEqual(evidencePack.entries.map(({ url }) => url), sources.map(({ url }) => url));
  const result = validateGroundedAnswer({ intro: beetle, intro_citations: [1, 2], parts: [] }, draft, query, evidencePack);
  assert.equal(result.answer, null, "neither source states that storm breeding spreads to spruce");
});

test("a cited recommendation licenses the same action, not an invented factual outcome", () => {
  const context = "Seiretulemuse tõlgendamisel tuleb arvestada mõõtekohta ja ajavahemikku.";
  const directive = "Võrdle hetkenäitu pikema perioodi andmetega.";
  const claim = "Seiretulemuse tõlgendamisel tuleb arvestada mõõtekohta ja ajavahemikku: hetkenäit ei pruugi näidata pikema perioodi olukorda, mistõttu on mõistlik võrrelda hetkenäitu pikema perioodi andmetega.";
  assert.notEqual(relationshipClaimHasPassageWitness(claim, [context, directive]), false);
  for (const [proposal, evidence] of [
    [claim, [directive]],
    [claim.replace("ei pruugi näidata", "näitab"), [context, directive]],
    [claim.replace("pikema perioodi andmetega.", "eelmise kuu andmetega."), [context, directive]],
    [claim.replace("on mõistlik võrrelda", "langes"), [context, directive]],
    [claim.replace("hetkenäit ei", "seirejaam ei"), [context, directive]],
  ]) {
    assert.equal(relationshipClaimHasPassageWitness(proposal, evidence), false, proposal);
  }
});

test("comparison advice needs an affirmative interpretation premise in the cited body", () => {
  const query = "Seiretulemus";
  const directive = "Võrdle hetkenäitu pikema perioodi andmetega.";
  const claim = "Seiretulemuse tõlgendamisel tuleb arvestada mõõtekohta ja ajavahemikku: hetkenäit ei pruugi näidata pikema perioodi olukorda, mistõttu on mõistlik võrrelda hetkenäitu pikema perioodi andmetega.";
  for (const [admitted, premise, result] of [
    [true, "Seiretulemuse tõlgendamisel tuleb arvestada mõõtekohta ja ajavahemikku."],
    [true, "Seiretulemust mõjutavad mõõtekoht ja ajavahemik."],
    [true, "Ajavahemik ja mõõtekoht mõjutavad seiretulemust."],
    [true, "Õhukvaliteeti hinnatakse saasteainete kaupa ning seiretulemust mõjutavad mõõtekoht ja ajavahemik."],
    [false, "Seiretulemus, mõõtekoht ja ajavahemik on kolm eraldi mõistet."],
    [false, "Seiretulemuse tõlgendamisel ei tule arvestada mõõtekohta ja ajavahemikku."],
    [false, "Seiretulemus mõjutab mõõtekohta ja ajavahemikku."],
    [false, "Seiretulemus ja mõõtekoht mõjutavad ajavahemikku."],
    [false, "Seiretulemust ei mõjuta mõõtekoht ega ajavahemik."],
    [false, "Väide, et seiretulemust mõjutavad mõõtekoht ja ajavahemik, ei ole kinnitatud."],
    [false, "Mõõtekoht mõjutab seiretulemust. Ajavahemik on eraldi mõiste."],
    [false, "Õhukvaliteeti hinnatakse saasteainete kaupa ning seiretulemust ei mõjuta mõõtekoht ega ajavahemik."],
    [false, "Õhukvaliteeti hinnatakse saasteainete kaupa ning seiretulemust mõjutavad ajavahemik ja ajavahemik."],
    [false, "Seiretulemust mõjutavad mõõtekohustus ja ajavahemik."],
    [false, "Seiretulemuse tõlgendamisel tuleb arvestada mõõtekohustust ja ajavahemikku."],
    [true, "Mõõtmistesti tõlgendamisel tuleb arvestada mõõtekohta ja ajavahemikku.", "Mõõtmistesti"],
    [false, "Mõõtmistest mõjutab mõõtekohta ja ajavahemikku.", "Mõõtmistesti"],
  ]) {
    const body = `${premise} ${directive}`;
    const proposed = result ? claim.replace("Seiretulemuse", result) : claim;
    const sources = [syntheticSource(body)];
    const pack = buildEvidencePack({ sources, query });
    const witness = pack.entries[0]?.content;
    assert.ok(witness?.includes(directive), "the recommendation must actually reach the validator");
    for (const sentence of premise.split(/(?<=\.)\s/u)) assert.ok(witness.includes(sentence), sentence);
    let modelAccepted = true;
    try {
      assertClaimGrounding(proposed, [1], { sources, evidence: { kind: "reviewed-official-source" } },
        "comparison advice", query, groundingValidationContext(pack));
    } catch (error) {
      modelAccepted = false;
      assert.match(error.message, /changes an entity relationship|unbound factual negation|reverses the polarity/u);
    }
    assert.deepEqual([modelAccepted, claimHasVisibleWitness(proposed, witness, proposed, query)], [admitted, admitted], premise);
  }
});

test("a permission paraphrase keeps the reason for the same action", () => {
  const walking = "Visitors are allowed to walk on marked trails because the route is open.";
  const camping = "Visitors are allowed to camp near the route because the ground drains quickly.";
  const supported = "Visitors are authorized to walk on marked trails because the route is open.";
  const stitched = "Visitors are authorized to walk on marked trails because the ground drains quickly.";
  const evidence = `${walking} ${camping}`;
  assert.equal(claimHasVisibleWitness(supported, evidence), true);
  assert.equal(claimHasVisibleWitness(stitched, evidence), false);
});
