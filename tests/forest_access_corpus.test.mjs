import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { answersAskedConcept } from "../server/answer_coverage.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { forestEvidenceIntent } from "../server/search_query_terms.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const GEOSERVER_PAGE = "https://keskkonnaportaal.ee/et/avaandmed/geoserver";
const FOREST_WFS = "https://gsavalik.envir.ee/geoserver/metsaregister/ows?";
const EELIS_WFS = "https://gsavalik.envir.ee/geoserver/eelis/ows?";
// The two service descriptions and the separate EELIS example follow the
// publisher's current GeoServer page, including its generic map download.
const MAP_PASSAGE = "Geoserveri kaardikihte saab vaadata ja alla laadida Keskkonnaportaali Andmed ja kaart kaardirakenduses (Shapefile, GeoJSON, TAB formaatides)";
const FOREST_PASSAGE = `Metsaregistri andmeid saab kasutada WMS/WFS ruumiandmeteenustena (${FOREST_WFS})`;
const EELIS_EXAMPLE_LEAD = "EELISe andmete kasutamiseks WMS/WFS kujul tuleb kasutada GIS tarkvaras aadressi:";
const EELIS_EXAMPLE = `${EELIS_EXAMPLE_LEAD} ${EELIS_WFS} mis lisab olenevalt serveri tüübi valikust WMS või WFS serveri ühenduse.`;
const LAYER_SELECTION = "Sellisel kujul saab kõik WMS või WFS kihid loeteluna, kust kasutaja saab konkreetseid kihte ise valida.";

function corpusGeoServer({ map = true, forest = true, forestEndpoint = FOREST_WFS, robots = "allowed", html = "<main><p>Allikas</p></main>" } = {}) {
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const content = [
    "GeoServeri kaudu avalikustatakse erinevatest allikatest pärinevaid ruumiandmeid ühtsel platvormil.",
    ...(map ? [MAP_PASSAGE] : []),
    `EELISe andmeid saab kasutada WMS/WFS ruumiandmeteenustena (${EELIS_WFS})`,
    ...(forest ? [`Metsaregistri andmeid saab kasutada WMS/WFS ruumiandmeteenustena (${forestEndpoint})`] : []),
    EELIS_EXAMPLE,
    LAYER_SELECTION,
  ].join(" ");
  const hash = createHash("sha256").update(content).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl: GEOSERVER_PAGE,
    finalUrl: GEOSERVER_PAGE,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: "a".repeat(64),
    artifactHash: hash,
    robotsObservation: { status: robots, origin: new URL(GEOSERVER_PAGE).origin, checkedAt: observedAt },
    html,
    headerInstances: [],
  });
  return {
    id: "indexed-geoserver",
    title: "GeoServer",
    organization: "Keskkonnaagentuur",
    type: "Ametlik veebileht",
    url: GEOSERVER_PAGE,
    published: "21.03.2024",
    updated: "27.05.2026",
    tags: ["GeoServer", "WMS", "WFS", "Metsaregister", "EELIS"],
    topics: ["GeoServer", "WFS", "Metsaregister", "EELIS"],
    summary: "GeoServer jagab eri andmekogude ruumiandmeid.",
    content,
    sourceTier: "official",
    retrieval: "approved-page-hydration",
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: hash,
    _evidenceStatusAt: observedAt,
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
    freshness: { class: "cached-official-page", basis: "retrieved-at", maxAgeMs: 30 * 24 * 60 * 60 * 1_000, requiresSourceTimestamp: true },
  };
}

function ranking(query, indexed = corpusGeoServer()) {
  const directory = officialServiceCatalogueDocuments().filter((document) =>
    ["metsaregister", "official-geoserver", "open-data-downloader"].includes(document.id));
  return rankPublicSearchCandidates(query, [indexed, ...directory], { intentDocuments: directory });
}

function answerText(result) {
  return [result.answer.intro, ...(result.answer.parts || []).map((part) => part.text)].join(" ");
}

for (const [query, kind, requiresMap] of [
  ["Kust leiab metsaregistri andmed failina?", "forest-register-download", true],
  ["Kuidas lisada metsaregistri WFS QGISi?", "forest-register-distribution", false],
  ["Kas metsaregistri ruumikihid saan nii failina kui ka WFS kaudu kätte?", "forest-register-file-and-service", true],
  ["Kust saan metsaregistri andmed GeoJSONina?", "forest-register-download", true],
  ["Kus saab metsaregistri andmeid kaardil vaadata?", "forest-register-map", true],
  ["Kuidas vaadata metsaregistri kaarti ja kasutada selle WFS teenust?", "forest-register-map-and-service", true],
]) {
  test(`indexed GeoServer evidence selects the requested access passages: ${query}`, () => {
    const items = ranking(query);
    const source = items.find((item) => item.url === GEOSERVER_PAGE);
    assert.ok(source, "the official guidance must remain visible");
    assert.ok(items.indexOf(source) < 3, "the access guidance should outrank unrelated download services");
    assert.match(source.content, /EELISe andmete kasutamiseks/u, "the indexed page must include its unrelated example");
    assert.equal(forestEvidenceIntent(query)?.kind, kind);
    const plan = selectAnswerEvidence(query, items);
    assert.equal(plan?.strong, true);
    const text = plan.passages.join(" ");
    assert.match(text, /Metsaregistri andmeid saab kasutada WMS\/WFS/u);
    if (requiresMap) assert.match(text, /Andmed ja kaart/u);
    assert.doesNotMatch(text, /EELIS/u, "the EELIS example is not forest evidence");
  });
}

