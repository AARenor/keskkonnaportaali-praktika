import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { createPortalDraft, searchEnvironmentLive, shouldGenerateGroundedAnswer } from "../server/pipeline.mjs";
import { evidenceDocumentsFromListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const now = Date.now();
const positive = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
const distractor = reviewedEuForestGuideDocuments().find(({ id }) => id === "eu-forest-guide-page-28");
const witness = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";
const question = "Metsas nägin kõdunevaid tüvesid. Miks on lagupuit metsaökosüsteemis tähtis?";
const roleQuestion = "Millist rolli täidab lagupuit metsaökosüsteemis?";

function observedArticle(id, articleUrl, content, { directive = "max-snippet:700" } = {}) {
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(now - 1000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: articleUrl,
    finalUrl: articleUrl,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: "https://rmk.ee", checkedAt: observedAt },
    html: `<meta name="robots" content="${directive}">`,
    headerInstances: [],
  });
  return {
    id,
    url: articleUrl,
    title: "Lagupuit metsaökosüsteemis",
    content,
    sourceTier: "official",
    retrieval: "approved-page-hydration",
    evidencePolicy: "versioned",
    freshness: { maxAgeMs: 24 * 60 * 60_000 },
    _answerEvidenceEligible: true,
    _evidenceVersion: hash,
    _evidenceStatusAt: observedAt,
    _contentHash: hash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
}

const unreviewed = observedArticle("unreviewed-rmk", "https://rmk.ee/katse-tehnilise-loaga", witness);
const spuriousBody = { ...positive, content: "Lagupuit on tähtis, sest see kaitseb kõigi puude eest." };

function pack(query, documents) {
  return buildEvidencePack({
    query,
    now,
    sources: documents.map((document, index) => ({ ...document, citation: index + 1 })),
  });
}

test("the licensed passage outranks a topically titled mention and supplies the actual relation", () => {
  const ranked = rankPublicSearchCandidates(question, [unreviewed, distractor, positive], { now });
  assert.equal(ranked[0]?.url, positive.url);
  const evidence = evidenceDocumentsFromListing({ items: ranked.slice(0, 3) }, { query: question, now });
  assert.deepEqual(evidence.map((document) => document.url), [positive.url]);
  assert.deepEqual(pack(question, ranked).entries.map(({ content }) => content), [witness]);
});

test("voluntary guidance stays discoverable without taking priority in a national forest overview", () => {
  const overview = {
    ...observedArticle("ordinary-overview", "https://rmk.ee/katse-metsast", "Metsa ülevaade sisaldab ametlikku metsateavet."),
    title: "Metsa ülevaade",
    evidencePolicy: "route-only",
    _answerEvidenceEligible: false,
  };
  const ranked = rankPublicSearchCandidates("metsa ülevaade", [overview, positive], { now });
  assert.deepEqual(ranked.map(({ id }) => id), [overview.id, positive.id]);
});

test("short text about the topic is not enough without an applicable reviewed passage", () => {
  const evidence = evidenceDocumentsFromListing({ items: [unreviewed, spuriousBody, distractor, positive] }, { query: question, now });
  assert.deepEqual(evidence.map((document) => document.url), [positive.url]);
});

test("the witnessed role supplies a cited answer when generation is unavailable", async () => {
  const ranked = rankPublicSearchCandidates(roleQuestion, reviewedEuForestGuideDocuments(), { now });
  const draft = await createPortalDraft(roleQuestion, {
    searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
    deadlineAt: Date.now() + 250,
  });
  assert.equal(draft.evidence.sourceEvidencePack.complete, true);
  assert.equal(shouldGenerateGroundedAnswer(draft), true);
  assert.deepEqual(draft.evidence.sourceEvidencePack.entries.map(({ content }) => content), [witness]);
  let delivered;
  const response = await searchEnvironmentLive(roleQuestion, {
    searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
    useCache: false,
    generateAnswer: async () => ({
      answer: null,
      acceptedClaims: [],
      attempt: { provider: "offline-disabled", status: "degraded", reason: "disabled" },
    }),
    recordSearch: async (run) => { delivered = run; },
  });
  assert.equal(response.answer.eyebrow, "Allikapõhine vastus");
  assert.equal(response.answer.intro, witness);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources.find(({ citation }) => citation === 1)?.url, positive.url);
  assert.equal(delivered?.answerProvider, "deterministic-current-evidence");
});

test("everyday decomposing wood wording retains the cited passage in the reader", async () => {
  const query = "Miks on lagunev puit metsaökosüsteemis kasulik?";
  const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments(), { now }).slice(0, 36);
  const guide = ranked.find((document) => document.id === "eu-forest-guide-page-26");
  assert.ok(guide);
  const evidence = evidenceDocumentsFromListing({ items: ranked }, { query, now });
  assert.ok(evidence.some((document) => document.id === guide.id));
  const response = await searchEnvironmentLive(query, {
    searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
    useCache: false,
    generateAnswer: async () => ({
      answer: null,
      acceptedClaims: [],
      attempt: { provider: "offline-disabled", status: "degraded", reason: "disabled" },
    }),
    recordSearch: async () => {},
  });
  assert.equal(response.answer.intro, witness);
  assert.equal(response.sources.find(({ citation }) => response.answer.introCitations.includes(citation))?.url, guide.url);
});

