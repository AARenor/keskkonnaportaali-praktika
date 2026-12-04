import assert from "node:assert/strict";
import test from "node:test";
import { createPortalDraft, searchEnvironmentLive, shouldGenerateGroundedAnswer } from "../server/pipeline.mjs";
import { assertAnswerAddressesQuery, validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { extractAnswersQuery } from "../server/answer_coverage.mjs";
import { minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";

const registry = officialServiceCatalogueDocuments().find((source) => source.id === "metsaregister");
const registryFacts = "Metsaregister sisaldab metsainventeerimise, metsateatiste, metsauuenduse, metsakaitseekspertiiside ja välitööde andmeid.";
const registryNavigation = "Metsaregistri andmeid saab Metsaportaalis vaadata või kasutada GeoServeri kaudu WMS/WFS teenuseid.";

function listing(sources) {
  return {
    total: sources.length,
    totalRelation: "eq",
    page: 1,
    pageSize: 12,
    items: sources,
    evidenceCandidates: sources,
    appliedFilters: { source: "all", category: "", year: null, sort: "relevance" },
  };
}

async function runWithProposal(query, sources, intro) {
  let called = false;
  let verdict;
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing(sources),
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async (modelQuery, draft, { evidencePack }) => {
      called = true;
      verdict = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
      return {
        ...verdict,
        attempt: {
          provider: "offline-fixture",
          status: verdict.answer ? "ready" : "degraded",
          reason: verdict.rejectionReason || "none",
          detail: verdict.rejectionDetail,
        },
      };
    },
  });
  return { response, called, verdict };
}

test("a visible source can answer a naturally phrased question about its contents", async () => {
  const { response, called, verdict } = await runWithProposal(
    "Milliseid andmeid sisaldab metsaregister?",
    [registry],
    registryFacts,
  );
  assert.equal(called, true, "question wording must not prevent a model attempt on a relevant passage");
  assert.equal(verdict?.answer?.intro, registryFacts, verdict?.rejectionDetail);
  assert.equal(response.answer.intro, registryFacts);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources[0].url, registry.url);
});

test("a causal use of the modal can reach independently grounded forest evidence", async () => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "forest-condition-review");
  const text = "Metsa juurdekasv on viimastel aastatel vähenenud nii Eestis kui mujal Põhja-Euroopas, mis on tõenäoliselt tingitud põudadest ja teistest kliimamuutustega võimendunud teguritest, aga ka metsade liigilise ja vanuselise struktuuri muutumisest.";
  const { response, called, verdict } = await runWithProposal(
    "Mis võib põhjustada metsa juurdekasvu vähenemist?",
    [source],
    text,
  );
  assert.equal(called, true);
  assert.equal(verdict?.answer?.intro, text, verdict?.rejectionDetail);
  assert.equal(response.answer.intro, text);
  assert.deepEqual(response.answer.introCitations, [1]);
});

test("a causal-source passage cannot establish legal permission to light a fire", async () => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "forest-condition-review");
  const { response, verdict } = await runWithProposal(
    "Kas metsas võib lõket teha?",
    [source],
    "Metsas võib lõket teha.",
  );
  assert.equal(verdict?.answer ?? null, null);
  assert.notEqual(response.answer.intro, "Metsas võib lõket teha.");
});

test("a registry definition is not a list of the requested data", async () => {
  const { response, called, verdict } = await runWithProposal(
    "Milliseid andmeid sisaldab metsaregister?",
    [registry],
    "Metsaregister on Eesti riiklik andmekogu.",
  );
  assert.equal(called, true);
  assert.equal(verdict?.answer, null);
  assert.equal(response.answer.eyebrow, "Vastust ei leitud");
});

test("a why-question accepts a complete source cause, not a restatement of the effect", () => {
  const query = "Miks on metsa juurdekasv viimastel aastatel vähenenud?";
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "forest-condition-review");
  const cause = source.content.split("\n").find((sentence) => sentence.startsWith("Metsa juurdekasv on viimastel"));
  assert.equal(extractAnswersQuery(query, cause), true);
  assert.equal(extractAnswersQuery(query, "Metsa juurdekasv on viimastel aastatel vähenenud."), false);
});