test("a service description alone cannot prove a map download", () => {
  const query = "Kust leiab metsaregistri andmed failina?";
  const indexed = { ...corpusGeoServer({ map: false }), id: "official-geoserver" };
  const plan = selectAnswerEvidence(query, [indexed]);
  assert.notEqual(plan?.strong, true);
});


test("the forest service must have its own correctly named source section", () => {
  const query = "Kuidas kasutada metsaregistri WFS teenust?";
  for (const indexed of [
    corpusGeoServer({ forest: false }),
    corpusGeoServer({ forestEndpoint: EELIS_WFS }),
  ]) {
    const plan = selectAnswerEvidence(query, [{ ...indexed, id: "official-geoserver" }]);
    assert.notEqual(plan?.strong, true);
  }
});

test("the scoped witness cannot admit an EELIS passage or exceed publisher limits", () => {
  const query = "Kuidas kasutada metsaregistri WFS teenust?";
  const source = { ...corpusGeoServer(), id: "official-geoserver", citation: 1 };
  const unrelated = buildEvidencePack({
    sources: [source],
    query,
    plan: {
      kind: "forest-register-distribution",
      requiredRoles: ["forest-register-access"],
      roleWitnesses: { "forest-register-access": { documentId: source.id, passages: [EELIS_EXAMPLE] } },
      requiredOnly: true,
    },
  });
  assert.equal(unrelated.complete, false);

  const capped = { ...corpusGeoServer({ html: '<main><p>Allikas</p></main><meta name="robots" content="max-snippet:30">' }), id: "official-geoserver", citation: 1 };
  const plan = selectAnswerEvidence(query, [capped]);
  assert.equal(plan?.strong, true);
  assert.equal(buildEvidencePack({ sources: [capped], query, plan }).complete, false);
});
test("the model sees the relevant section and an EELIS-only reply cannot replace it", async () => {
  const query = "Kuidas kasutada metsaregistri WFS teenust kaarditarkvaras?";
  const items = ranking(query);
  let receivedPack;
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async (_query, _draft, options) => {
      receivedPack = options.evidencePack;
      return {
        answer: { eyebrow: "Allikapõhine vastus", title: query, intro: EELIS_EXAMPLE, introCitations: [1], parts: [], note: "" },
        acceptedClaims: [],
        attempt: { status: "accepted" },
      };
    },
  });
  assert.ok(receivedPack, "the model-enabled path must actually run");
  const packed = receivedPack.entries.find((entry) => entry.url === GEOSERVER_PAGE)?.content;
  assert.deepEqual(packed?.split("\n"), [FOREST_PASSAGE, EELIS_EXAMPLE_LEAD, "WFS serveri ühenduse", LAYER_SELECTION]);
  assert.equal(response.sources.find((source) => source.url === GEOSERVER_PAGE)?.evidenceExcerpt, packed);
  assert.doesNotMatch(packed, /\/geoserver\/eelis\/ows/iu);
  const text = answerText(response);
  assert.match(text, /metsaregis/iu);
  assert.match(text, /wfs/iu);
  assert.doesNotMatch(text, /\/geoserver\/eelis\/ows/iu);
  const citations = new Set([...(response.answer.introCitations || []), ...(response.answer.parts || []).flatMap((part) => part.citations)]);
  assert.ok(response.sources.some((source) => source.url === GEOSERVER_PAGE && citations.has(source.citation)));
});

