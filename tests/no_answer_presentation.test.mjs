import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { createServer } from "vite";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { publicResponse } from "../server/search_public_response.mjs";
import { composeNoAnswerResponse } from "../server/search_response.mjs";

const legacyIntro = "Meil ei ole sellele küsimusele vastust. Meie allikatest ei leidnud me selget ja usaldusväärset vastust.";
const conciseIntro = "Meil ei ole sellele küsimusele vastust.";
let vite;
let SearchResults;
let directory;

before(async () => {
  directory = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-consultant-directory");
  assert.ok(directory, "the already reviewed public directory is available");
  vite = await createServer({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "silent",
    esbuild: { jsx: "automatic" }, server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom",
  });
  ({ default: SearchResults } = await vite.ssrLoadModule("/src/SearchResults.jsx"));
});

after(async () => { await vite?.close(); });

function listing(item) {
  return publicSearchListing({ total: 1, page: 1, pageSize: 12, pageCount: 1, items: [item] });
}

function visibleResponse(query, { item = directory, sources = [directory], intro = legacyIntro, clarification = null, note = "" } = {}) {
  const result = publicResponse({
    query,
    answer: { eyebrow: "Vastust ei leitud", title: query, intro, introCitations: [], parts: [], note },
    sources: sources.map((source, index) => ({ ...source, citation: index + 1 })),
    clarification,
  });
  result.searchResults = listing(item);
  return result;
}

function render(result, query) {
  return load(renderToStaticMarkup(createElement(SearchResults, {
    result, query, busy: false, error: "", onSearch: () => undefined, onHome: () => undefined, answerTextOf: () => "",
  })));
}

test("the terminal no answer keeps one honest limitation", () => {
  const result = composeNoAnswerResponse("Kuidas taastub rannamännik?");
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.equal(result.answer.intro, conciseIntro);
  assert.deepEqual(result.answer.introCitations, []);
});

test("a named visible official directory is a link for navigation, never an answer citation", () => {
  const query = "Kas Konsulentide kontaktid on ajakohased?";
  const result = visibleResponse(query);
  const $ = render(result, query);
  const step = $(".no-answer-next-step");
  assert.equal(step.length, 1);
  assert.equal(step.prop("tagName"), "A");
  assert.equal(step.find("h3").text(), "Konsulentide kontaktid");
  assert.equal(step.attr("href"), directory.url);
  assert.match(step.text(), /Võid vaadata/u);
  assert.equal($(`a[href="${directory.url}"]`).length, 1, "the route is not duplicated");
  assert.doesNotMatch(step.text(), /allikas tõendab|vastus on/iu);
  assert.equal(result.answer.eyebrow, "Vastust ei leitud");
  assert.deepEqual(result.answer.introCitations, []);
});

test("an unrelated or unverified listing does not become a next step", () => {
  const unrelated = "Kuidas hooldada noort männikut?";
  const other = render(visibleResponse(unrelated), unrelated);
  assert.equal(other(".no-answer-next-step").length, 0);
  assert.match(other(".broad-results__heading").text(), /Leitud allikad ei anna sellele küsimusele selget vastust/u);
  const named = "Kas Konsulentide kontaktid on ajakohased?";
  const listingOnly = render(visibleResponse(named, { sources: [] }), named);
  assert.equal(listingOnly(".no-answer-next-step").length, 0, "a listing alone does not certify an official destination");
  const excluded = "Millised on kontaktid, välja arvatud Konsulentide kontaktid?";
  assert.equal(render(visibleResponse(excluded), excluded)(".no-answer-next-step").length, 0);
  const forged = { ...directory, url: "https://example.net/konsulentide_nimekiri/" };
  const forgedResult = visibleResponse(named, { item: forged, sources: [forged] });
  assert.equal(forgedResult.sources.length, 0, "the public source filter rejects the unapproved destination");
  assert.equal(render(forgedResult, named)(".no-answer-next-step").length, 0);
  const credentials = { ...directory, url: "https://user@keskkonnaamet.ee/kontakt" };
  const credentialResult = visibleResponse(named, { item: credentials, sources: [credentials] });
  assert.equal(credentialResult.sources.length, 0);
  assert.equal(render(credentialResult, named)(".no-answer-next-step").length, 0);
});

test("a better custom no answer remains visible alongside the listing", () => {
  const query = "Kas mets on uuenenud?";
  const intro = `${conciseIntro} Nähtavad andmed ei näita puude kõrgust ega arvu.`;
  const result = visibleResponse(query, { intro });
  const $ = render(result, query);
  assert.match($(".answer-card").text(), /Nähtavad andmed ei näita puude kõrgust ega arvu/u);
  assert.equal($(".no-answer-next-step").length, 0);
});

test("a legacy generic card without results displays only the short limitation", () => {
  const query = "Kas mingi konkreetne vaatlus on olemas?";
  const result = visibleResponse(query, { sources: [] });
  result.searchResults = publicSearchListing({ total: 0, page: 1, pageSize: 12, pageCount: 0, items: [] });
  const $ = render(result, query);
  assert.equal($(".answer-card .answer-intro").text().trim(), conciseIntro);
  assert.equal($(".answer-card h1").text(), "Vastust ei leitud");
  assert.equal($("body").text().split(conciseIntro).length - 1, 1, "the limitation is not repeated");
  assert.doesNotMatch($(".answer-card").text(), /Meie allikatest ei leidnud/u);
  assert.equal($(".no-answer-next-step").length, 0);
});
