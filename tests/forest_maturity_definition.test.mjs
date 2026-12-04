import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const APPENDIX = "https://www.riigiteataja.ee/aktilisa/1310/5202/4011/KKM_16012009_m2_Lisa3.pdf";

test("mature forest wording retrieves and cites the official age classification", async () => {
  const directory = officialServiceCatalogueDocuments();
  for (const query of [
    "Mis on raieküps mets?",
    "Palun selgita, mida tähendab raieküpsus.",
    "Millal loetakse mets küpseks?",
    "Millal jõuab puistu raieküpsuseni?",
    "Millal saab mets raieküpseks?",
  ]) {
    const items = rankPublicSearchCandidates(query, directory, { intentDocuments: directory }).slice(0, 12);
    assert.ok(items.some((item) => item.url === APPENDIX), query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items, evidenceCandidates: items },
      useCache: false,
      recordSearch: () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: {} }),
    });
    assert.match(response.answer.intro, /^[^.]*metsa arengujärk[^.]*puistu keskmine vanus[^.]*raiete kavandamisel[^.]*vanusepiirini/u, query);
    const text = [response.answer.intro, ...(response.answer.parts || []).map((part) => part.text)].join(" ");
    assert.match(text, /vanusepiirini või selle ületanud/u, query);
    assert.match(text, /küpsusvanuseks ehk raievanuseks/u, query);
    assert.match(text, /kaalutud vanuseid, mitte puude läbimõõtu/u, query);
    assert.match(text, /lisa ei hinda, kas konkreetses metsas tohib raiuda/iu, query);
    assert.doesNotMatch(text, /ei anna iseenesest raieluba/u, query);
    const citations = [response.answer.introCitations || [], ...(response.answer.parts || []).map((part) => part.citations || [])].flat();
    assert.ok(response.sources.some((source) => source.url === APPENDIX && citations.includes(source.citation)), query);
  }
});

test("maturity terminology does not replace a quantity or permit question", () => {
  for (const query of ["Kui palju on Eestis raieküpset metsa?", "Kas ma tohin raieküpses metsas lageraiet teha?", "Mida tähendab küps õun?"]) {
    assert.notEqual(resolvePublicForestryIntent(query)?.kind, "forest-felling-maturity", query);
  }
});

test("the inventory classification cannot answer when felling is allowed", async () => {
  const inventory = officialServiceCatalogueDocuments().find((source) => source.url === APPENDIX);
  assert.ok(inventory);
  for (const query of [
    "Millal saab raieküpses metsas raiuda?",
    "Millal saab küpses puistus raiet alustada?",
    "Millal saab harvendusraiet teha?",
  ]) {
    assert.notEqual(resolvePublicForestryIntent(query)?.kind, "forest-felling-maturity", query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: 1, items: [inventory], evidenceCandidates: [inventory] },
      useCache: false,
      recordSearch: () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: {} }),
    });
    assert.ok(["Vastust ei leitud", "Täpsusta päringut"].includes(response.answer.eyebrow), query);
    assert.doesNotMatch(response.answer.intro, /küpsusvanus|kaalutud keskmine vanus/u, query);
    assert.deepEqual(response.answer.introCitations || [], [], query);
    assert.deepEqual(response.answer.parts || [], [], query);
  }
});
