import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { createPortalDraft, retainWitnessedSuggestions, searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const INVENTORY_ID = "law-metsaseadus-para11";
const LICENSE_ID = "law-metsaseadus-para12";
const INVENTORY = "Metsa korraldamine koosneb järgmistest toimingutest (edaspidi metsakorraldustööd): 1) metsa inventeerimine; 2) metsamajanduslike tööde planeerimine.";
const LICENSE = "Isikul või riigitulundusasutusel peab olema tegevusluba metsakorraldustööde tegemiseks (edaspidi tegevusluba).";
const OPTIONAL_ACTION = /(?:võid|saad)[\s\S]{0,80}(?:kaaluda)[\s\S]{0,100}inventeerimi[\s\S]{0,100}tegevusloaga/iu;

function lawFeed() {
  const section = (number, heading, content) => `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><tavatekst>${content}</tavatekst></paragrahv>`;
  const body = `(2) ${INVENTORY.slice(0, -1)}; (41) Metsa inventeeritakse ülepinnalise takseerimisega.`;
  const xml = `<oigusakt>${section(11, "Metsa korraldamine", body)}${section(12, "Metsakorraldustööde tegija loakohustus", LICENSE)}</oigusakt>`;
  const unrelated = `<oigusakt>${section(1, "Üldsäte", "Käesolev säte kirjeldab õigusakti üldist kohaldamisala ja sellega seotud pädevust.")}${section(2, "Rakendamine", "Käesolev säte kirjeldab õigusakti rakendamise üldisi tingimusi ja menetlust.")}</oigusakt>`;
  return async (target) => {
    const path = new URL(target).pathname;
    if (path.endsWith("/blob-xml")) return new Response(path.includes("/112052026020/") ? xml : unrelated, { headers: { "content-type": "application/xml" } });
    if (path.endsWith("/redaktsioonid")) return Response.json({ kehtivRedaktsioon: path.split("/").at(-2) });
    const law = FOREST_LAWS.find(({ actId }) => path.endsWith(`/${actId}`));
    return Response.json({ kehtivId: law.actId, grupiId: law.actId,
      aktiParameetrid: { pealkiri: law.title, kehtivuseAlgus: "2026-07-01" } });
  };
}

function realListing(query) {
  const documents = officialServiceCatalogueDocuments();
  const ranked = rankPublicSearchCandidates(query, documents, { intentDocuments: documents });
  const items = ranked.slice(0, 12);
  return { total: ranked.length, page: 1, pageSize: 12, items, evidenceCandidates: items, appliedFilters: {} };
}

function without(listing, id) {
  const items = listing.items.filter((item) => item.id !== id);
  return { ...listing, items, evidenceCandidates: items };
}

function options(listing) {
  return {
    deadlineAt: Date.now() + 15_000,
    searchResults: listing,
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
  };
}

function citations(answer) {
  return new Set([...(answer.introCitations || []), ...(answer.parts || []).flatMap((part) => part.citations || [])]);
}

function removeClaim(draft, claimText) {
  const answer = { ...draft.answer, parts: (draft.answer.parts || []).filter((part) => part.text !== claimText) };
  if (answer.intro === claimText) {
    answer.intro = "";
    answer.introCitations = [];
  }
  return { ...draft, answer };
}

test("an optional inventory action requires both independently visible current-law witnesses", async () => {
  const minimums = FOREST_LAWS.map(({ minimumSections }) => minimumSections);
  FOREST_LAWS.forEach((law) => { law.minimumSections = 2; });
  resetForestLawsForTests();
  try {
    assert.equal(await refreshForestLaws({ now: Date.now(), fetchImpl: lawFeed() }), true);
    const query = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
    const listing = realListing(query);
    for (const id of [INVENTORY_ID, LICENSE_ID, "forest-inventory-previously-visible-data"]) {
      assert.ok(listing.items.some((item) => item.id === id), `${id} must be in the actual visible listing`);
    }
    const result = await searchEnvironmentLive(query, options(listing));
    assert.match(result.answer.note || "", OPTIONAL_ACTION);
    assert.doesNotMatch(result.answer.note || "", /(?:peab|tuleb)\s+(?:uue?\s+)?inventuur\w*\s+tell/iu);
    assert.match(result.clarification || "", /varem[\s\S]*nähtav/iu);
    const referenced = citations(result.answer);
    const inventory = result.sources.find((source) => source.id === INVENTORY_ID);
    const license = result.sources.find((source) => source.id === LICENSE_ID);
    assert.ok(inventory && license);
    assert.notEqual(inventory.citation, license.citation);
    assert.ok(referenced.has(inventory.citation) && referenced.has(license.citation));
    assert.match(inventory.evidenceExcerpt || "", /metsa inventeerimine/iu);
    assert.match(license.evidenceExcerpt || "", /tegevusluba metsakorraldustööde tegemiseks/iu);
    const vite = await createServer({
      configFile: false, root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "silent",
      esbuild: { jsx: "automatic" }, server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom",
    });
    try {
      const { AnswerNote } = await vite.ssrLoadModule("/src/AnswerSources.jsx");
      const html = renderToStaticMarkup(createElement(AnswerNote, { note: result.answer.note }));
      assert.match(html, /answer-note/u);
      assert.ok(html.includes(result.answer.note), "the reader must see the actual optional suggestion");
    } finally {
      await vite.close();
    }

    const draft = await createPortalDraft(query, options(listing));
    const suggestion = draft.evidence.practicalSuggestions.find((item) => OPTIONAL_ACTION.test(item.text));
    assert.ok(suggestion);
    assert.equal(suggestion.claimWitnesses.length, 2);
    assert.notEqual(suggestion.claimWitnesses[0].citation, suggestion.claimWitnesses[1].citation);
    assert.match(retainWitnessedSuggestions(draft, query).answer.note || "", OPTIONAL_ACTION);
    for (const witness of suggestion.claimWitnesses) {
      assert.doesNotMatch(retainWitnessedSuggestions(removeClaim(draft, witness.claimText), query).answer.note || "", OPTIONAL_ACTION);
      const missing = removeClaim(draft, witness.claimText);
      const truncated = { ...missing, answer: { ...missing.answer, note: `Selgitus. ${suggestion.text.slice(0, 40)}` } };
      assert.doesNotMatch(retainWitnessedSuggestions(truncated, query).answer.note || "", /võid kaaluda/iu);
      const noCitation = {
        ...draft,
        answer: {
          ...draft.answer,
          introCitations: draft.answer.intro === witness.claimText
            ? [] : draft.answer.introCitations,
          parts: (draft.answer.parts || []).map((part) => part.text === witness.claimText ? { ...part, citations: [] } : part),
        },
      };
      assert.doesNotMatch(retainWitnessedSuggestions(noCitation, query).answer.note || "", OPTIONAL_ACTION);
      const withdrawn = { ...draft, sources: draft.sources.map((source) => source.citation === witness.citation
        ? { ...source, _answerEvidenceEligible: false } : source) };
      assert.doesNotMatch(retainWitnessedSuggestions(withdrawn, query).answer.note || "", OPTIONAL_ACTION);
      const changedLaw = { ...draft, sources: draft.sources.map((source) => source.citation === witness.citation
        ? { ...source, content: `${source.content} Muudetud ärakiri.` } : source) };
      assert.doesNotMatch(retainWitnessedSuggestions(changedLaw, query).answer.note || "", OPTIONAL_ACTION);
      const clipped = { ...draft, sources: draft.sources.map((source) => source.citation === witness.citation
        ? { ...source, evidenceExcerpt: "" } : source) };
      assert.doesNotMatch(retainWitnessedSuggestions(clipped, query).answer.note || "", OPTIONAL_ACTION);
    }
    for (const id of [INVENTORY_ID, LICENSE_ID]) {
      const partial = await searchEnvironmentLive(query, options(without(listing, id)));
      assert.doesNotMatch(partial.answer.note || "", OPTIONAL_ACTION);
    }
    const noFaq = await searchEnvironmentLive(query, options(without(listing, "forest-inventory-previously-visible-data")));
    assert.match(noFaq.answer.note || "", OPTIONAL_ACTION);
    assert.doesNotMatch([noFaq.answer.intro, ...(noFaq.answer.parts || []).map((part) => part.text)].join(" "), /klienditugi@envir\.ee/iu);
    const previous = "Kust leian metsatüki inventeerimisandmed ja kuidas toimida, kui varem nähtud andmed on kadunud?";
    const previousListing = realListing(previous);
    const previousResult = await searchEnvironmentLive(previous, options(previousListing));
    const previousText = [previousResult.answer.intro, ...(previousResult.answer.parts || []).map((part) => part.text)].join(" ");
    assert.match(previousText, /varem[\s\S]*nähtud[\s\S]*klienditugi@envir\.ee/iu);
    assert.match(previousResult.answer.note || "", OPTIONAL_ACTION);
    assert.doesNotMatch(previousResult.clarification || "", /kas[\s\S]*varem[\s\S]*nähtav/iu);
    const never = "Kust vaatan oma metsa inventeerimisandmeid ja mida teha, kui neid pole kunagi varem olnud?";
    const neverListing = realListing(never);
    const neverResult = await searchEnvironmentLive(never, options(neverListing));
    assert.match(neverResult.answer.note || "", OPTIONAL_ACTION);
    assert.doesNotMatch([neverResult.answer.intro, ...(neverResult.answer.parts || []).map((part) => part.text)].join(" "), /klienditugi@envir\.ee/iu);
    assert.doesNotMatch(neverResult.answer.note || "", /(?:peab|tuleb)\s+(?:uue?\s+)?inventuur\w*\s+tell/iu);
    resetForestLawsForTests();
    assert.doesNotMatch(retainWitnessedSuggestions(draft, query).answer.note || "", OPTIONAL_ACTION);
  } finally {
    FOREST_LAWS.forEach((law, index) => { law.minimumSections = minimums[index]; });
    resetForestLawsForTests();
  }
});
