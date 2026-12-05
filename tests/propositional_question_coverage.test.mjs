import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { buildEvidencePack, externalModelEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { citedPropositionCoverage } from "../server/open_question_alignment.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { splitTextPassages } from "../server/search_evidence.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const filters = { source: "all", category: "", year: null, sort: "relevance" };
const soilQuestion = "Metsamullas on seened. Kas seened võivad mõjutada metsamulla seisundit ja mis ülesandeid nad täidavad?";
const influence = "Üks metsamulla seisundi oluline mõjur on seened.";
const roles = "Seened toimivad sümbiontide, lagundajate ja patogeenidena, täites metsaökosüsteemides olulisi funktsioone.";
const deadwood = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";

async function runReader(query, page, requestedPassages) {
  const guide = reviewedEuForestGuideDocuments().find(({ id }) => id === `eu-forest-guide-page-${page}`);
  const items = rankPublicSearchCandidates(query, [guide], { filters });
  assert.equal(items[0]?.url, guide.url);
  const attempts = [];
  const result = await searchEnvironmentLive(query, {
    filters, deadlineAt: Date.now() + 8_000, useCache: false, retainRequest: false,
    persistSearch: async () => ({ status: "disabled" }),
    searchResults: {
      status: "ready", total: items.length, totalRelation: "eq", truncated: false, hasMore: false,
      page: 1, pageSize: 12, pageCount: 1, items, evidenceCandidates: items, appliedFilters: filters,
    },
    generateAnswer: async (modelQuery, draft, { evidencePack }) => {
      const pack = externalModelEvidencePack(evidencePack, draft.sources);
      assert.ok(pack?.complete);
      const entry = pack.entries.find(({ url }) => url === guide.url);
      assert.ok(entry?.content, "the publisher-approved window reaches the reader");
      const passages = splitTextPassages(entry.content);
      const intro = requestedPassages.map((sentence) => {
        const exact = passages.find((passage) => passage === sentence);
        assert.ok(exact, `the complete sentence must be in the allowed window: ${sentence}`);
        return exact;
      }).join(" ");
      const proposal = { intro, intro_citations: [entry.citation], parts: [] };
      const validation = validateGroundedAnswer(proposal, draft, modelQuery, pack);
      attempts.push({ validation, proposal, draft, pack });
      return { ...validation, attempt: {
        provider: "offline-fixture", status: validation.answer ? "ready" : "degraded",
        reason: validation.rejectionReason || "none",
      } };
    },
  });
  return { result, attempts, guide };
}

function assertPublished({ result, attempts, guide }, expected) {
  assert.equal(attempts.length, 1);
  const [{ validation }] = attempts;
  assert.equal(validation.answer?.intro, expected, validation.rejectionDetail);
  assert.equal(result.answer.eyebrow, "AI koondvastus");
  assert.equal(result.answer.intro, expected);
  assert.equal(result.answer.note || "", "");
  assert.equal(result.answer.introCitations.length, 1);
  const source = result.sources.find(({ citation }) => citation === result.answer.introCitations[0]);
  assert.equal(source?.url, guide.url);
  assert.equal(source?.locator, guide.locator);
}

function assertWithheld({ result, attempts }) {
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].validation.answer, null);
  assert.deepEqual(attempts[0].validation.acceptedClaims, []);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
}

test("exact effect and role statements answer a compound capability question", async () => {
  const found = await runReader(soilQuestion, 24, [influence, roles]);
  assertPublished(found, `${influence} ${roles}`);
  const [{ proposal, draft, pack }] = found.attempts;
  const capability = validateGroundedAnswer({ ...proposal, intro: influence }, draft,
    "Kas seened võivad metsamulla seisundit mõjutada?", pack);
  assert.equal(capability.answer?.intro, influence, capability.rejectionDetail);
  const reversed = validateGroundedAnswer({ ...proposal, intro: influence }, draft,
    "Kas metsamulla seisund võib mõjutada seeni?", pack);
  assert.equal(reversed.answer, null);
});

test("a quoted list supplies both kinds of things requested by a shared verb", async () => {
  const question = "Milliseid varusid ja millist elupaika pakub lagupuit metsaökosüsteemis?";
  assertPublished(await runReader(question, 26, [deadwood]), deadwood);
});

test("a class-level role list does not answer what members do in one role", async () => {
  const question = "Mis ülesandeid täidavad patogeenidena toimivad seened metsaökosüsteemides ja kas need mõjutavad metsamulda?";
  assertWithheld(await runReader(question, 24, [influence, roles]));
});

test("a general influence does not establish that its effect has improved", async () => {
  const question = "Metsamullas on seened. Kas seened võivad metsamulla seisundit parandada ja mis ülesandeid nad täidavad?";
  assertWithheld(await runReader(question, 24, [influence, roles]));
});

test("an impact statement alone does not answer the role part", async () => {
  assertWithheld(await runReader(soilQuestion, 24, [influence]));
});

test("a nonbinding explanation is not proof of legal permission for that subject", async () => {
  const legalQuestion = "Kas seadus lubab inimestel mõjutada metsamulla seisundit?";
  const { attempts, result } = await runReader(legalQuestion, 24, []);
  assert.equal(attempts.length, 0, "the public reader cannot use this guide for permission");
  assert.deepEqual(result.answer.introCitations, []);

  const { attempts: [admitted] } = await runReader(soilQuestion, 24, [influence, roles]);
  const validation = validateGroundedAnswer(admitted.proposal, admitted.draft, legalQuestion, admitted.pack);
  assert.equal(validation.answer, null);
  assert.deepEqual(validation.acceptedClaims, []);
});

