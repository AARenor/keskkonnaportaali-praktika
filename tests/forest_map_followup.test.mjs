import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { reviewView } from "../scripts/evaluate_forestry_acceptance.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { isForestMapContinuation } from "../server/forest_map_followup.mjs";
import { blockedFollowUpAssessment, contextualRetrievalQuery, conversationContext } from "../server/retrieval_context.mjs";
import { finalizeFollowUpResult } from "../server/search_followup_result.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates, scoreSearchCandidate } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { composeNoAnswerResponse } from "../server/search_response.mjs";
import { sourceEvidenceEligibility } from "../server/source-registry.mjs";

const ROOT = "Kust vaatan metsaregistri inventeerimisandmeid?";
const QUESTION = "Kas sellel kaardil näeb ka kaitseala piiri või tuleb kasutada mõnda teist kaarti?";
const ROUTE = "official-geoserver";
const LAYER = "report-et-eelise-andmestikud-634bfc";
const BOUNDARY = "eelis-protected-boundary-layers";

test("only permitted protected dataset passages gain map facet relevance", () => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === LAYER);
  assert.ok(source);
  const withheld = { ...source, _answerEvidenceEligible: false };
  const query = contextualRetrievalQuery(ROOT, QUESTION, []);
  const now = Date.now();
  assert.ok(Math.abs(scoreSearchCandidate(query, source, 0, now).score - scoreSearchCandidate(query, withheld, 0, now).score - 60) < 1e-9);
  for (const unrelated of [
    "Kas kaitseala piirangud kehtivad metsaregistris?",
    "Millised kaitseala piirangud on metsaregistri kaardil?",
    "Kas kaardil näeb kaitseala piiri?",
    "Kust näen metsaregistri kaardil eraldise piiri?",
  ]) {
    assert.equal(scoreSearchCandidate(unrelated, source, 0, now).score, scoreSearchCandidate(unrelated, withheld, 0, now).score);
  }
});

async function runFollowUp({ root = ROOT, question = QUESTION, includeRoute = true, includeLayer = true, includeBoundary = true, withheldLayer = false, retainedWindow = true, previousAnswers = [] } = {}) {
  const retrievalQuery = contextualRetrievalQuery(root, question, []);
  const catalogue = officialServiceCatalogueDocuments().filter((source) =>
    (includeRoute || source.id !== ROUTE)
    && (includeLayer || source.id !== LAYER)
    && (includeBoundary || source.id !== BOUNDARY));
  const documents = catalogue.map((source) =>
    withheldLayer && [LAYER, BOUNDARY].includes(source.id) ? { ...source, _answerEvidenceEligible: false } : source);
  for (const id of [ROUTE, LAYER].filter((id) => (id === ROUTE ? includeRoute : includeLayer))) {
    assert.ok(catalogue.some((source) => source.id === id && sourceEvidenceEligibility(source).eligible));
  }
  const ranked = rankPublicSearchCandidates(retrievalQuery, documents, { intentDocuments: documents });
  const candidates = ranked.slice(0, 36);
  const listing = {
    total: ranked.length,
    items: candidates.slice(0, 12),
    evidenceCandidates: candidates,
    page: 1,
    pageSize: 12,
    pageCount: Math.ceil(candidates.length / 12),
    windowId: "forest-map-followup-window",
  };
  const events = [];
  const run = createSearchJobRun({
    kind: "follow-up",
    scope: { question, retrievalQuery, page: 1, pageSize: 12, filters: {}, blockedAssessment: blockedFollowUpAssessment(root, question, []) },
    clientKey: "forest-map-followup-fixture",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    listingRetentionProbe: () => () => retainedWindow,
    answerFollowUp: async ({ searchResults, ...options }) => {
      const result = await searchEnvironmentLive(question, {
        ...options,
        assessmentQuery: retrievalQuery,
        retrievalQuery,
        rootContext: root,
        conversationContext: conversationContext(root, []),
        allowSafeEllipticalFollowUp: true,
        searchResults,
        useCache: false,
        recordSearch: async () => ({ status: "disabled" }),
        generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "local-rejected" } }),
      });
      return finalizeFollowUpResult({ question, checkQuery: retrievalQuery, result, previousAnswers, listing: publicSearchListing(searchResults) });
    },
    fallbackAnswer: () => composeNoAnswerResponse(question),
    blockedPayload: () => ({ ...composeNoAnswerResponse(question), searchResults: { total: 0, items: [] } }),
    publishListing: publicSearchListing,
    emptyListing: () => ({ total: 0, items: [] }),
    flow: streamListingThenAnswer,
    listingDeadline: (start) => start + 10_000,
    listingWindow: () => 1_000,
    answerDeadline: (now) => now + 15_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  const answer = events.find((event) => event.type === "answer");
  assert.ok(answer);
  return answer.payload.result;
}