for (const modelAnswer of [null, FOREST_PASSAGE]) {
  test(`a first time user can connect to the forest WFS with ${modelAnswer ? "a short model answer" : "no model"}`, async () => {
    const query = "Kuidas saaksin metsaregistri WFS kihid GIS programmis kasutusele võtta?";
    const items = ranking(query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({
        answer: modelAnswer ? { eyebrow: "Allikapõhine vastus", title: query, intro: modelAnswer, introCitations: [1], parts: [], note: "" } : null,
        acceptedClaims: [],
        attempt: { status: modelAnswer ? "accepted" : "degraded" },
      }),
    });
    const text = answerText(response);
    assert.match(text, /(?:gis|qgis)/iu);
    assert.match(text, /wfs/iu);
    assert.ok(text.includes(FOREST_WFS));
    assert.match(text, /ühend/iu);
    assert.match(text, /(?:sisest|kleebi|kopeer)/iu);
    assert.match(text, /\bvali\w*[^.!?\n]*\bkih[ti]\w*/iu);
    assert.ok(response.answer.parts.some((part) => /\bWFS\b/iu.test(part.title)));
    assert.doesNotMatch(text, /\/geoserver\/eelis\/ows/iu);
    const cited = new Set([...(response.answer.introCitations || []), ...(response.answer.parts || []).flatMap((part) => part.citations)]);
    assert.ok(response.sources.some((source) => source.url === GEOSERVER_PAGE && cited.has(source.citation)));
  });
}

for (const [query, expectsSteps] of [
  ["Mis URL tuleb sisestada, kui lisan Metsaregistri WFS teenuse?", false],
  ["Mis URL tuleb sisestada ja kuidas lisan Metsaregistri WFS teenuse?", true],
]) {
  test(`address question ${expectsSteps ? "with explicit steps" : "with a setup clause"} has the requested scope`, async () => {
    const items = ranking(query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
    });
    assert.ok(answerText(response).includes(FOREST_WFS));
    const source = response.sources.find((item) => item.url === GEOSERVER_PAGE);
    assert.ok(source);
    if (expectsSteps) {
      assert.match(answerText(response), /\bvali\w*[^.!?\n]*\bkih[ti]\w*/iu);
      assert.ok(source.evidenceExcerpt.includes(LAYER_SELECTION));
    } else {
      assert.deepEqual(response.answer.parts, []);
      assert.equal(source.evidenceExcerpt, FOREST_PASSAGE);
    }
  });
}

for (const hasLayerStep of [false, true]) {
  test(`grounded model wording is kept ${hasLayerStep ? "without duplicating a complete guide" : "with its missing layer step added"}`, async () => {
    const query = "Kuidas kasutada metsaregistri WFS teenust kaarditarkvaras?";
    const items = ranking(query);
    const connection = "Sisesta serveriaadress ühenduse seadetesse (GIS tarkvaras).";
    const layers = "Märgi loetelus sobivad kihid.";
    const intro = `${FOREST_PASSAGE}. ${connection}${hasLayerStep ? ` ${layers}` : ""}`;
    let validation;
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async (_query, draft, options) => {
        validation = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, options.evidencePack);
        return { ...validation, attempt: { status: validation.answer ? "accepted" : "degraded" } };
      },
    });
    assert.ok(validation?.answer, validation?.rejectionDetail || "expected grounded model output");
    assert.equal(response.answer.intro, intro);
    if (hasLayerStep) {
      assert.deepEqual(response.answer.parts, []);
    } else {
      const addition = response.answer.parts.map((part) => part.text).join(" ");
      assert.match(addition, /\bvali\w*[^.!?\n]*\bkih[ti]\w*/iu);
      assert.doesNotMatch(addition, /sisesta/iu);
    }
  });
}

test("a WMS request does not receive WFS instructions", async () => {
  const query = "Kuidas kasutada metsaregistri WMS teenust GISis?";
  const items = ranking(query);
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
  });
  assert.doesNotMatch(answerText(response), /WFS\s+ühend/iu);
});

test("a mixed request keeps both the download route and the forest WFS", async () => {
  const query = "Kuidas saan metsaregistri kihid failina ning WFS teenusena?";
  const items = ranking(query);
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
  });
  const text = answerText(response);
  assert.match(text, /alla laadida/iu);
  assert.match(text, /Andmed ja kaart/iu);
  assert.match(text, /metsaregis/iu);
  assert.match(text, /\/geoserver\/metsaregister\/ows/iu);
  assert.doesNotMatch(text, /\/geoserver\/eelis\/ows/iu);
  const cited = new Set([...(response.answer.introCitations || []), ...(response.answer.parts || []).flatMap((part) => part.citations)]);
  assert.ok(response.sources.some((source) => source.url === GEOSERVER_PAGE && cited.has(source.citation)));
});

for (const query of [
  "Kust saan metsaregistri andmed GeoJSONina?",
  "Kus saab metsaregistri andmeid kaardil vaadata?",
  "Kuidas vaadata metsaregistri kaarti ja kasutada selle WFS teenust?",
]) {
  test(`a map or file format question shows the map route without a model: ${query}`, async () => {
    const items = ranking(query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { total: items.length, items },
      useCache: false,
      deadlineAt: Date.now() + 15_000,
      recordSearch: async () => {},
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
    });
    const text = answerText(response);
    assert.match(text, /andmed ja kaart/iu);
    assert.match(text, /metsaregis/iu);
    if (/geojson/iu.test(query)) assert.match(text, /geojson/iu);
    if (/wfs/iu.test(query)) assert.match(text, /\/geoserver\/metsaregister\/ows/iu);
    assert.doesNotMatch(text, /\/geoserver\/eelis\/ows/iu);
    const cited = new Set([...(response.answer.introCitations || []), ...(response.answer.parts || []).flatMap((part) => part.citations)]);
    assert.ok(response.sources.some((source) => source.url === GEOSERVER_PAGE && cited.has(source.citation)));
  });
}