test("an unsupported provider answer cannot replace a checked source answer", async () => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "forest-condition-review");
  const query = "Miks on metsa juurdekasv viimastel aastatel vähenenud?";
  const options = {
    searchResults: listing([source]),
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
  };
  const baseline = await searchEnvironmentLive(query, {
    ...options,
    deadlineAt: Date.now() + 6_500,
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  assert.match(baseline.answer.intro, /tõenäoliselt tingitud põudadest/u);
  const rejected = await searchEnvironmentLive(query, {
    ...options,
    deadlineAt: Date.now() + 6_500,
    generateAnswer: async () => ({
      answer: { eyebrow: "AI koondvastus", title: query, intro: "Metsa juurdekasv kasvas 9999 protsenti.", introCitations: [1], parts: [], note: "" },
      acceptedClaims: [],
      attempt: { status: "ready", reason: "none" },
    }),
  });
  assert.equal(rejected.answer.intro, baseline.answer.intro);
  assert.deepEqual(rejected.answer.introCitations, baseline.answer.introCitations);
  assert.doesNotMatch(JSON.stringify(rejected.answer), /9999/u);
});

test("a volunteered owner narrative is absent from the model query and history", async () => {
  const query = "Sain metsatüki päranduseks. Milliseid andmeid sisaldab metsaregister?";
  const safeQuery = minimizePublicProviderQuery(query);
  let observed;
  let persisted = false;
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing([registry]),
    recordSearch: async () => { persisted = true; return { status: "disabled" }; },
    readCache: async () => { persisted = true; return null; },
    generateAnswer: async (modelQuery, draft, { evidencePack, retrievalQuery }) => {
      observed = { modelQuery, retrievalQuery, draftQuery: draft.query };
      const verdict = validateGroundedAnswer({ intro: registryFacts, intro_citations: [1], parts: [] }, draft, modelQuery, evidencePack);
      return { ...verdict, attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" } };
    },
  });
  assert.ok(safeQuery);
  assert.deepEqual(observed, { modelQuery: safeQuery, retrievalQuery: safeQuery, draftQuery: safeQuery });
  assert.equal(persisted, false);
  assert.equal(response.query, query);
});

test("an anchored validity period answers an expiry question without inventing a date", async () => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "metsainfo-hetkeseis");
  const query = "Millal aeguvad metsainventeerimisandmed?";
  const text = "Inventeerimisandmed kehtivad kümme aastat alates nende kandmisest metsaregistrisse.";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now() + 6_500, searchResults: listing([source]) });
  const verdict = validateGroundedAnswer(
    { intro: text, intro_citations: [1], parts: [] },
    draft,
    query,
    draft.evidence.sourceEvidencePack,
  );
  assert.equal(verdict.answer?.intro, text, verdict.rejectionDetail);
  assert.throws(() => assertAnswerAddressesQuery(
    "Inventeerimisandmed kehtivad alates 2024. aastast.",
    query,
  ), /does not answer the requested intent/u);
  const unsupported = validateGroundedAnswer(
    { intro: "Inventeerimisandmed kehtivad 20 aastat alates nende kandmisest metsaregistrisse.", intro_citations: [1], parts: [] },
    draft,
    query,
    draft.evidence.sourceEvidencePack,
  );
  assert.equal(unsupported.answer, null);
});

test("an independently grounded answer labels the unanswered second question", async () => {
  const query = "Kuidas metsaregistri andmeid vaadata ja kuidas andmeid parandada?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now() + 6_500, searchResults: listing([registry]) });
  const verdict = validateGroundedAnswer(
    { intro: registryNavigation, intro_citations: [1], parts: [] },
    draft,
    query,
    draft.evidence.sourceEvidencePack,
  );
  assert.equal(verdict.answer?.intro, registryNavigation, verdict.rejectionDetail);
  assert.match(verdict.answer.note, /lahtiseks.*nr 2/u);
});

