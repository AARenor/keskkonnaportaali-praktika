import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { composeOfficialForestryEvidenceFallback, directEvidenceExtract, cardAnswersQueryWords } from "../server/search_answer_evidence.mjs";
import { evidenceDocumentsFromListing } from "../server/retrieval_listing.mjs";
import { rankPublicSearchCandidates, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { sourceEvidenceBinding } from "../server/source-identity.mjs";
import { sourceCopyPermission } from "../server/source-registry.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

const catalogue = officialServiceCatalogueDocuments();
const method = catalogue.find(({ id }) => id === "increment-method");
const query = "Mida kasutab mudelipõhine meetod?";
const earlier = "SMI andmetel juurdekasvu hindamiseks pakub 2025. aasta metoodikaaruanne välja kaks viisi: mudelipõhise meetodi ja mitmese imputeerimise.";
const answer = "Mudelipõhine meetod kasutab uut puu kõrguse mudelit ja kõrguse muudu mudelit.";

function planFor(source, options = {}) {
  return {
    kind: "increment-method",
    strong: true,
    directDocumentId: source.id,
    supportingDocumentIds: [source.id],
    passages: [earlier],
    passagesByDocument: { [source.id]: [earlier] },
    missingEvidenceRequirements: [],
    evidenceGroups: [["mudelipõhise meetodi", "mitmese imputeerimise"]],
    ...options,
  };
}
// These adversarial bodies are offline fixtures bound to an approved URL.
// The policy digest and copy budget belong to the exact fixture body.
function observedSource(content, limit = 700, originalId = "forest-balance-kaur-methodology") {
  const original = catalogue.find(({ id }) => id === originalId);
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: original.url,
    finalUrl: original.url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(original.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="max-snippet:${limit}">`,
    headerInstances: [],
  });
  return {
    ...original,
    summary: "",
    excerpt: "",
    answer: "",
    evidenceExcerpt: "",
    content,
    retrieval: "approved-page-hydration",
    _contentHash: hash,
    _evidenceVersion: hash,
    _evidenceStatusAt: observedAt,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
    freshness: { maxAgeMs: 86_400_000 },
  };
}

test("the actor in a later sentence cannot be reversed", () => {
  const wrong = "Töörühm kasutab aruande jaotist „Mudelipõhine meetod“ võrdluse lähtekohana.";
  const source = observedSource(`${earlier} ${wrong}`);
  assert.equal(sourceCopyPermission(source, { purpose: "evidence", strict: true }).permitted, true);
  assert.equal(cardAnswersQueryWords(query, wrong), true, "lexical overlap alone misses the actor reversal");
  const plan = planFor(source);
  assert.equal(directEvidenceExtract(query, source, plan), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, earlier);
  assert.equal(cardAnswersQueryWords(query, card.intro), false);
});

test("a qualification three sentences after the anchor remains in the source window", () => {
  const qualification = "Kirjeldatud lähenemist katsetati üksnes pilootuuringus.";
  const content = [
    earlier,
    answer,
    "Uuringus analüüsiti mõõdetud andmeid.",
    "Tulemused esitati eraldi tabelis.",
    qualification,
  ].join(" ");
  const source = observedSource(content);
  assert.equal(sourceCopyPermission(source, { purpose: "evidence", strict: true }).permitted, true);
  const plan = planFor(source);
  const extract = directEvidenceExtract(query, source, plan);
  assert.ok(extract.includes(answer));
  assert.ok(extract.includes(qualification));
  assert.equal(extract, content);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, content);
});

test("a real typed plan can reach a later complete answer on its visible source", () => {
  const question = "Mida kirjeldab puidubilanss?";
  const content = [
    "Ülevaates on esitatud puiduallikad ja lõpptarbimist puudutavad andmed.",
    "Ülevaate andmed saavad avalikuks pooleteise aastase viibega.",
    "Uusim väljaanne on Puidubilanss 2023.",
    "Puidubilanss kirjeldab saematerjali liikumist tööstusest tarbijatele.",
  ].join(" ");
  const original = observedSource(content, 700, "wood-balance-overview");
  const ranked = rankPublicSearchCandidates(question, [original]);
  assert.equal(ranked[0]?.url, original.url);
  const [source] = evidenceDocumentsFromListing({ items: ranked }, { query: question });
  assert.ok(source);
  const plan = selectAnswerEvidence(question, [source]);
  assert.equal(plan?.kind, "wood-balance-definition");
  assert.equal(plan?.strong, true);
  assert.equal(plan?.directDocumentId, source.id);
  assert.equal(cardAnswersQueryWords(question, plan.passages.join(" ")), false);
  const extract = directEvidenceExtract(question, source, plan);
  assert.equal(extract, content);
  const card = composeOfficialForestryEvidenceFallback(question, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, content);
  assert.deepEqual(card?.introCitations, [1]);
});

test("a how-to-prevent question leads with the prevention measure, not the symptom list", () => {
  const question = "Kuidas kaitsta metsa kuuse-kooreüraski eest?";
  const symptoms = "Tunnusteks on 2–2,5 mm läbimõõduga sisenemisavad, tüvel esinevad vaigunired ja pruunikas näripuru.";
  const measure = "Kahjustuste vähendamiseks kasutatakse enne lendlust langetatud püünispuid ning need ja värskelt asustatud puud tuleb mõne nädala jooksul pärast asustamist välja vedada.";
  const context = "Kuuse-kooreürask on üks olulisemaid kuusekahjureid Euroopas.";
  const content = [context, symptoms, measure].join(" ");
  const source = observedSource(content, 700, "bark-beetle-guidance");
  const plan = {
    kind: "forest-pest-guidance",
    strong: true,
    directDocumentId: source.id,
    supportingDocumentIds: [source.id],
    passages: [symptoms, measure],
    passagesByDocument: { [source.id]: [symptoms, measure] },
    missingEvidenceRequirements: [],
    evidenceGroups: [["kuuse-kooreürask"]],
  };
  const card = composeOfficialForestryEvidenceFallback(question, plan, [{ ...source, citation: 1 }]);
  assert.ok(card);
  assert.match(card.intro, /püünispuid|välja vedada/u);
  assert.doesNotMatch(card.intro, /^Tunnusteks/u);
  const extract = directEvidenceExtract(question, source, null, { requireSubject: true });
  assert.match(extract, /püünispuid|välja vedada/u);
  assert.doesNotMatch(extract, /^Tunnusteks/u);
});

for (const [label, quoted] of [
  ["quoted", "„Puidubilanss kirjeldab saematerjali liikumist tööstusest tarbijatele“ on töötoa harjutuslause."],
  ["parenthesized", "(Puidubilanss kirjeldab saematerjali liikumist tööstusest tarbijatele) on töötoa harjutuslause."],
  ["multi-sentence quote", "Näidislauseid on kaks: „Kõigepealt tuleb lugeda tabelit. Puidubilanss kirjeldab saematerjali liikumist tööstusest tarbijatele. Need on harjutuslaused.”"],
]) {
  test(`a ${label} example is not an asserted answer from a real typed plan`, () => {
    const question = "Mida kirjeldab puidubilanss?";
    const content = [
      "Ülevaates on esitatud puiduallikad ja lõpptarbimist puudutavad andmed.",
      "Ülevaate andmed saavad avalikuks pooleteise aastase viibega.",
      "Uusim väljaanne on Puidubilanss 2023.",
      quoted,
    ].join(" ");
    const original = observedSource(content, 700, "wood-balance-overview");
    const ranked = rankPublicSearchCandidates(question, [original]);
    assert.equal(ranked[0]?.url, original.url);
    const [source] = evidenceDocumentsFromListing({ items: ranked }, { query: question });
    assert.ok(source);
    assert.equal(sourceCopyPermission(source, { purpose: "evidence", strict: true }).permitted, true);
    assert.equal(cardAnswersQueryWords(question, quoted), true);
    const plan = selectAnswerEvidence(question, [source]);
    assert.equal(plan?.kind, "wood-balance-definition");
    assert.equal(plan?.strong, true);
    assert.equal(plan?.directDocumentId, source.id);
    const extract = directEvidenceExtract(question, source, plan);
    const card = composeOfficialForestryEvidenceFallback(question, plan, [{ ...source, citation: 1 }]);
    assert.equal(extract.includes(quoted), false);
    assert.ok(!card?.intro.includes(quoted));
    assert.ok(!card || !cardAnswersQueryWords(question, card.intro));
  });
}

test("an unquoted assertion keeps its parenthetical qualification", () => {
  const question = "Mida kirjeldab puidubilanss?";
  const statement = "Puidubilanss kirjeldab, millised on puiduallikad ja kuidas muutub lõpptarbimist puudutav ülevaade (ettevõtete andmetel).";
  const content = [
    statement,
    "Ülevaate andmed saavad avalikuks pooleteise aastase viibega.",
    "Uusim väljaanne on Puidubilanss 2023.",
  ].join(" ");
  const original = observedSource(content, 700, "wood-balance-overview");
  const ranked = rankPublicSearchCandidates(question, [original]);
  const [source] = evidenceDocumentsFromListing({ items: ranked }, { query: question });
  assert.ok(source);
  const plan = selectAnswerEvidence(question, [source]);
  assert.equal(plan?.kind, "wood-balance-definition");
  assert.equal(plan?.strong, true);
  const extract = directEvidenceExtract(question, source, plan);
  const card = composeOfficialForestryEvidenceFallback(question, plan, [{ ...source, citation: 1 }]);
  assert.ok(extract.includes(statement));
  assert.ok(card?.intro.includes(statement));
  assert.equal(cardAnswersQueryWords(question, card.intro), true);
});


test("a reviewed body that exceeds the window limit does not lose its qualification", () => {
  const [source] = evidenceDocumentsFromListing({ items: [method] });
  assert.ok(source);
  assert.ok(sourceEvidenceBinding(source).witnessKey);
  assert.ok(source.content.length > 680);
  assert.ok(source.content.includes(earlier));
  assert.ok(source.content.includes(answer));
  const plan = planFor(source);
  assert.equal(directEvidenceExtract(query, source, plan), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, earlier);
  assert.equal(cardAnswersQueryWords(query, card.intro), false);
});

test("a permitted oversized body is not shortened before a later qualification", () => {
  const filler = "Uuringu lisamaterjal kirjeldab vaatlusandmeid ja mõõtetulemusi.";
  const qualification = "Kirjeldatud lähenemist katsetati üksnes pilootuuringus.";
  const content = [earlier, answer, ...Array(10).fill(filler), qualification].join(" ");
  const source = observedSource(content, 1200);
  assert.ok(content.length > 680 && content.length < 1200);
  assert.equal(sourceCopyPermission(source, { purpose: "evidence", strict: true }).permitted, true);
  assert.equal(directEvidenceExtract(query, source, planFor(source)), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, planFor(source), [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, earlier);
});

test("a later sentence cannot fill an unsupported extra facet", () => {
  const [source] = evidenceDocumentsFromListing({ items: [method] });
  const question = "Mida kasutab mudelipõhine meetod merevee seisundi hindamiseks?";
  const plan = planFor(source);
  const extract = directEvidenceExtract(question, source, plan);
  const card = composeOfficialForestryEvidenceFallback(question, plan, [{ ...source, citation: 1 }]);
  assert.equal(cardAnswersQueryWords(question, extract), false);
  assert.equal(cardAnswersQueryWords(question, card?.intro || ""), false);
});

test("a required role cannot be replaced by a different passage", () => {
  const [source] = evidenceDocumentsFromListing({ items: [method] });
  const plan = planFor(source, {
    requiresStrictScopeEvidence: true,
    requiredRoles: ["method"],
    requiredOnly: true,
    roleWitnesses: { method: { documentId: source.id, ...sourceEvidenceBinding(source), passages: [earlier] } },
  });
  assert.equal(directEvidenceExtract(query, source, plan), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, earlier);
});

test("a later sentence cannot replace an unsatisfied planned evidence group", () => {
  const [source] = evidenceDocumentsFromListing({ items: [method] });
  const plan = planFor(source, { evidenceGroups: [["metsa vee kvaliteet"]] });
  assert.equal(directEvidenceExtract(query, source, plan), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...source, citation: 1 }]);
  assert.equal(card?.intro, earlier);
});

test("a publisher copy cap prevents reaching an otherwise selectable later answer", () => {
  const content = `${earlier} ${answer} Tulemused kehtivad vaid katse kohta.`;
  const allowed = observedSource(content, 700);
  const limited = observedSource(content, 200);
  assert.equal(sourceCopyPermission(allowed, { purpose: "evidence", strict: true }).permitted, true);
  assert.equal(sourceCopyPermission(limited, { purpose: "evidence", strict: true }).limit, 200);
  assert.ok(directEvidenceExtract(query, allowed, planFor(allowed)).includes(answer));
  const extract = directEvidenceExtract(query, limited, planFor(limited));
  const card = composeOfficialForestryEvidenceFallback(query, planFor(limited), [{ ...limited, citation: 1 }]);
  assert.equal(extract, earlier);
  assert.equal(card?.intro, earlier);
  assert.equal(cardAnswersQueryWords(query, extract), false);
});

test("a projected prefix ending on a complete sentence cannot hide the next qualification", () => {
  const prefix = `${earlier} ${answer}`;
  const original = observedSource(`${prefix} Tulemused kehtivad vaid katse kohta.`, prefix.length);
  const [projected] = evidenceDocumentsFromListing({ items: [original] });
  assert.ok(projected);
  assert.equal(projected.content, prefix);
  assert.equal(sourceCopyPermission(projected, { purpose: "evidence", strict: true }).permitted, true);
  const plan = planFor(projected);
  assert.equal(directEvidenceExtract(query, projected, plan), earlier);
  const card = composeOfficialForestryEvidenceFallback(query, plan, [{ ...projected, citation: 1 }]);
  assert.equal(card?.intro, earlier);
});
