import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { comparisonSubjectCoverage, comparisonSubjects } from "../server/comparison_query.mjs";
import { assertAnswerAddressesQuery, validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { assessEvidence, multiSourceSynthesisDocuments } from "../server/search_evidence.mjs";
import { contextualRetrievalQuery } from "../server/retrieval_context.mjs";
import { rankSearchCandidates } from "../server/retrieval_ranking.mjs";
import { observeSourcePolicy } from "../server/source_policy.mjs";

function approvedSource(id, title, content) {
  const url = `https://keskkonnaamet.ee/metsandus/${id}`;
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  return {
    id,
    title,
    content,
    summary: content,
    url,
    organization: "Keskkonnaamet",
    sourceTier: "official",
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
    _contentHash: hash,
    _sourcePolicy: observeSourcePolicy({
      requestedUrl: url,
      finalUrl: url,
      observedAt,
      contentKind: "fetched-html",
      bodyHash: hash,
      artifactHash: hash,
      robotsObservation: { status: "allowed", origin: new URL(url).origin, checkedAt: observedAt },
      rightsReview: { status: "reviewed", reference: "test fixture permission" },
      html: `<main><p>${content}</p></main>`,
    }),
  };
}

const urban = approvedSource(
  "linna-puude-raie",
  "Raie ja raie vahe linnapargi hooldamisel",
  "Linna pargi puude raie kohta annab juhiseid kohalik omavalitsus. Raie linnas erineb pargipuude hooldamisest.",
);
const clearcut = approvedSource(
  "lageraie-selgitus",
  "Lageraie põhimõtted metsas",
  "Lageraie korral raiutakse raielangil puud üldjuhul ühe raiejärguga. Metsa uuenemine järgneb raietöödele. " +
    "Säilikpuud jäävad kasvama ning langile võivad jääda seemnepuud. Raielangi uuendamisel tuleb arvestada kasvukohta ja seal kasvavaid puuliike.",
);
const shelterwood = approvedSource(
  "turberaie-selgitus",
  "Turberaie põhimõtted metsas",
  "Turberaie korral toimub raie mitme raiejärguga. Metsa uuenemine toimub allesjäävate puude turbe all. " +
    "Puistu hõrendamine võimaldab looduslikul uuendusel tekkida. Hilisemate raiejärkude ajastamisel arvestatakse metsa uuenduse edenemist.",
);

test("comparisons retain both named forestry practices ahead of generic tree felling", () => {
  for (const query of [
    "Mis vahe on lageraiel ja turberaiel?",
    "Mis vahe on turberaiel ja lageraiel?",
  ]) {
    const ranked = rankSearchCandidates(query, [urban, clearcut, shelterwood]);
    assert.deepEqual(new Set(ranked.slice(0, 2).map((source) => source.id)),
      new Set([clearcut.id, shelterwood.id]), query);
  }
});

test("the comparison routing is not tied to one pair of forestry practices", () => {
  const thinning = approvedSource("harvendus", "Harvendusraie põhimõtted", "Harvendusraie kujundab kasvavat puistut.");
  const sanitation = approvedSource("sanitaar", "Sanitaarraie põhimõtted", "Sanitaarraie eemaldab kahjustatud puud.");
  const ranked = rankSearchCandidates("Mis vahe on harvendusraiel ja sanitaarraiel?", [urban, thinning, sanitation]);
  assert.deepEqual(new Set(ranked.slice(0, 2).map((source) => source.id)), new Set([thinning.id, sanitation.id]));
});

test("two approved bodies can jointly support a comparison, but missing or withheld subjects cannot", () => {
  const query = "Mis vahe on lageraiel ja turberaiel?";
  const both = multiSourceSynthesisDocuments(query, [clearcut, shelterwood]);
  assert.deepEqual(new Set(both?.map((source) => source.id)), new Set([clearcut.id, shelterwood.id]));
  assert.equal(assessEvidence(query, [clearcut]).answerable, false);
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, urban]), null);
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, { ...shelterwood, _answerEvidenceEligible: false }]), null);
  const denied = { ...shelterwood, _sourcePolicy: null, retrieval: "approved-page-hydration" };
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, denied]), null);
  const stale = {
    ...shelterwood,
    evidencePolicy: "timestamped",
    _evidenceObservedAt: "2000-01-01T00:00:00.000Z",
    freshness: { maxAgeMs: 24 * 60 * 60 * 1_000 },
  };
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, stale]), null);
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, { ...shelterwood, _lawSection: true }]), null);
  const tagOnly = { ...urban, topics: ["turberaie"], tags: ["turberaie"] };
  assert.equal(multiSourceSynthesisDocuments(query, [clearcut, tagOnly]), null);
});

test("a single approved body may carry both comparison subjects", () => {
  const query = "Mis vahe on lageraiel ja turberaiel?";
  const both = approvedSource("raieviisid", "Uuendusraie viisid", `${clearcut.content} ${shelterwood.content}`);
  assert.deepEqual(multiSourceSynthesisDocuments(query, [both])?.map((source) => source.id), [both.id]);
});

