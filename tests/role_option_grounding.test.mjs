import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { composeSearchResponse } from "../server/search_response.mjs";

function reviewClaim(query, source, intro) {
  const sources = [{ ...source, citation: 1 }];
  const draft = {
    query, sources,
    answer: { title: query, intro: "", introCitations: [], parts: [] },
    evidence: { kind: "broad-grounded-answer", answerable: true },
  };
  const pack = buildEvidencePack({ sources, query });
  assert.equal(pack.complete, true);
  return validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, pack);
}

const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-24");
const fungiRoles = "Seened toimivad sümbiontide, lagundajate ja patogeenidena, täites metsaökosüsteemides olulisi funktsioone.";

test("the listed roles of fungi do not become properties of the pathogenic subgroup", () => {
  const query = "Mis ülesandeid täidavad patogeenidena toimivad seened metsaökosüsteemides?";
  const intro = "Patogeenidena toimivad seened täidavad metsaökosüsteemides ülesandeid sümbiontide ja lagundajatena.";
  const result = reviewClaim(query, guide, intro);
  assert.equal(result.answer, null);
  assert.deepEqual(result.acceptedClaims, []);
});

test("an unrestricted question can still receive the witnessed list of fungi roles", () => {
  const result = reviewClaim("Mis rollides toimivad seened metsaökosüsteemides?", guide, fungiRoles);
  assert.equal(result.answer?.intro, fungiRoles, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

const volunteerQuery = "Mis ülesandeid täidavad koordinaatoritena tegutsevad vabatahtlikud seireprojektis?";
const volunteerRoles = "Vabatahtlikud tegutsevad vaatlejatena, juhendajatena või koordinaatoritena, täites seireprojektis olulisi ülesandeid.";
const narrowed = "Koordinaatoritena tegutsevad vabatahtlikud täidavad seireprojektis ülesandeid vaatlejate ja juhendajatena.";
const relative = "Vabatahtlikud, kes tegutsevad koordinaatoritena, täidavad seireprojektis ülesandeid vaatlejate ja juhendajatena.";

function volunteerSource(content) {
  return {
    url: "https://keskkonnaamet.ee/grounding-fixture", organization: "Keskkonnaamet",
    evidencePolicy: "claim-specific", _answerEvidenceEligible: true, content,
  };
}

test("an option list does not assign the other roles to volunteers who coordinate", () => {
  const result = reviewClaim(volunteerQuery, volunteerSource(volunteerRoles), relative);
  assert.equal(result.answer, null);
  assert.deepEqual(result.acceptedClaims, []);
});

test("a source that actually links the same narrowed subject to both roles supports the claim", () => {
  const result = reviewClaim(volunteerQuery, volunteerSource(`${volunteerRoles} ${relative}`), narrowed);
  assert.equal(result.answer?.intro, narrowed, result.rejectionDetail);
  assert.deepEqual(result.answer.introCitations, [1]);
});

test("a witnessed subgroup role does not acquire a second role or lose its condition", () => {
  const guideOnly = relative.replace("vaatlejate ja juhendajatena", "juhendajatena");
  const conditional = relative.replace("juhendajatena.", "juhendajatena juhul, kui seirejuht annab loa.");
  for (const local of [guideOnly, conditional]) {
    const result = reviewClaim(volunteerQuery, volunteerSource(`${volunteerRoles} ${local}`), narrowed);
    assert.equal(result.answer, null);
    assert.deepEqual(result.acceptedClaims, []);
  }
});

test("a general two-sentence evidence pack does not give a pathogenic subgroup every fungal role", () => {
  const query = "Metsamullas on seened. Kas seened võivad mõjutada metsamulla seisundit ja mis ülesandeid nad täidavad?";
  const draft = composeSearchResponse(query, [guide], { answerable: true, evidenceKind: "broad-grounded-answer" });
  const pack = buildEvidencePack({ query, sources: draft.sources, plan: { kind: "general-passage-reading" } });
  assert.equal(pack.complete, true);
  const faithful = "Seened võivad mõjutada metsamulla seisundit ja täidavad metsaökosüsteemides ülesandeid sümbiontide, lagundajate ja patogeenidena.";
  const narrowed = "Patogeensed seened võivad mõjutada metsamulla seisundit ja täidavad metsaökosüsteemides ülesandeid sümbiontide ja lagundajatena.";
  const supported = validateGroundedAnswer({ intro: faithful, intro_citations: [1], parts: [] }, draft, query, pack);
  assert.equal(supported.answer?.intro, faithful, supported.rejectionDetail);
  assert.equal(supported.acceptedClaims.length, 1);
  const unsupported = validateGroundedAnswer({ intro: narrowed, intro_citations: [1], parts: [] }, draft, query, pack);
  assert.equal(unsupported.answer, null);
  assert.deepEqual(unsupported.acceptedClaims, []);
});

test("an adjective-narrowed actor needs its own witnessed roles", () => {
  const query = "Mis ülesandeid täidavad patogeensed seened metsaökosüsteemides?";
  const narrowed = "Patogeensed seened täidavad metsaökosüsteemides ülesandeid sümbiontide ja lagundajatena.";
  const options = "Seened toimivad sümbiontide, lagundajate ja patogeenidena, täites metsaökosüsteemides olulisi ülesandeid.";
  const broad = reviewClaim(query, volunteerSource(options), narrowed);
  assert.equal(broad.answer, null);
  assert.deepEqual(broad.acceptedClaims, []);
  const supported = reviewClaim(query, volunteerSource(`${options} ${narrowed}`), narrowed);
  assert.equal(supported.answer?.intro, narrowed, supported.rejectionDetail);
  assert.deepEqual(supported.answer.introCitations, [1]);
  const oneRole = narrowed.replace("sümbiontide ja lagundajatena", "sümbiontidena");
  assert.equal(reviewClaim(query, volunteerSource(`${options} ${oneRole}`), narrowed).answer, null);
  const conditioned = narrowed.replace("lagundajatena.", "lagundajatena ainult teatud tingimustel.");
  assert.equal(reviewClaim(query, volunteerSource(`${options} ${conditioned}`), narrowed).answer, null);
});

test("the adjective role boundary also applies to a different subject and role list", () => {
  const query = "Mis ülesandeid täidavad professionaalsed õpetajad koolis?";
  const options = "Õpetajad tegutsevad mentorite, juhendajate ja professionaalidena, täites koolis olulisi ülesandeid.";
  const narrowed = "Professionaalsed õpetajad täidavad koolis ülesandeid mentorite ja juhendajatena.";
  assert.equal(reviewClaim(query, volunteerSource(options), narrowed).answer, null);
  const supported = reviewClaim(query, volunteerSource(`${options} ${narrowed}`), narrowed);
  assert.equal(supported.answer?.intro, narrowed, supported.rejectionDetail);
});