test("the reviewed shared page retains distinct EELIS and forest service evidence", async () => {
  const source = {
    ...officialServiceCatalogueDocuments().find((document) => document.id === "official-geoserver"),
    citation: 1,
  };
  const forestQuery = "Kuidas kasutada metsaregistri WFS teenust?";
  const plan = selectAnswerEvidence(forestQuery, [source]);
  const forestPack = buildEvidencePack({ sources: [source], query: forestQuery, plan });
  assert.equal(forestPack.complete, true);
  assert.doesNotMatch(forestPack.entries[0].content, /\/geoserver\/eelis\/ows/iu);

  const bothQuery = "EELISe ja metsaregistri WFS teenused";
  const bothPack = buildEvidencePack({ sources: [source], query: bothQuery });
  assert.match(bothPack.entries[0].content, /EELISe andmeid saab kasutada WMS\/WFS[^.]*gsavalik\.envir\.ee\/geoserver\/eelis\/ows/iu);
  assert.match(bothPack.entries[0].content, /Metsaregistri andmeid saab kasutada WMS\/WFS[^.]*gsavalik\.envir\.ee\/geoserver\/metsaregister\/ows/iu);

  const query = "EELISe WFS teenus";
  const items = rankPublicSearchCandidates(query, [source], { intentDocuments: [source] });
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
  });
  const text = answerText(response);
  assert.match(text, /eelis/iu);
  assert.match(text, /\/geoserver\/eelis\/ows/iu);
  const cited = new Set([...(response.answer.introCitations || []), ...(response.answer.parts || []).flatMap((part) => part.citations)]);
  assert.ok(response.sources.some((item) => item.url === GEOSERVER_PAGE && cited.has(item.citation)));
});

test("a model can use the forest WFS passage without inheriting the EELIS example", async () => {
  const query = "Kuidas kasutada metsaregistri WFS ruumiandmete teenust?";
  const items = ranking(query);
  let validation;
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: items.length, items },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async (_query, draft, options) => {
      validation = validateGroundedAnswer({
        intro: FOREST_PASSAGE,
        intro_citations: [1],
        parts: [],
      }, draft, query, options.evidencePack);
      return { ...validation, attempt: { status: validation.answer ? "accepted" : "degraded" } };
    },
  });
  assert.ok(validation?.answer, validation?.rejectionDetail || "the grounded model answer must be accepted");
  assert.match(answerText(response), /metsaregis/iu);
  assert.match(answerText(response), /\/geoserver\/metsaregister\/ows/iu);
  assert.doesNotMatch(answerText(response), /\/geoserver\/eelis\/ows/iu);
});

test("dataset subject checks reject switched endpoints without blocking EELIS queries", () => {
  const forest = "Kuidas ühendada metsaregistri WFS kaarditarkvaraga?";
  assert.equal(answersAskedConcept(forest, `Metsaregistri WFS aadress on ${EELIS_WFS}`), false);
  assert.equal(answersAskedConcept(forest, `Metsaregistri WFS aadress on ${FOREST_WFS}`), true);
  const eelis = "Kuidas ühendada EELISe WFS kaarditarkvaraga?";
  assert.equal(answersAskedConcept(eelis, `EELISe WFS aadress on ${EELIS_WFS}`), true);
  const both = "Kuidas ühendada EELISe ja metsaregistri WFS kaarditarkvaraga?";
  assert.equal(answersAskedConcept(both, `EELISe WFS on ${EELIS_WFS} ja metsaregistri WFS on ${FOREST_WFS}`), true);
  assert.notEqual(forestEvidenceIntent(both)?.kind, "forest-register-distribution");
});

test("a withheld publisher page does not become answer evidence", async () => {
  const query = "Kuidas lisada metsaregistri WFS QGISi?";
  const source = { ...corpusGeoServer({ html: '<main><p>Allikas</p></main><meta name="robots" content="nosnippet">' }), id: "official-geoserver" };
  const response = await searchEnvironmentLive(query, {
    searchResults: { total: 1, items: [source] },
    useCache: false,
    deadlineAt: Date.now() + 15_000,
    recordSearch: async () => {},
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded" } }),
  });
  assert.doesNotMatch(answerText(response), /gsavalik\.envir\.ee\/geoserver\/(?:metsaregister|eelis)/iu);
});
