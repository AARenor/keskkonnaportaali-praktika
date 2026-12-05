import assert from "node:assert/strict";
import test from "node:test";
import { EU_FOREST_GUIDE_META } from "../server/eu_forest_guide_data.mjs";
import { evidenceDocumentsFromListing, resultMatchesFilters } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates, scoreSearchCandidate, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const CONTEXT = "Lugesin lageraie mõjust metsale.";
const QUESTION = `${CONTEXT} Kuidas vähendada sõraliste kahjustusi noortel puudel?`;
const NEAR_MISS = `${CONTEXT} Kuidas vähendada sõraliste kahjustusi vanematel puudel?`;
const REVIEWED_SOURCE = "eu-forest-guide-page-31";
const ADJACENT_SOURCE = "eu-forest-guide-page-30";
const TYPED_LEAD = "forest-climate-adaptation-report";
const PAGE_SIZE = 12;

function catalogue(t) {
  const now = Date.parse(EU_FOREST_GUIDE_META.checkedAt) + 60_000;
  t.mock.method(Date, "now", () => now);
  return { now, documents: officialServiceCatalogueDocuments() };
}

function retained(query, documents, now, filters = {}, scoreCache = new Map()) {
  const permitted = documents.filter((document) => resultMatchesFilters(document, filters));
  return rankPublicSearchCandidates(query, permitted, { now, filters, sort: filters.sort, intentDocuments: permitted, scoreCache })
    .filter((document) => resultMatchesFilters(document, filters))
    .slice(0, PAGE_SIZE * 3);
}

test("keeps a verified response to the actual question despite a different typed intent", (t) => {
  const { documents, now } = catalogue(t);
  const ranked = retained(QUESTION, documents, now);
  assert.equal(ranked[0]?.id, TYPED_LEAD);
  const source = ranked.slice(0, PAGE_SIZE).find((document) => document.id === REVIEWED_SOURCE);
  assert.ok(source, "the applicable prose should survive ranking into the first page");
  const [evidence] = evidenceDocumentsFromListing({ items: [source] }, { query: QUESTION, now });
  assert.match(evidence?.content ?? "", /koos metsamajandamisalaste kaitsemeetmetega võimaldavad noortel puudel areneda/u);
  const plan = selectAnswerEvidence(QUESTION, ranked, { now, preRanked: true });
  assert.equal(plan?.kind, "clearcut-value-judgement");
  assert.deepEqual(plan.supportingDocumentIds, [TYPED_LEAD]);
});

test("leaves a higher scoring near miss and a related neighbouring extract out", (t) => {
  const { documents, now } = catalogue(t);
  const reviewed = documents.find((document) => document.id === REVIEWED_SOURCE);
  const adjacent = documents.find((document) => document.id === ADJACENT_SOURCE);
  assert.ok(scoreSearchCandidate(NEAR_MISS, reviewed, 0, now).score > scoreSearchCandidate(QUESTION, reviewed, 0, now).score);
  assert.ok(scoreSearchCandidate(QUESTION, adjacent, 0, now).score > 0);
  assert.ok(!retained(NEAR_MISS, documents, now).some((document) => document.id === REVIEWED_SOURCE));
  assert.ok(!retained(QUESTION, documents, now).some((document) => document.id === ADJACENT_SOURCE));
});

test("cannot use a changed or inapplicable passage to recover a missing result", (t) => {
  const { documents, now } = catalogue(t);
  const reviewed = documents.find((document) => document.id === REVIEWED_SOURCE);
  const tampered = { ...reviewed, content: `${reviewed.content} See lause lisati pärast ülevaatust.` };
  const scoreCache = new Map();
  retained(QUESTION, [reviewed], now, {}, scoreCache);
  assert.equal(retained(QUESTION, [tampered], now, {}, scoreCache).length, 0);
  assert.equal(retained(QUESTION.replace("puudel?", "puudel minu kinnistul?"), [reviewed], now).length, 0);
  assert.equal(retained(QUESTION.replace("puudel?", "puudel tänavu?"), [reviewed], now).length, 0);
  assert.equal(retained(QUESTION.replace("puudel?", "puudel pärast lageraiet?"), [reviewed], now).length, 0);
  assert.equal(retained("Kuidas pärast lageraiet vähendada sõraliste kahjustusi noortel puudel?", [reviewed], now).length, 0);
  assert.equal(retained(QUESTION.replace("Kuidas ", "Kuidas vihmase ilmaga "), [reviewed], now).length, 0);
  assert.equal(retained(QUESTION, [reviewed], now - 86_400_000).length, 0);
  assert.equal(retained(QUESTION, [reviewed], now, { sort: "newest" }).length, 0);
});
