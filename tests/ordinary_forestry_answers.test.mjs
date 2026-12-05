import assert from "node:assert/strict";
import test from "node:test";
import { createPortalDraft, searchEnvironmentLive, shouldGenerateGroundedAnswer } from "../server/pipeline.mjs";
import { assertAnswerAddressesQuery, validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { extractAnswersQuery } from "../server/answer_coverage.mjs";
import { minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";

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
    // Leave room for cold draft preparation before the model gate on slow runners.
    deadlineAt: Date.now() + 30_000,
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

test("a sourced qualitative comparison cannot reverse its condition or change its outcome", async (t) => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "forest-condition-review");
  const query = "Mida näitab metsa ökoloogiline seisund?";
  const passage = "Ökoloogiline seisund näitab antud lähenemise puhul looduslikkuse gradienti – mida parem seisund, seda kõrgem looduslikkus, mis samas ei pruugi tähendada puistu kõrget majanduslikku väärtust.";
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const paraphrase = "Selle lähenemise puhul näitab metsa ökoloogiline seisund puistu looduslikkust.";
  const supported = await runWithProposal(query, [source], paraphrase);
  assert.equal(supported.called, true);
  assert.equal(supported.verdict.answer?.intro, paraphrase, supported.verdict.rejectionDetail);
  assert.equal(supported.response.answer.intro, paraphrase);
  assert.deepEqual(supported.response.answer.introCitations, [1]);
  assert.ok(supported.response.sources[0].evidenceExcerpt.includes(passage));
  const copied = await runWithProposal(query, [source], passage);
  assert.equal(copied.called, true);
  assert.equal(copied.verdict.answer?.intro, passage);
  assert.equal(copied.response.answer.intro, passage);
  assert.notEqual(copied.response.answer.eyebrow, "AI koondvastus");

  for (const proposed of [
    "Mida halvem on metsa ökoloogiline seisund, seda looduslikum on puistu.",
    "Metsa parem ökoloogiline seisund tähendab majanduslikult väärtuslikumat puistut.",
    "Kui metsa ökoloogiline seisund on parem, on puistud majanduslikult väärtuslikumad.",
    "Ökoloogiline seisund näitab antud lähenemise puhul looduslikkuse gradienti – mida parem seisund, seda kõrgem looduslikkus, mis samas tähendab puistu kõrget majanduslikku väärtust.",
  ]) {
    const rejected = await runWithProposal(query, [source], proposed);
    assert.equal(rejected.called, true);
    assert.equal(rejected.verdict.answer, null, proposed);
    assert.deepEqual(rejected.verdict.acceptedClaims, []);
    assert.equal(rejected.verdict.rejectionReason, "local-rejected");
    assert.equal(rejected.response.answer.intro, passage);
    assert.deepEqual(rejected.response.answer.introCitations, [1]);
    assert.notEqual(rejected.response.answer.eyebrow, "AI koondvastus");
    assert.ok(rejected.response.sources[0].evidenceExcerpt.includes(passage));
  }
});

test("a sample survey definition keeps its measured object and uses only its cited acronym", async (t) => {
  const source = officialServiceCatalogueDocuments().find((item) => item.id === "smi");
  const query = "Mis on statistiline metsainventuur?";
  const passage = "Statistiline metsainventuur (SMI; ingl National Forest Inventory, NFI) on valikuuring, mille raames mõõdetakse üleriigiliselt proovitükke.";
  const fullName = "Statistiline metsainventuur on valikuuring, mille käigus mõõdetakse üleriigiliselt proovitükke.";
  const acronym = "SMI on valikuuring, mille raames mõõdetakse üleriigiliselt proovitükke.";
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  for (const proposed of [fullName, acronym]) {
    const { response, called, verdict } = await runWithProposal(query, [source], proposed);
    assert.equal(called, true);
    assert.equal(verdict.answer?.intro, proposed, verdict.rejectionDetail);
    assert.equal(response.answer.intro, proposed);
    assert.deepEqual(response.answer.introCitations, [1]);
    assert.ok(response.sources[0].evidenceExcerpt.includes(passage));
  }

  for (const proposed of [
    "Statistiline metsainventuur on valikuuring, mille käigus mõõdetakse üleriigiliselt kõiki puid.",
    "Statistiline metsainventuur on valikuuring, mille käigus mõõdetakse üleriigiliselt kõiki proovitükke.",
    "Statistiline metsainventuur on valikuuring, mille käigus mõõdetakse üleriigiliselt metsaeraldisi.",
    "Statistiline metsainventuur on valikuuring, mille käigus mõõdab RMK üleriigiliselt proovitükke.",
  ]) {
    const { response, called, verdict } = await runWithProposal(query, [source], proposed);
    assert.equal(called, true);
    assert.equal(verdict.answer, null, proposed);
    assert.deepEqual(verdict.acceptedClaims, []);
    assert.equal(response.answer.intro, passage);
    assert.notEqual(response.answer.eyebrow, "AI koondvastus");
    assert.deepEqual(response.answer.introCitations, [1]);
  }
});

