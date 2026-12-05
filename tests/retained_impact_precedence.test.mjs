import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import http from "node:http";
import https from "node:https";
import test from "node:test";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { selectRetainedImpactReading } from "../server/retained_impact_reading.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

// The full unchanged catalogue is ranked normally; no network, database or model
// response supplies the source, answer or legal permission.
http.request = http.get = https.request = https.get = () => { throw new Error("offline network disabled"); };
syncBuiltinESMExports();
globalThis.fetch = async () => { throw new Error("offline network disabled"); };

const filters = { source: "all", category: "", year: null, sort: "relevance" };
async function readQuestion(query) {
  const catalogue = officialServiceCatalogueDocuments();
  const ranked = rankPublicSearchCandidates(query, catalogue, { now: Date.now(), filters, intentDocuments: catalogue });
  const retained = ranked.slice(0, 36);
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", page: 1, pageSize: 12,
    appliedFilters: filters, items: retained.slice(0, 12), evidenceCandidates: retained,
  };
  let modelSourceIds = [];
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 10_000,
    searchResults: listing,
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (_query, draft) => {
      modelSourceIds = draft.sources.map((source) => source.id);
      return { answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } };
    },
  });
  return { catalogue, retained, response, modelSourceIds };
}

test("a visible directed effect takes precedence over an unrelated measurement method", async () => {
  const query = "Kuidas mõjutab põud põhjaveetaset ja metsa juurdekasvu?";
  const { catalogue, retained, response } = await readQuestion(query);
  assert.ok(catalogue.length >= 509);
  assert.equal(retained[0].id, "increment-method");
  const reading = selectRetainedImpactReading(query, retained);
  assert.equal(reading?.document.id, "forest-condition-review");
  assert.ok(retained.slice(0, 12).some((source) => source.url === reading.document.url));
  assert.deepEqual(reading.missingFacets, [1]);
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.equal(response.answer.intro, reading.text);
  assert.match(response.answer.note, /nr 1/u);
  assert.ok(response.answer.introCitations.length);
  const cited = response.sources.find((source) => response.answer.introCitations.includes(source.citation));
  assert.equal(cited?.url, reading.document.url);
  assert.ok(cited.evidenceExcerpt.includes(reading.text));
  assert.doesNotMatch(response.answer.intro, /Kogujuurdekasv on kõigi kasvavate/u);
});

test("a qualitative climate-effects question uses the retained evidence rather than a measurement definition", async () => {
  const query = "Kuidas mõjutavad põud ja tormikahjustused metsa juurdekasvu soojenevas kliimas?";
  const { catalogue, retained, response } = await readQuestion(query);
  assert.ok(catalogue.length >= 509);
  const climateIndex = retained.findIndex((source) => source.id === "forest-climate-physical-report");
  assert.ok(climateIndex >= 12 && climateIndex < 36, "the current climate report must remain in the retained three-page window");
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.answer.intro, /põu|kuiv/iu);
  assert.match(response.answer.intro, /kasv/iu);
  assert.match(response.answer.note, /teguri nr 2/u);
  assert.match(response.answer.note, /küsitud tingimustes/u);
  assert.ok(response.answer.introCitations.length);
  const cited = response.sources.find((source) => response.answer.introCitations.includes(source.citation));
  assert.ok(cited && retained.some((source) => source.url === cited.url));
  assert.ok(cited.evidenceExcerpt.includes(response.answer.intro));
  assert.doesNotMatch(response.answer.intro, /Kogujuurdekasv on kõigi kasvavate/u);
});

test("a real growth measurement question retains its strong method and model eligibility", async () => {
  const query = "Kuidas hinnatakse metsa juurdekasvu?";
  const { retained, response, modelSourceIds } = await readQuestion(query);
  assert.equal(retained[0].id, "increment-method");
  assert.deepEqual(modelSourceIds, ["increment-method"]);
  assert.equal(response.answer.eyebrow, "Allikapõhine kokkuvõte");
  assert.match(response.answer.intro, /mudelipõhis|imputeerimis/iu);
  const cited = response.sources.find((source) => response.answer.introCitations.includes(source.citation));
  assert.equal(cited?.url, retained[0].url);
});