function answerText(result) {
  return [result.answer.intro, ...(result.answer.parts || []).map((part) => part.text)].join(" ");
}

test("a referential map followup retains the approved forest inventory context", async () => {
  const root = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
  const question = "Kas sellelt kaardilt näen ka kaitseala piiri või on selle jaoks teine kaart?";
  const result = await runFollowUp({ root, question });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(answerText(result), /Kaitsealad.*välispiirid/iu);
  assert.match(answerText(result), /Kaardikihid.*Kaitstavad loodusobjektid/iu);
  assert.ok(result.sources.some((source) => source.id === BOUNDARY));
  assert.doesNotMatch(answerText(result), /sellel kaardil on|eelmine kaart oli/iu);
});

test("a map comparison explains the uncertainty and asks which earlier map was meant", async () => {
  const result = await runFollowUp({
    root: "Kust leian oma metsa inventeerimisandmed?",
    question: "Kas sellel kaardil näeb kaitseala piiri või pean avama teise kaardi?",
    previousAnswers: ["Siin on varem nimetatud kaardirakendus."],
  });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(result.answer.note, /Metsaregistri.*ei saa (?:ma )?kinnitada/iu);
  assert.match(result.answer.note, /Kas mõtlesid.*Metsaregistrit.*muud kaarti/iu);
  assert.match(answerText(result), /Andmed\s+(?:ja|&)\s+kaart/iu);
  const source = result.sources.find((item) => item.id === BOUNDARY);
  assert.ok(source);
  assert.equal(source.actionUrl, "https://register.keskkonnaportaal.ee/register");
});

test("an unknown previous map is not asserted from untrusted previous answer text", async () => {
  const result = await runFollowUp({
    root: "Kust leian oma metsa inventeerimisandmed?",
    question: "Kas sellelt kaardilt näen kaitseala piiri?",
    previousAnswers: ["Eelmine kaart oli suvaline erarakendus."],
  });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(result.answer.note, /Kas mõtlesid.*Metsaregistrit.*muud kaarti/iu);
  assert.doesNotMatch([answerText(result), result.answer.note].join(" "), /suvaline erarakendus/iu);
});

async function renderedFollowUpParts(result) {
  const vite = await createServer({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "silent",
    esbuild: { jsx: "automatic" }, server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom",
  });
  try {
    const [{ default: AnswerParts }, { Citation }] = await Promise.all([
      vite.ssrLoadModule("/src/AnswerParts.jsx"),
      vite.ssrLoadModule("/src/AnswerSources.jsx"),
    ]);
    return renderToStaticMarkup(createElement(AnswerParts, { ...result, Citation, headingLevel: "h4" }));
  } finally {
    await vite.close();
  }
}

function capturedMapReference(result) {
  const capture = reviewView(result, new Set(result.sources), { followUp: true });
  assert.equal(capture.note, undefined);
  assert.equal(capture.invalidCitation, false);
  const reference = capture.sections.find((section) => section.title === "Varem nimetatud kaart");
  assert.ok(reference, "the reader-visible capture must contain the context section");
  assert.deepEqual(reference.refs, [], "the current map citation is not proof of the earlier exchange");
  return reference.text;
}

