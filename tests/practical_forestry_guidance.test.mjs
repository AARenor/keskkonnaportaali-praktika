import assert from "node:assert/strict";
import test from "node:test";
import { FOREST_LAWS, refreshForestLaws, resetForestLawsForTests } from "../server/law-texts.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { practicalForestryGuidance } from "../server/practical_forestry_guidance.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const BEETLE_QUERY = "Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima?";
const PARCEL_QUERY = "Metsandusteema: metsatükk. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
const REGISTRY = "Metsaregistri avalikus vaates saab otsida maaüksust, vaadata metsaeraldiste inventeerimisandmeid ja metsateatisi; ametkondlik vaade sisaldab menetlemiseks rohkem infot.";
const INVENTORY = "Metsa korraldamine koosneb järgmistest toimingutest (edaspidi metsakorraldustööd): 1) metsa inventeerimine; 2) metsamajanduslike tööde planeerimine.";
const METHOD = "Metsa inventeeritakse ülepinnalise takseerimisega katastri- või majandamisüksuste kaupa või statistilise valikmeetodiga.";
const LICENSE = "Isikul või riigitulundusasutusel peab olema tegevusluba metsakorraldustööde tegemiseks (edaspidi tegevusluba).";
const STORM = "Tervetes puistutes on ta vähearvukas, kuid tormi, tule või põua poolt kahjustatud metsas võib tema arvukus kasvada väga suureks.";

function guideSources() {
  return officialServiceCatalogueDocuments().filter(({ id }) => [
    "bark-beetle-guidance", "portal-et-teemad-mets-kuuse-kooreurask-3b2882", "forest-register-workflow",
  ].includes(id));
}

test("storm and fallen trunk guidance exposes exact independent witnesses and leaves spring flight timing unanswered", () => {
  const sources = guideSources();
  const result = practicalForestryGuidance(BEETLE_QUERY, sources);
  assert.deepEqual(result.claims.map(({ kind }) => kind), ["storm-beetle-risk", "fallen-spruce-check"]);
  const [risk, observation] = result.claims;
  assert.equal(risk.text, STORM);
  assert.ok(risk.witnessSpans.some((span) => span.includes("Kuuse-kooreürask (Ips typographus)")));
  assert.match(observation.text, /näripuru, mis lamaval tüvel koguneb/u);
  for (const claim of result.claims) {
    const source = sources.find((document) => document.id === claim.sourceId && document.url === claim.sourceUrl);
    assert.ok(claim.witnessSpans.every((span) => source.content.includes(span)));
  }
  assert.deepEqual(result.missing, ["värske tormikahjustusega kuuse roll sigimises", "kevadise lendluse algus"]);
  assert.equal(practicalForestryGuidance("Kuidas jälgida kooreüraski seire andmeid pärast tormi?", sources), null);
});

test("an inventory lookup is partial without active law, even when a heading and unverified copy match", () => {
  const sources = guideSources();
  const unverified = {
    ...sources.find(({ id }) => id === "forest-register-workflow"),
    id: "old-statutory-copy",
    title: "Praegu kehtiv metsa inventeerimise tegevusluba",
    content: LICENSE,
    _lawSection: true,
    _lawVersionId: "112052026020",
  };
  const result = practicalForestryGuidance(PARCEL_QUERY, [...sources, unverified]);
  assert.deepEqual(result.claims.map(({ text }) => text), [REGISTRY]);
  assert.equal(result.missing.length, 1);
  assert.match(result.missing[0], /inventeerimisandm/iu);
  assert.doesNotMatch(result.missing[0], /tell/iu);
});