test("sampling and census claims keep the cited actor, object and population in the same clause", () => {
  const query = "Metsaseire";
  const sampled = "Keskkonnaagentuur loendab metsaseire valikuuringus valitud linde.";
  const census = "Keskkonnaagentuur loendab metsaseire käigus kõiki pesitsevaid linde.";
  const candidate = (intro, evidence) => {
    const sources = evidence.map((content, index) => ({
      citation: index + 1,
      title: "Metsaseire metoodika",
      url: `https://keskkonnaagentuur.ee/metsaseire-fixture-${index}`,
      content,
      evidencePolicy: "claim-specific",
      _answerEvidenceEligible: true,
    }));
    return validateGroundedAnswer({
      intro, intro_citations: sources.map((source) => source.citation), parts: [],
    }, { sources, answer: { title: query, intro: "", introCitations: [], parts: [] } }, query, buildEvidencePack({ sources, query }));
  };
  assert.notEqual(candidate("Keskkonnaagentuur loendab valikuuringus valitud linde metsaseire käigus.", [sampled]).answer, null);
  assert.notEqual(candidate("Metsaseire käigus loendab Keskkonnaagentuur kõiki pesitsevaid linde.", [census]).answer, null);
  for (const intro of [
    "Keskkonnaagentuur loendab metsaseire valikuuringus kõiki pesitsevaid linde.",
    "Keskkonnaagentuur loendab metsaseire valikuuringus linde.",
    "Keskkonnaagentuur loendab metsaseire valikuuringus valitud loomi.",
    "Keskkonnaagentuur loendab metsaseire käigus kõiki linde.",
    "Kõiki linde loendatakse metsaseires.",
    "Metsaomanikud loendavad metsaseire valikuuringus valitud linde.",
    "Keskkonnaamet loendab metsaseire valikuuringus valitud linde.",
  ]) {
    const rejected = candidate(intro, [sampled, census]);
    assert.equal(rejected.answer, null, intro);
    assert.deepEqual(rejected.acceptedClaims, []);
  }
});

test("a definition gets its acronym from its own cited body only", () => {
  const query = "Mis on riiklik metsalindude seire?";
  const intro = "RMS on riiklik seireprogramm.";
  const sources = [{
    citation: 1,
    title: "Riiklik metsalindude seire (RMS)",
    url: "https://keskkonnaagentuur.ee/metsaseire-fixture",
    content: intro,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
  }, {
    citation: 2,
    title: "Metsaseire metoodika",
    url: "https://keskkonnaagentuur.ee/metsaseire-fixture-two",
    content: `Riiklik metsalindude seire (RMS) on riiklik seireprogramm. ${intro}`,
    evidencePolicy: "claim-specific",
    _answerEvidenceEligible: true,
  }];
  const draft = { sources, answer: { title: query, intro: "", introCitations: [], parts: [] } };
  const pack = buildEvidencePack({ sources, query });
  assert.equal(pack.entries.length, 2);
  assert.match(pack.entries[1].content, /Riiklik metsalindude seire \(RMS\)/u);
  const supplied = { intro, intro_citations: [1], parts: [] };
  const rejected = validateGroundedAnswer(supplied, draft, query, pack);
  assert.equal(rejected.answer, null);
  assert.deepEqual(rejected.acceptedClaims, []);
  const supported = validateGroundedAnswer({ ...supplied, intro_citations: [2] }, draft, query, pack);
  assert.equal(supported.answer?.intro, intro, supported.rejectionDetail);
  assert.deepEqual(supported.answer?.introCitations, [2]);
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
  assert.match(response.clarification, /inventeerimisandm/iu);
  assert.doesNotMatch(response.clarification, /tell/iu);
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

test("a Europe-wide forest effect is only partial for a named Estonian county", async () => {
  const source = reviewedEuForestGuideDocuments().find((item) => item.id === "eu-forest-guide-page-30");
  const query = "Kuidas mõjutab sõraliste toitumisega seotud surve metsauuendust Harjumaal?";
  const response = await searchEnvironmentLive(query, {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing([source]),
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  assert.equal(response.answer.eyebrow, "Osaline vastus");
  assert.match(response.answer.intro, /Euroopa metsades/u);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources[0].id, source.id);
  assert.match(response.clarification, /Allikas ei kinnita, kas see kehtib ka küsitud piirkonnas/u);
  assert.doesNotMatch(response.answer.intro, /Harju/iu);

  const general = await searchEnvironmentLive("Kuidas mõjutab sõraliste toitumisega seotud surve metsauuendust?", {
    deadlineAt: Date.now() + 6_500,
    searchResults: listing([source]),
    useCache: false,
    recordSearch: async () => ({ status: "disabled" }),
    generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
  });
  assert.notEqual(general.answer.eyebrow, "Osaline vastus");
  assert.deepEqual(general.answer.introCitations, [1]);
  assert.ok(!general.clarification);
});

test("a general effect cannot fill an unsupported regional claim", async () => {
  const source = reviewedEuForestGuideDocuments().find((item) => item.id === "eu-forest-guide-page-30");
  const matching = "Kuidas mõjutab sõraliste toitumisega seotud surve metsauuendust Harjumaal?";
  for (const [query, items] of [
    [matching, []],
    [matching, [{ ...source, content: "Ülevaade käsitleb metsa uuenemist Harjumaal." }]],
    ["Kuidas mõjutavad sõralised metsamulla viljakust Harjumaal?", [source]],
    ["Kuidas mõjutab metsauuendus sõraliste toitumisega seotud survet Harjumaal?", [source]],
    ["Kui palju vähenes metsauuendus sõraliste toitumisega seotud surve tõttu Harjumaal?", [source]],
  ]) {
    const response = await searchEnvironmentLive(query, {
      deadlineAt: Date.now() + 6_500,
      searchResults: listing(items),
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
    });
    assert.deepEqual(response.answer.introCitations || [], [], query);
    assert.deepEqual(response.answer.parts || [], [], query);
  }
});