test("the forest registry named in the previous answer is distinguished from the verified boundary viewer", async () => {
  const result = await runFollowUp({
    root: "Kust leian oma metsa inventeerimisandmed?",
    question: "Kas sellel kaardil on kaitseala piir?",
    previousAnswers: ["Oma metsa inventeerimisandmete vaatamiseks kasuta riiklikku Metsaregistrit ehk Metsaportaali."],
  });
  const reference = capturedMapReference(result);
  assert.match(reference, /Kui mõtled eelmises vastuses nimetatud Metsaportaali/iu);
  assert.match(reference, /ei saa (?:ma )?kinnitada.*teise kaardi.*Andmed ja kaart/iu);
  assert.doesNotMatch(reference, /Kas mõtlesid|piire ei (?:ole|kuvata)/iu);
  assert.match(reference, /(?:ei|ega) anna raieluba/iu);
  const html = await renderedFollowUpParts(result);
  assert.ok(html.includes(reference));
  assert.match(html, /Kaitsealad on kaitsealade välispiirid/u);
  assert.ok(result.sources.some((source) => source.id === BOUNDARY && source.actionUrl === "https://register.keskkonnaportaal.ee/register"));
});

test("the most recent single known viewer can be the same verified map", async () => {
  const result = await runFollowUp({
    previousAnswers: ["Ava Metsaportaal.", "Kihte saad vaadata rakenduses Andmed ja kaart."],
  });
  const reference = capturedMapReference(result);
  assert.match(reference, /Kui mõtled eelmises vastuses nimetatud vaadet Andmed ja kaart.*sama vaate/iu);
  assert.doesNotMatch(reference, /Metsaportaal|Kas mõtlesid/iu);
  const html = await renderedFollowUpParts(result);
  assert.ok(html.includes(reference));
  assert.match(html, /Kaardikihid.*Kaitstavad loodusobjektid/u);
});

test("multiple named maps in the latest answer remain ambiguous", async () => {
  const result = await runFollowUp({
    previousAnswers: ["Ava Metsaportaal või vaata rakendust Andmed ja kaart."],
  });
  assert.match(result.answer.note, /Kas mõtlesid/iu);
  assert.doesNotMatch(result.answer.note, /samas vaates|eelmises vastuses nimetatud/iu);
});

test("map identity alone cannot substantiate the requested protected boundaries", async () => {
  const result = await runFollowUp({
    includeBoundary: false,
    previousAnswers: ["Ava rakendus Andmed ja kaart."],
  });
  const reference = capturedMapReference(result);
  assert.match(reference, /Kui mõtled eelmises vastuses nimetatud vaadet Andmed ja kaart.*ei saa.*kinnitada/iu);
  assert.doesNotMatch(answerText(result), /välispiirid|samas vaates/iu);
});

for (const question of [
  "Kas sellelt kaardilt näen kaitseala piiri?",
  "Kas sellel kaardil on kaitseala piir?",
]) {
  test(`another map reference keeps the approved inventory topic: ${question}`, async () => {
    const root = "Kust leian oma metsa inventeerimisandmed?";
    const result = await runFollowUp({ root, question });
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
    assert.match(answerText(result), /Kaitsealad.*välispiirid/iu);
    assert.ok(result.sources.some((source) => source.id === BOUNDARY));
  });
}

test("unrelated prior topics or legal restriction followups do not inherit map guidance", () => {
  assert.equal(isForestMapContinuation("Kas sellelt kaardilt näen kaitseala piiri?", "Mis on kliimamuutus?"), false);
  assert.equal(isForestMapContinuation("Kas sellel kaardil näen kaitseala piiranguid?", ROOT), false);
  assert.equal(isForestMapContinuation("Kas sellel kaardil tohib kaitsealal raiuda?", ROOT), false);
});

test("referential forest map question uses visible reviewed route and protected-area layer", async () => {
  const result = await runFollowUp();
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  const text = answerText(result);
  assert.match(text, /Andmed\s+(?:ja|&)\s+kaart/iu);
  assert.match(text, /Kaitsealad.*välispiirid/iu);
  assert.doesNotMatch(text, /(?:eelmine|varasem|see kaart oli|sellel kaardil on)/iu);
  const citations = new Set([...(result.answer.introCitations || []), ...(result.answer.parts || []).flatMap((part) => part.citations || [])]);
  const route = result.sources.find((source) => source.id === ROUTE && citations.has(source.citation));
  const boundary = result.sources.find((source) => source.id === BOUNDARY && citations.has(source.citation));
  assert.ok(route);
  assert.ok(boundary);
  assert.match(route.evidenceExcerpt, /Geoserveri kaardikihte saab vaadata.*Andmed ja kaart/iu);
  assert.match(boundary.evidenceExcerpt, /Kaitsealad.*välispiirid/iu);
});