test("both current law sections support an optional inventory step, not a duty", async () => {
  const now = Date.now();
  const section = (number, heading, content) => `<paragrahv id="para${number}"><kuvatavNr>§ ${number}.</kuvatavNr><paragrahvPealkiri>${heading}</paragrahvPealkiri><tavatekst>${content}</tavatekst></paragrahv>`;
  // Only the law transport is replaced. Production verifies and parses every
  // response, and the producer must recognize the resulting current records.
  const lawBody = `(2) ${INVENTORY.slice(0, -1)}; (41) ${METHOD}`;
  const xml = `<oigusakt>${section(11, "Metsa korraldamine", lawBody)}${section(12, "Metsakorraldustööde tegija loakohustus", LICENSE)}${section(13, "Inventeerimise metoodika", METHOD)}</oigusakt>`;
  const thresholds = FOREST_LAWS.map(({ minimumSections }) => minimumSections);
  FOREST_LAWS.forEach((law) => { law.minimumSections = 2; });
  try {
    assert.equal(await refreshForestLaws({ now, fetchImpl: async (target) => {
      const path = new URL(target).pathname;
      if (path.endsWith("/blob-xml")) return new Response(xml, { headers: { "content-type": "application/xml" } });
      if (path.endsWith("/redaktsioonid")) return Response.json({ kehtivRedaktsioon: path.split("/").at(-2) });
      const law = FOREST_LAWS.find(({ actId }) => path.endsWith(`/${actId}`));
      return Response.json({
        kehtivId: law.actId,
        grupiId: law.actId,
        aktiParameetrid: { pealkiri: law.title, kehtivuseAlgus: "2026-07-01" },
      });
    } }), true);
    const sources = officialServiceCatalogueDocuments().filter(({ id }) => [
      "forest-register-workflow", "law-metsaseadus-para11", "law-metsaseadus-para12", "law-metsaseadus-para13",
    ].includes(id));
    const guidance = practicalForestryGuidance(PARCEL_QUERY, sources, { now });
    assert.deepEqual(guidance.claims.map(({ text }) => text), [REGISTRY, INVENTORY, LICENSE]);
    assert.deepEqual(guidance.suggestions?.[0]?.claimKinds, ["parcel-inventory-scope", "inventory-provider-license"]);
    assert.match(guidance.suggestions[0].text, /võid[\s\S]*kaaluda[\s\S]*inventeerimi[\s\S]*tegevusloaga/iu);
    assert.doesNotMatch(guidance.suggestions[0].text, /(?:peab|tuleb)\s+.*tell/iu);
    assert.equal(guidance.missing.length, 1);
    assert.match(guidance.missing[0], /inventeerimisandm/iu);
    assert.doesNotMatch(guidance.missing[0], /tell/iu);
    const methodOnly = sources.filter(({ id }) => id !== "law-metsaseadus-para11");
    const insufficient = practicalForestryGuidance(PARCEL_QUERY, methodOnly, { now });
    assert.deepEqual(insufficient.claims.map(({ text }) => text), [REGISTRY]);
    assert.equal(insufficient.suggestions?.length || 0, 0);
    assert.equal(insufficient.missing.length, 1);
    assert.match(insufficient.missing[0], /inventeerimisandm/iu);
    assert.doesNotMatch(insufficient.missing[0], /tell/iu);
    const noLicense = sources.filter(({ id }) => id !== "law-metsaseadus-para12");
    assert.equal(practicalForestryGuidance(PARCEL_QUERY, noLicense, { now }).suggestions?.length || 0, 0);
    const mismatched = sources.map((source) => source.id === "law-metsaseadus-para12"
      ? { ...source, content: `${source.content} Muudetud ärakiri.` }
      : source);
    assert.ok(practicalForestryGuidance(PARCEL_QUERY, mismatched, { now }).missing.length);
    assert.equal(practicalForestryGuidance(PARCEL_QUERY, mismatched, { now }).suggestions?.length || 0, 0);
    assert.ok(practicalForestryGuidance(PARCEL_QUERY, sources, { now: now + 86_400_001 }).missing.length);
    assert.equal(practicalForestryGuidance(PARCEL_QUERY, sources, { now: now + 86_400_001 }).suggestions?.length || 0, 0);
    const query = "Kust leian metsatüki inventeerimisandmed ja mida teha, kui andmeid pole?";
    const action = "Kui metsa inventeerimisandmed puuduvad, telli inventuur metsakorraldustööde tegevusloaga ettevõtjalt.";
    const supplement = {
      id: "synthetic-inventory-action",
      title: "Metsainventuuri tellimise näidis",
      url: "https://keskkonnaamet.ee/naidis-metsainventuur",
      organization: "Keskkonnaamet",
      sourceTier: "official",
      retrieval: "official-service-directory",
      evidencePolicy: "claim-specific",
      _answerEvidenceEligible: true,
      content: action,
    };
    const answerWith = async (documents, generateAnswer) => searchEnvironmentLive(query, {
      deadlineAt: Date.now() + 6_000,
      searchResults: { total: documents.length, items: documents },
      recordSearch: async () => undefined,
      useCache: false,
      generateAnswer,
    });
    const baseline = await answerWith(sources, () => assert.fail("law facts do not authorize a new model claim"));
    assert.equal(baseline.answer.eyebrow, "Osaline vastus");
    assert.match(baseline.clarification, /inventeerimisandm/iu);
    assert.doesNotMatch(baseline.clarification, /tell/iu);
    assert.match(baseline.answer.note || "", /võid[\s\S]*kaaluda[\s\S]*inventeerimi[\s\S]*tegevusloaga/iu);
    const enriched = await answerWith([...sources, supplement], async (question, draft, { evidencePack }) => {
      const citation = draft.sources.find(({ id }) => id === supplement.id)?.citation;
      const result = validateGroundedAnswer({
        intro: draft.answer.intro,
        intro_citations: draft.answer.introCitations,
        parts: [...draft.answer.parts, { text: action, citations: [citation] }],
      }, draft, question, evidencePack);
      return {
        answer: result.answer,
        acceptedClaims: result.acceptedClaims,
        attempt: { provider: "synthetic-provider", status: result.answer ? "ready" : "degraded", reason: result.rejectionReason || "none", detail: result.rejectionDetail },
      };
    });
    assert.equal(enriched.answer.eyebrow, "AI koondvastus", JSON.stringify(enriched.answerAttempt));
    assert.equal(enriched.clarification, null);
    assert.ok(enriched.answer.parts.some(({ text }) => text === action));
    assert.deepEqual(enriched.sources.slice(0, 3).map(({ id }) => id), baseline.sources.map(({ id }) => id));
  } finally {
    resetForestLawsForTests();
    FOREST_LAWS.forEach((law, index) => { law.minimumSections = thresholds[index]; });
  }
});