test("a cited factual part survives an uncited unsupported introduction", () => {
  const second = officialServiceCatalogueDocuments().find((source) => source.id === "forest-register-workflow");
  const sources = [{ ...registry, citation: 1 }, { ...second, citation: 2 }];
  const query = "Milliseid andmeid sisaldab metsaregister?";
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const verdict = validateGroundedAnswer({
    intro: "Metsaregistri andmed aeguvad 2099. aastal.",
    intro_citations: [],
    parts: [{ text: registryFacts, citations: [1] }],
  }, draft, query, pack);
  assert.equal(verdict.answer?.intro, registryFacts, verdict.rejectionDetail);
  assert.deepEqual(verdict.answer.introCitations, [1]);
  assert.equal(verdict.acceptedClaims.length, 1);
  assert.doesNotMatch(JSON.stringify(verdict.answer), /2099/u);
});

test("a grounded sentence can survive another unsupported sentence in the lead", () => {
  const sources = [{ ...registry, citation: 1 }];
  const query = "Milliseid andmeid sisaldab metsaregister?";
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const verdict = validateGroundedAnswer({
    intro: `Metsaregistri andmed aeguvad 2099. aastal. ${registryFacts}`,
    intro_citations: [1],
    parts: [],
  }, draft, query, pack);
  assert.equal(verdict.answer?.intro, registryFacts, verdict.rejectionDetail);
  assert.deepEqual(verdict.answer.introCitations, [1]);
  assert.equal(verdict.acceptedClaims.length, 1);
  assert.doesNotMatch(JSON.stringify(verdict.answer), /2099/u);
});

test("an unsupported lead and unsupported part cannot produce an answer", () => {
  const second = officialServiceCatalogueDocuments().find((source) => source.id === "forest-register-workflow");
  const sources = [{ ...registry, citation: 1 }, { ...second, citation: 2 }];
  const query = "Milliseid andmeid sisaldab metsaregister?";
  const draft = { query, sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  const verdict = validateGroundedAnswer({
    intro: "Metsaregistri andmed aeguvad 2099. aastal.",
    intro_citations: [],
    parts: [{ text: "Metsaregister sisaldab küttepuude homseid hindu.", citations: [1] }],
  }, draft, query, pack);
  assert.equal(verdict.answer, null);
  assert.deepEqual(verdict.acceptedClaims, []);
});

test("a registry link is a cited partial, not an invented parcel lookup or missing-data remedy", async () => {
  const sources = ["official-geoserver", "metsainfo-hetkeseis", "metsaregister"].map((id) => (
    officialServiceCatalogueDocuments().find((source) => source.id === id)
  ));
  const query = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing(sources),
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.equal(response.answer.intro, registryNavigation);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.deepEqual(response.answer.parts, []);
  assert.equal(response.answer.note, "");
  assert.equal(response.sources.length, 1);
  assert.equal(response.sources[0].id, "metsaregister");
  assert.equal(response.sources[0].url, registry.url);
  assert.equal(response.sources[0].evidenceExcerpt, registryNavigation);
  assert.match(response.clarification, /kuidas registris konkreetset maaüksust otsida/u);
  assert.match(response.clarification, /kellelt puuduva inventuuri tegemist tellida/u);
});

test("a route-only item cannot become model evidence", async () => {
  const item = officialServiceCatalogueDocuments().find((source) => source.id === "forest-overview");
  const query = "Milliseid üraskikahjustuse tunnuseid metsas näeb?";
  const draft = await createPortalDraft(query, { deadlineAt: Date.now() + 6_500, searchResults: listing([item]) });
  assert.equal(shouldGenerateGroundedAnswer(draft), false);
  const { response, called } = await runWithProposal(query, [item], "Ürask kahjustab metsa.");
  assert.equal(called, false);
  assert.deepEqual(response.answer.introCitations || [], []);
  assert.deepEqual(response.answer.parts || [], []);
  assert.doesNotMatch(response.answer.intro, /Ürask kahjustab metsa/u);
});