test("reviewed boundary layer is cited without claiming the earlier map", async () => {
  const result = await runFollowUp();
  const text = answerText(result);
  assert.match(text, /Kaitsealad/iu);
  assert.match(text, /välispiir/iu);
  assert.doesNotMatch(text, /(?:eelmine kaart|sellel kaardil on)/iu);
  const citations = new Set([...(result.answer.introCitations || []), ...(result.answer.parts || []).flatMap((part) => part.citations || [])]);
  const boundary = result.sources.find((source) => source.id === BOUNDARY && citations.has(source.citation));
  assert.ok(boundary);
  assert.match(boundary.evidenceExcerpt, /Kaitsealad.*välispiirid/iu);
  assert.equal(boundary.actionUrl, "https://register.keskkonnaportaal.ee/register");
  assert.equal(boundary.actionLabel, "Ava Keskkonnaportaali kaart");
  assert.match(text, /Kaardikihid.*Looduse kaitse.*Kaitstavad loodusobjektid/iu);
});

test("the verified boundary source also supplies the viewer route on its own", async () => {
  const result = await runFollowUp({ includeRoute: false, includeLayer: false });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(answerText(result), /Kaardikihid.*Kaitstavad loodusobjektid/iu);
  assert.ok(result.sources.some((source) => source.id === BOUNDARY));
});

test("without the boundary source the older dataset guide does not invent a layer", async () => {
  const result = await runFollowUp({ includeBoundary: false });
  assert.doesNotMatch(answerText(result), /välispiir|Kaardikihid/iu);
  assert.match(result.answer.note, /ei leidnud/iu);
});

test("missing layer evidence never invents a protected-area map layer", async () => {
  const result = await runFollowUp({ includeLayer: false, includeBoundary: false });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(answerText(result), /Andmed\s+(?:ja|&)\s+kaart/iu);
  assert.match(result.answer.note, /ei leidnud/iu);
  assert.doesNotMatch(answerText(result), /vali\s+.*kaitstavate? alade/iu);
});

test("a dataset witness without the map route is a partial answer", async () => {
  const result = await runFollowUp({ includeRoute: false, includeBoundary: false });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.match(answerText(result), /kaitstavate? alade|kaitstavad alad/iu);
  assert.doesNotMatch(answerText(result), /Andmed\s+(?:ja|&)\s+kaart/iu);
  assert.match(result.answer.note, /ei leidnud/iu);
  const source = result.sources.find((item) => item.id === LAYER);
  assert.ok(source);
  assert.equal(source.listingPage, 2);
  assert.ok(source.listingRank > 12);
});

test("an unretained second-page dataset is not used as answer evidence", async () => {
  const result = await runFollowUp({ includeRoute: false, includeBoundary: false, retainedWindow: false });
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.ok(!result.sources.some((source) => source.id === LAYER));
});

test("a withheld layer guide cannot support the answer", async () => {
  const result = await runFollowUp({ withheldLayer: true });
  assert.notEqual(result.answer.eyebrow, "Vastust ei leitud");
  assert.ok(!result.sources.some((source) => [LAYER, BOUNDARY].includes(source.id)));
  assert.match(result.answer.note, /ei leidnud/iu);
});

test("without either reviewed guide no layer or map claim is made", async () => {
  const result = await runFollowUp({ includeRoute: false, includeLayer: false, includeBoundary: false });
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
});

test("a private-person followup remains blocked despite the forest context", () => {
  assert.equal(blockedFollowUpAssessment(ROOT, "Kellele kuulub selle inimese metsakinnistu?", [])?.reason, "personal-data-lookup");
});