test("the public answer can cite each subject from two separate current sources", async () => {
  const query = "Mis vahe on lageraiel ja turberaiel?";
  const items = [clearcut, shelterwood];
  const startedAt = Date.now();
  let modelCalls = 0;
  let validated;
  const response = await searchEnvironmentLive(query, {
    startedAt,
    // This checks citation delivery, not the separate deadline contract.
    deadlineAt: startedAt + 30_000,
    searchResults: { total: 2, page: 1, pageSize: 12, items, evidenceCandidates: items },
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (actualQuery, draft, { evidencePack }) => {
      modelCalls += 1;
      const clearCitation = draft.sources.find((source) => source.id === clearcut.id)?.citation;
      const shelterCitation = draft.sources.find((source) => source.id === shelterwood.id)?.citation;
      validated = validateGroundedAnswer({
        intro: "Lageraie korral raiutakse raielangil puud üldjuhul ühe raiejärguga.",
        intro_citations: [clearCitation],
        parts: [{
          title: "Turberaie",
          text: "Turberaie korral toimub raie mitme raiejärguga.",
          citations: [shelterCitation],
        }],
      }, draft, actualQuery, evidencePack);
      return {
        answer: validated.answer,
        acceptedClaims: validated.acceptedClaims,
        attempt: { status: validated.answer ? "ready" : "degraded", reason: validated.rejectionReason || "none" },
      };
    },
  });
  assert.equal(modelCalls, 1, "the answer generator must run");
  assert.ok(validated?.answer, validated?.rejectionDetail || validated?.rejectionReason || "answer validation did not complete");
  assert.equal(validated.acceptedClaims.length, 2);
  assert.ok(validated.acceptedClaims.some((claim) => claim.sourceBindings.some((binding) => binding.witnessKey === clearcut.url)));
  assert.ok(validated.acceptedClaims.some((claim) => claim.sourceBindings.some((binding) => binding.witnessKey === shelterwood.url)));
  assert.notEqual(response.answer.eyebrow, "Vastust ei leitud");
  assert.match(response.answer.intro, /Lageraie/u);
  assert.ok(response.answer.parts.some((part) => /Turberaie/u.test(part.text)));
  const used = [...response.answer.introCitations, ...response.answer.parts.flatMap((part) => part.citations)];
  assert.ok(response.sources.some((source) => source.id === clearcut.id && used.includes(source.citation)));
  assert.ok(response.sources.some((source) => source.id === shelterwood.id && used.includes(source.citation)));
});

test("an unscoped one-sided answer does not satisfy a comparison", () => {
  const query = "Mis vahe on lageraiel ja turberaiel?";
  assert.throws(() => assertAnswerAddressesQuery(
    "Lageraie põhiline vahe on selles, et raielangil raiutakse puud üldjuhul ühe raiejärguga.",
    query,
  ));
  assert.throws(() => assertAnswerAddressesQuery(
    "Turberaie: Lageraie põhiline vahe on selles, et raielangil raiutakse puud üldjuhul ühe raiejärguga.",
    query,
  ));
});

test("comparison coverage requires a substantive statement for each named subject", () => {
  const query = "Mis vahe on lageraiel ja turberaiel?";
  const first = "Lageraie põhiline vahe on selles, et raielangil raiutakse puud üldjuhul ühe raiejärguga.";
  for (const second of [
    "Turberaie:",
    "Turberaie kohta leiab lisateavet Keskkonnaameti juhendist.",
    "Turberaie on raieviis.",
    "Turberaie: Lageraie korral raiutakse puud üldjuhul ühe raiejärguga.",
  ]) {
    assert.equal(comparisonSubjectCoverage(query, [first, second]).missing.length, 1, second);
  }
  assert.deepEqual(comparisonSubjectCoverage(query, [
    first,
    "Turberaie korral toimub raie mitme raiejärguga.",
  ]).missing, []);
});

test("comparison subject recovery ignores a topic mentioned after the real operands", () => {
  for (const query of [
    "SMI vs lausmetsakorraldus – tagavara on ülehinnatud.",
    "SMI vs lausmetsakorraldus: metsade tagavara on ülehinnatud.",
    "Võrdle SMI ja lausmetsakorralduse tagavara.",
    "Männikud vs kuusikud",
    "Metsaseadus vs lageraie: turberaie kirjeldus.",
  ]) {
    assert.deepEqual(comparisonSubjects(query), [], query);
  }
  for (const query of [
    "Mis vahe on lageraiel ja turberaiel?",
    "Mis on turberaie ja mille poolest erineb see lageraiest?",
    "Võrdle lageraiet turberaiega.",
  ]) {
    assert.equal(comparisonSubjects(query).length, 2, query);
  }
});

test("a specific follow-up does not inherit the other comparison subject", () => {
  const root = "Mis vahe on lageraiel ja turberaiel?";
  const question = "Ja kuidas mõjutab turberaie metsa uuenemist?";
  assert.equal(contextualRetrievalQuery(root, question), question);
  assert.equal(contextualRetrievalQuery(root, "Ja kus elab Jaan Tamm?"), "");
});

test("a pronoun after an explicit one-practice follow-up keeps that practice only", () => {
  const root = "Mis vahe on lageraiel ja turberaiel?";
  const previous = "Ja kuidas mõjutab turberaie metsa uuenemist?";
  const question = "Mida see tähendab?";
  const query = contextualRetrievalQuery(root, question, [previous]);
  assert.match(query, /turberaie/u);
  assert.doesNotMatch(query, /lageraie/u);
});

test("a bounded follow-up keeps its root comparison when a long previous continuation does not fit", () => {
  const root = "Mis on turberaie ja mille poolest erineb see lageraiest?";
  const previous = "Ja kuidas need raieviisid mõjutavad looduslikku uuenemist, puuliikide mitmekesisust, metsa struktuuri ja taimede kasvutingimusi Eestis?";
  const question = "Ja kuidas see metsa uuenemist mõjutab?";
  const retrievalQuery = contextualRetrievalQuery(root, question, [previous]);
  assert.ok(retrievalQuery.length <= 180);
  assert.ok(retrievalQuery.includes(question));
  assert.ok(retrievalQuery.includes("turberaie"));
  assert.ok(retrievalQuery.includes("lageraiest"));
});