// Model-free, synthetic prose with its own current copy permission, not a new
// production source or a representation of what the publisher wrote.
function syntheticPassage(query, content) {
  const url = "https://keskkonnaamet.ee/test/propositional-coverage";
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url, finalUrl: url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: '<meta name="robots" content="all">', headerInstances: [],
  });
  const sources = [{
    id: "synthetic-propositional-coverage", citation: 1, url, title: "Metsakaitse näidis", summary: "", content,
    organization: "Keskkonnaamet", type: "Sisuleht", sourceTier: "official",
    retrieval: "approved-page-hydration", evidencePolicy: "versioned", _answerEvidenceEligible: true,
    _evidenceVersion: hash, _evidenceStatusAt: observedAt, _contentHash: hash,
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy), freshness: { maxAgeMs: 60_000 },
  }];
  const draft = { answer: { title: query, intro: "", introCitations: [], parts: [] }, sources };
  const pack = externalModelEvidencePack(buildEvidencePack({ sources, query }), sources);
  assert.ok(pack?.complete);
  assert.deepEqual(splitTextPassages(pack.entries[0].content), splitTextPassages(content));
  return { pack, draft, proposal: { intro: content, intro_citations: [1], parts: [] } };
}

const frontedEffect = "Metsamulla seisundit saavad seened mõjutada.";
const capabilityQuestion = "Kas seened saavad mõjutada metsamulla seisundit?";

test("grounded fronted object keeps its legacy full coverage", () => {
  const { proposal, draft, pack } = syntheticPassage(capabilityQuestion, frontedEffect);
  const checked = validateGroundedAnswer(proposal, draft, capabilityQuestion, pack);
  assert.equal(checked.answer?.intro, frontedEffect, checked.rejectionDetail);
  assert.equal(checked.answer.note, "");
  assert.deepEqual(checked.answer.introCitations, [1]);
});

test("a missed role keeps a supported independent answer explicitly partial", () => {
  const question = `${capabilityQuestion.slice(0, -1)} ja mis ülesandeid seened täidavad?`;
  const { proposal, draft, pack } = syntheticPassage(question, frontedEffect);
  const checked = validateGroundedAnswer(proposal, draft, question, pack);
  assert.equal(checked.answer?.intro, frontedEffect, checked.rejectionDetail);
  assert.equal(checked.answer.note, "Selles vastuses jäi lahtiseks küsimuse osa nr 2.");
  assert.deepEqual(checked.answer.introCitations, [1]);
});

test("an independent clause does not supply the shared verb's second object", () => {
  const question = "Milliseid varusid ja millist elupaika pakub lagupuit metsaökosüsteemis?";
  const text = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, ning mullas leidub põhjaveevarusid.";
  const { pack } = syntheticPassage(question, text);
  assert.notEqual(citedPropositionCoverage(question, [{ text, citations: [1] }], pack), true);
});

test("a role statement cannot borrow its place from the next clause", () => {
  const question = "Kas seened võivad mõjutada metsamulla seisundit ja mis ülesandeid seened metsaökosüsteemides täidavad?";
  const text = "Seened võivad mõjutada metsamulla seisundit ja täidavad ülesandeid sümbiontidena ja lagundajatena, metsaökosüsteemides kasvavad puud.";
  const { pack } = syntheticPassage(question, text);
  assert.notEqual(citedPropositionCoverage(question, [{ text, citations: [1] }], pack), true);
});

test("a bare role echo does not complete an impact and role synthesis", () => {
  const question = "Metsamullas on seened. Kas seened mõjutavad metsamulla seisundit ja mis ülesandeid nad täidavad?";
  const text = "Seened mõjutavad metsamulla seisundit ja täidavad olulisi ülesandeid.";
  const { proposal, draft, pack } = syntheticPassage(question, text);
  draft.evidence = { answerIntent: "multi-source-synthesis" };
  const checked = validateGroundedAnswer(proposal, draft, question, pack);
  assert.ok(!checked.answer || /küsimuse osa nr 2/u.test(checked.answer.note), checked.answer?.intro);
});

test("a coordinated past tense clause does not locate the preceding role", () => {
  const question = "Kas seened võivad mõjutada metsamulla seisundit ja mis ülesandeid seened metsaökosüsteemides täidavad?";
  const text = "Seened võivad mõjutada metsamulla seisundit ja täidavad ülesandeid sümbiontidena ja lagundajatena ning metsaökosüsteemides kasvasid puud.";
  const { pack } = syntheticPassage(question, text);
  assert.equal(citedPropositionCoverage(question, [{ text, citations: [1] }], pack), false);
});

test("an unrelated cited sentence cannot complete a role echo", () => {
  const question = "Metsamullas on seened. Kas seened mõjutavad metsamulla seisundit ja mis ülesandeid nad täidavad?";
  const validate = (detail) => {
    const text = `Seened mõjutavad metsamulla seisundit ja täidavad olulisi ülesandeid. ${detail}`;
    const { proposal, draft, pack } = syntheticPassage(question, text);
    draft.evidence = { answerIntent: "multi-source-synthesis" };
    return validateGroundedAnswer(proposal, draft, question, pack);
  };
  const unrelated = validate("Vesi muudab metsamulla seisundit.");
  assert.ok(!unrelated.answer || /küsimuse osa nr 2/u.test(unrelated.answer.note), unrelated.answer?.intro);
  const supplied = validate("Seened lagundavad metsamulla orgaanilist ainet.");
  assert.match(supplied.answer?.intro || "", /lagundavad metsamulla orgaanilist ainet/u, supplied.rejectionDetail);
});