test("broader dead wood questions receive a cited partial answer without generalizing", async () => {
  for (const query of [
    "Miks on surnud puud metsas kasulikud?",
    "Miks on surnud puit metsas tähtis?",
  ]) {
    const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments(), { now }).slice(0, 36);
    const response = await searchEnvironmentLive(query, {
      searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
      useCache: false,
      generateAnswer: async () => { throw new Error("A narrower source cannot authorize a broader model answer"); },
      recordSearch: async () => {},
    });
    assert.equal(response.answer.eyebrow, "Osaline vastus", query);
    assert.equal(response.answer.intro, witness, query);
    assert.equal(response.sources.find(({ citation }) => response.answer.introCitations.includes(citation))?.url, positive.url, query);
    assert.ok(response.clarification, query);
  }
});

test("broader question cannot use a changed or unreviewed passage as a partial witness", () => {
  const query = "Miks on surnud puud metsas kasulikud?";
  assert.deepEqual(evidenceDocumentsFromListing({ items: [spuriousBody, unreviewed] }, { query, now }), []);
});

test("decomposing wood aliases do not erase living, negative, local or legal qualifiers", async () => {
  for (const query of [
    "Miks on elav puit metsaökosüsteemis kasulik?",
    "Miks ei ole kõdunev puit metsaökosüsteemis kasulik?",
    "Miks on kõdunev puit Saaremaal metsaökosüsteemis kasulik?",
    "Miks oli kõdunev puit 2024 aastal metsaökosüsteemis kasulik?",
    "Kas seadus nõuab kõduneva puidu säilitamist metsas?",
    "Miks on kõik surnud puud metsas kasulikud?",
    "Miks on kogu surnud puit metsas tähtis?",
    "Miks on iga surnud puu metsas kasulik?",
    "Miks ei ole surnud puud metsas kasulikud?",
    "Miks on surnud puud Saaremaal metsas kasulikud?",
    "Kas surnud puid tuleb seaduse järgi metsa jätta?",
    "Kas surnud puid tohib metsas eemaldada?",
  ]) {
    const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments(), { now }).slice(0, 36);
    assert.ok(!evidenceDocumentsFromListing({ items: ranked }, { query, now })
      .some((document) => document.id === positive.id), query);
    const response = await searchEnvironmentLive(query, {
      searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
      useCache: false,
      generateAnswer: async () => ({
        answer: null,
        acceptedClaims: [],
        attempt: { provider: "offline-disabled", status: "degraded", reason: "disabled" },
      }),
      recordSearch: async () => {},
    });
    assert.ok(!response.sources.some((source) => source.url === positive.url
      && response.answer.introCitations?.includes(source.citation)), query);
  }
});

test("the checked fallback does not suppress a supported model result", async () => {
  const intro = "Lagupuit täidab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika.";
  const ranked = rankPublicSearchCandidates(roleQuestion, reviewedEuForestGuideDocuments(), { now });
  let delivered;
  let attempts = 0;
  const response = await searchEnvironmentLive(roleQuestion, {
    searchResults: { items: ranked, evidenceCandidates: ranked, total: ranked.length },
    useCache: false,
    generateAnswer: async (query, draft, { evidencePack }) => {
      attempts += 1;
      assert.equal(evidencePack.bindings[1].version, positive._evidenceVersion);
      const validated = validateGroundedAnswer({ intro, intro_citations: [1], parts: [] }, draft, query, evidencePack);
      assert.equal(validated.acceptedClaims.length, 1, validated.rejectionDetail?.split(" | ")[0]);
      return { ...validated, attempt: { provider: "offline-supported-fixture", status: "ready", reason: "none" } };
    },
    recordSearch: async (run) => { delivered = run; },
  });
  assert.equal(attempts, 1);
  assert.equal(response.answer.eyebrow, "AI koondvastus");
  assert.equal(response.answer.intro, intro);
  assert.deepEqual(response.answer.introCitations, [1]);
  assert.equal(response.sources.find(({ citation }) => citation === 1)?.url, positive.url);
  assert.equal(delivered?.answerProvider, "offline-supported-fixture");
});

test("the guidance passage cannot answer a different topic or a local question", () => {
  for (const query of [
    "Miks on elusad tüved metsaökosüsteemis tähtsad?",
    "Miks on lagupuit Kääpa maastikukaitsealal tähtis?",
    "Miks oli lagupuit metsaökosüsteemis 2024. aastal tähtis?",
  ]) assert.equal(pack(query, [positive]).entries.some((entry) => entry.content.includes(witness)), false, query);
});

test("qualitative voluntary guidance does not answer a legal or local count question", async () => {
  for (const query of [
    "Kas ma pean sellel kaitsealal seaduse järgi lagupuitu metsa jätma?",
    "Mitu lagupuidutüve peab Saaremaal metsa jätma?",
  ]) {
    const draft = await createPortalDraft(query, {
      searchResults: { items: [positive], evidenceCandidates: [positive], total: 1 },
      deadlineAt: Date.now() + 250,
    });
    assert.equal(shouldGenerateGroundedAnswer(draft), false, query);
    assert.deepEqual(draft.answer?.introCitations, [], query);
  }
});

test("expiry, denied use or unreviewed technical access cannot grant evidence", () => {
  const stale = { ...positive, _evidenceStatusAt: new Date(now - 400 * 24 * 60 * 60_000).toISOString() };
  const withheld = observedArticle("withheld", "https://rmk.ee/katse-tsitaadita", witness, { directive: "nosnippet" });
  const tooShort = observedArticle("too-short", "https://rmk.ee/katse-lyhikatkend", witness, { directive: "max-snippet:30" });
  for (const document of [stale, withheld, tooShort, unreviewed, spuriousBody]) {
    assert.deepEqual(pack(question, [document]).entries, [], document.id);
  }
});
