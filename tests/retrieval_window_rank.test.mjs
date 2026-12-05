import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { publicSearchItem } from "../server/corpus_runtime.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { pageListingWindow } from "../server/listing_window.mjs";
import { selectRetainedImpactReading } from "../server/retained_impact_reading.mjs";
import { evidenceDocumentsFromListing, publicSearchListing, resultMatchesFilters } from "../server/retrieval_listing.mjs";
import { rankAndDeduplicate, rankPublicSearchCandidates, scoreSearchCandidate, selectAnswerEvidence } from "../server/retrieval_ranking.mjs";
import { sourceCanSupportPublicCitation, sourceCopyPermission } from "../server/source-registry.mjs";
import { sourceResourceKey } from "../server/source-identity.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";
import { forestEvidenceIntent } from "../server/search_query_terms.mjs";

const now = Date.now();
const day = 24 * 60 * 60 * 1000;

function observedArticle({ id, title, summary, content, relevance, age = 1, reviewed = true, directive = "max-snippet:700" }) {
  const url = `https://keskkonnaagentuur.ee/uudised/${id}`;
  const hash = createHash("sha256").update(content).digest("hex");
  const observedAt = new Date(now - age * day).toISOString();
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt,
    contentKind: "fetched-html",
    bodyHash: hash,
    artifactHash: hash,
    robotsObservation: { status: "allowed", origin: "https://keskkonnaagentuur.ee", checkedAt: observedAt },
    html: `<meta name="robots" content="${directive}">`,
    headerInstances: [],
    ...(reviewed ? { rightsReview: { status: "reviewed", reference: "fixture-reviewed-use" } } : {}),
  });
  return {
    id, title, url, summary, content, organization: "Keskkonnaagentuur", type: "Uudis", topics: [],
    sourceTier: "official", published: "01.01.2025", retrieval: "approved-page-hydration",
    evidencePolicy: "versioned", freshness: { maxAgeMs: 7 * day }, _answerEvidenceEligible: true,
    _evidenceVersion: hash, _evidenceStatusAt: observedAt, _contentHash: hash,
    _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy), _relevance: relevance,
  };
}

function reviewedArticle({ id, title, summary, content, relevance }) {
  const hash = createHash("sha256").update(content).digest("hex");
  return {
    id, title, summary, content, url: `https://keskkonnaportaal.ee/et/teemad/${id}`,
    organization: "Keskkonnaagentuur", type: "Teemaleht", published: "01.01.2023", topics: [],
    sourceTier: "official", retrieval: "reviewed-catalogue-source", evidencePolicy: "versioned",
    _answerEvidenceEligible: true, _evidenceVersion: hash, _contentHash: hash, _relevance: relevance,
  };
}

const topics = [
  {
    name: "forest pest", query: "Miks on kuuse-kooreürask oluline kuusekahjur?",
    staticTitle: "Kuuse-kooreürask", fetchedTitle: "Kuuse-kooreüraski kahjustused",
    summary: "Metsas kahjustab kuuse-kooreürask kuuski.",
    content: "Metsas areneb kuuse-kooreürask kuuse koore all. Tugeva asustuse korral võivad kuused hukkuda.",
    crowdTitle: "Metsa üraski oluline uudis ülevaade",
    crowdContent: "Metsa üraski oluline teema on metsade olukord. Uudises käsitletakse üraskit ja metsa üldiselt.",
    irrelevantTitle: "Metsa tulekahju ülevaade", irrelevantContent: "Metsa tulekahju kahjustas puistut.",
  },
  {
    name: "groundwater", query: "Miks on põhjavesi oluline joogivee allikas?",
    staticTitle: "Põhjavesi ja joogivesi", fetchedTitle: "Põhjavesi joogivee allikana",
    summary: "Põhjavesi on joogivee allikas.",
    content: "Põhjavesi varustab joogiveega paljusid inimesi. Selle puhtus sõltub vee kaitsmisest.",
    crowdTitle: "Põhjavee joogivee oluline uudis ülevaade",
    crowdContent: "Põhjavesi ja joogivesi on oluline avaliku arutelu teema. Uudis puudutab põhjavee seiret.",
    irrelevantTitle: "Põhjavee seirejaam", irrelevantContent: "Põhjavee mõõtjaam jälgib põhjavee taset ja veetaseme muutumist.",
  },
];

function crowdFor(topic) {
  const crowd = Array.from({ length: 42 }, (_, index) => observedArticle({
    id: `${topic.name.replaceAll(" ", "_")}_crowd_${index}`,
    title: `${topic.crowdTitle} piirkond${index}`,
    summary: topic.crowdContent,
    content: topic.crowdContent,
    relevance: 5.2,
    age: 23,
    reviewed: false,
  }));
  const base = { summary: topic.summary, content: topic.content };
  const reviewed = reviewedArticle({ id: `${topic.name.replaceAll(" ", "_")}_reviewed`, title: topic.staticTitle, ...base, relevance: 5.95 });
  const fetched = observedArticle({ id: `${topic.name.replaceAll(" ", "_")}_fetched`, title: topic.fetchedTitle, ...base, relevance: 5.1 });
  const noRights = observedArticle({ id: `${topic.name.replaceAll(" ", "_")}_unreviewed`, title: `${topic.fetchedTitle} hindamine`, ...base, relevance: 5.8, reviewed: false });
  const noCopy = observedArticle({ id: `${topic.name.replaceAll(" ", "_")}_nosnippet`, title: `${topic.fetchedTitle} uuring`, ...base, relevance: 5.8, directive: "nosnippet" });
  const unrelated = observedArticle({ id: `${topic.name.replaceAll(" ", "_")}_irrelevant`, title: topic.irrelevantTitle, summary: topic.irrelevantContent, content: topic.irrelevantContent, relevance: 8 });
  return { crowd, reviewed, fetched, noRights, noCopy, unrelated, documents: [...crowd, reviewed, fetched, noRights, noCopy, unrelated] };
}

test("the relevance reference clock cannot make stale evidence current or current evidence future", () => {
  const topic = topics[1];
  const base = { title: topic.fetchedTitle, summary: topic.summary, content: topic.content, relevance: 5 };
  const current = observedArticle({ ...base, id: "current_clock", age: 1 });
  const stale = observedArticle({ ...base, id: "stale_clock", age: 9 });
  const referenceClock = now - 7 * day;
  assert.equal(sourceCanSupportPublicCitation(current, { now }).eligible, true);
  assert.equal(sourceCanSupportPublicCitation(stale, { now }).eligible, false);
  assert.equal(scoreSearchCandidate(topic.query, current, 0, referenceClock).factTuple[0], 1);
  assert.equal(scoreSearchCandidate(topic.query, stale, 0, referenceClock).factTuple[0], 0);
});

for (const topic of topics) {
  test(`${topic.name}: competitive reviewed evidence survives a stale news crowd`, () => {
    const fixture = crowdFor(topic);
    assert.equal(sourceCanSupportPublicCitation(fixture.reviewed, { now }).eligible, true);
    assert.equal(sourceCanSupportPublicCitation(fixture.fetched, { now }).eligible, true);
    assert.equal(sourceCanSupportPublicCitation(fixture.crowd[0], { now }).eligible, false);
    const technicallyAllowed = sourceCopyPermission(fixture.noRights, { purpose: "evidence", now, strict: true });
    assert.equal(sourceCanSupportPublicCitation(fixture.noRights, { now }).eligible, true);
    assert.equal(technicallyAllowed.permitted, true);
    assert.equal(technicallyAllowed.policy.rightsReview.status, "unreviewed");
    assert.equal(sourceCopyPermission(fixture.noCopy, { purpose: "evidence", now, strict: true }).permitted, false);
    const ranked = rankPublicSearchCandidates(topic.query, fixture.documents, { now });
    const visible = ranked.slice(0, 10).map(({ id }) => id);
    assert.ok(visible.includes(fixture.reviewed.id), "reviewed article must reach the first ten visible sources");
    assert.ok(visible.includes(fixture.fetched.id), "permitted fetched article must reach the first ten visible sources");
    assert.ok(!visible.includes(fixture.noRights.id), "an unreviewed publisher body is not promoted as evidence");
    assert.ok(!visible.includes(fixture.noCopy.id), "a nosnippet body is not promoted as evidence");
    const evidence = evidenceDocumentsFromListing({ items: ranked.slice(0, 10) }, { now, query: topic.query });
    assert.ok(evidence.some(({ id }) => id === fixture.reviewed.id || id === fixture.fetched.id));
    assert.ok(evidence.every(({ id }) => visible.includes(id)), "the answer evidence must come from the same visible listing");
    assert.ok(ranked.some(({ id }) => id === fixture.unrelated.id), "the irrelevant source must be in the candidate ranking");
    assert.ok(!visible.includes(fixture.unrelated.id), "a fresh unrelated source is not promoted");
    const prefix = ranked.slice(0, 36);
    const pages = [1, 2, 3].flatMap((page) => pageListingWindow(prefix, { page, pageSize: 12, total: ranked.length }).items);
    assert.deepEqual(pages.map(({ url }) => url), prefix.map(({ url }) => url));
    assert.equal(new Set(pages.map(({ url }) => url)).size, pages.length);
    assert.deepEqual(pageListingWindow(prefix, { page: 4, pageSize: 12, total: ranked.length }).items, []);
  });
}

function descriptionCrowd() {
  return Array.from({ length: 60 }, (_, index) => {
    const content = `Metsas puud võivad olla elupaigapuud. Siin kirjeldatakse metsa tunnuseid ja puude olukorda piirkonnas ${index}.`;
    return observedArticle({
      id: `description_crowd_${index}`, title: `Elupaigapuud tunnused metsas paik${index}`,
      summary: content, content, relevance: 7, age: 23, reviewed: false,
    });
  });
}

function originalCatalogue() {
  return officialServiceCatalogueDocuments().filter(({ id }) => !id.startsWith("eu-afforestation-guide-page-"));
}

test("ordinary multipart questions retain independently usable tagged sources", () => {
  const catalogue = originalCatalogue();
  for (const [query, id] of [
    ["Kuidas liigub puit importimisest tööstuse ja lõpptarbimiseni?", "wood-balance-overview"],
    ["Mida sisaldab metsa aastaraamat jahinduse ja puidutööstuse kohta?", "forest-yearbook-overview"],
    ["Milliseid maakasutusi ja heitmeid kajastatakse kasvuhoonegaaside inventuuris?", "lulucf-definition"],
  ]) {
    const target = catalogue.find((document) => document.id === id);
    assert.equal(forestEvidenceIntent(query), null);
    assert.equal(sourceCanSupportPublicCitation(target, { now }).eligible, true);
    assert.equal(sourceCopyPermission(target, { purpose: "evidence", now, strict: true }).permitted, true);
    const ranked = rankPublicSearchCandidates(query, [...descriptionCrowd(), ...catalogue], { now });
    const index = ranked.findIndex((document) => document.id === id);
    assert.ok(index >= 0 && index < 36, `${id} must be in the retained three-page window`);
    const evidence = evidenceDocumentsFromListing({ items: ranked.slice(0, 36) }, { query, now });
    assert.ok(evidence.some((document) => document.id === id && document.content), `${id} must remain copy-permitted`);
  }
});

test("a typed measurement route still lists independently relevant climate prose", () => {
  const catalogue = originalCatalogue();
  const query = "Kuidas mõjutavad põud ja tormikahjustused metsa juurdekasvu soojenevas kliimas?";
  const id = "forest-climate-physical-report";
  const options = { now, intentDocuments: catalogue, scoreCache: new Map() };
  const ranked = rankPublicSearchCandidates(query, catalogue, options);
  const position = ranked.findIndex((source) => source.id === id);
  assert.ok(position >= 0 && position < 36, `the reviewed climate report must remain visible, got ${position + 1}`);
  assert.equal(ranked[0].id, "increment-method");
  const plan = selectAnswerEvidence(query, ranked, { ...options, preRanked: true });
  assert.equal(plan.directDocumentId, "increment-method");
  assert.ok(!plan.supportingDocumentIds.includes(id), "climate prose is not proof of the typed measurement method");
  const newest = rankPublicSearchCandidates(query, catalogue, { ...options, sort: "newest" });
  assert.ok(!newest.some((source) => source.id === id), "the relevance cache cannot add a result to newest");
});

test("cross-topic listing respects the subject, geography, date and source copy rights", () => {
  const catalogue = originalCatalogue();
  const target = catalogue.find(({ id }) => id === "forest-climate-physical-report");
  const query = "Kuidas mõjutavad põud ja tormikahjustused metsa juurdekasvu soojenevas kliimas?";
  const typed = "Kuidas mõjutavad põud, tormikahjustused ja soojemad talved metsa?";
  const ranked = rankPublicSearchCandidates(typed, catalogue, { now, intentDocuments: catalogue });
  assert.deepEqual(ranked.slice(0, 2).map(({ id }) => id), ["forest-condition-review", target.id]);
  for (const unrelated of [
    "mets",
    "Kuidas arvutatakse metsade aastast juurdekasvu?",
    "Kuidas mõõdetakse põua ja tormikahjustuste taustal metsa juurdekasvu?",
    "Kuidas mõjutasid põud ja tormikahjustused 2024. aastal metsa juurdekasvu?",
    "Kuidas mõjutavad põud ja tormikahjustused Saaremaa metsa juurdekasvu?",
  ]) assert.equal(scoreSearchCandidate(unrelated, target, 0, now).matched, false, unrelated);
  assert.equal(scoreSearchCandidate(query, { ...target, summary: "", content: "" }, 0, now).matched, false);
  assert.equal(scoreSearchCandidate(query, { ...target, retrieval: "approved-page-hydration" }, 0, now).matched, false);
  const denied = {
    ...observedArticle({ id: "climate_context_denied", title: target.title, summary: target.summary,
      content: target.content, relevance: 8, directive: "nosnippet" }),
    retrieval: target.retrieval,
    _forestryIntentKinds: target._forestryIntentKinds,
  };
  assert.equal(sourceCopyPermission(denied, { purpose: "evidence", strict: true, now }).permitted, false);
  assert.equal(scoreSearchCandidate(query, denied, 0, now).matched, false);
});

test("a same-witness merge keeps the retained copy's forestry applicability", () => {
  const query = "Kuidas mõjutavad põud ja tormikahjustused metsa juurdekasvu soojenevas kliimas?";
  const catalogue = originalCatalogue();
  const native = catalogue.find(({ id }) => id === "forest-climate-physical-report");
  const seed = reviewedCatalogueCorpusRecords().find(({ metadata }) => metadata.catalogue_id === native.id);
  const copy = publicSearchItem({ ...seed, id: "climate_copy_fixture", relevance: 6 }, true);
  assert.equal(copy.url, native.url);
  assert.equal(copy.retrieval, "reviewed-catalogue-source");
  assert.equal(sourceCanSupportPublicCitation(copy, { now }).eligible, true);

  const summaryOnly = publicSearchItem({ ...seed, id: "climate_summary_fixture", relevance: 6 });
  const [retainedNative] = rankAndDeduplicate(query, [summaryOnly, native], { now, scoreCache: new Map() });
  assert.equal(retainedNative.id, summaryOnly.id);
  assert.equal(retainedNative.content, native.content);
  assert.deepEqual(retainedNative._forestryIntentKinds, ["climate-impact"]);
  assert.equal(retainedNative._ranking.typedListingContext, true);
  assert.equal(retainedNative._ranking.factTuple[0], 0);

  const options = { now, intentDocuments: catalogue };
  const independent = rankPublicSearchCandidates(query, [...catalogue.filter((doc) => doc !== native), copy], options);
  const combined = rankPublicSearchCandidates(query, [...catalogue, copy], options);
  const rank = combined.findIndex((source) => source.url === copy.url);
  assert.ok(rank >= 0 && rank < 12, `the reviewed copy fell to rank ${rank + 1} after merging`);
  assert.equal(rank, independent.findIndex((source) => source.url === copy.url));
  assert.equal(combined[rank].content, copy.content);
  assert.equal(combined[rank]._evidenceVersion, copy._evidenceVersion);
  assert.equal(combined[rank]._forestryIntentKinds, undefined);
  assert.equal(sourceCopyPermission(combined[rank], { purpose: "evidence", strict: true, now }).permitted, true);
  assert.equal(selectRetainedImpactReading(query, [combined[rank]], { now }), null);
  const partial = selectRetainedImpactReading(query, combined.slice(0, 36), { now });
  assert.equal(partial?.document.id, "forest-condition-review");
  assert.deepEqual(partial.missingFacets, [2, 3]);
});

test("typed context lists related sampling prose independent of the question form", () => {
  const catalogue = originalCatalogue();
  const id = "forest-smi-methodology-20-years";
  const target = catalogue.find((document) => document.id === id);
  const options = { now, intentDocuments: catalogue, scoreCache: new Map() };
  for (const query of [
    "Kuidas mõjutab proovialade paigutus metsa tagavara hinnangut?",
    "Kas proovialade paigutus mõjutab metsa tagavara hinnangut? Millest tuleb puiduvaru valikuviga?",
    "Kas proovialade paigutus mõjutab hinnangut, mille alusel leitakse metsa tagavara ja puidu maht?",
  ]) {
    assert.equal(forestEvidenceIntent(query)?.kind, "forest-stock-overview");
    const ranked = rankPublicSearchCandidates(query, catalogue, options);
    const index = ranked.findIndex((document) => document.id === id);
    assert.ok(index >= 0 && index < 36, `${query} did not retain the reviewed sampling method`);
    const visible = pageListingWindow(ranked.slice(0, 36), { page: Math.floor(index / 12) + 1, pageSize: 12, total: ranked.length });
    const displayed = publicSearchListing(visible, { now }).items.find((document) => document.id === id);
    assert.equal(displayed?.url, target.url);
    assert.equal(displayed?.summary, target.summary);
    const plan = selectAnswerEvidence(query, ranked, { ...options, preRanked: true });
    assert.equal(plan.directDocumentId, "forest-smi-2025-presentation");
    assert.ok(!plan.supportingDocumentIds.includes(id));
  }
});

test("sampling context discovery does not expand explicit or unsupported requests", () => {
  const target = originalCatalogue().find(({ id }) => id === "forest-smi-methodology-20-years");
  for (const query of [
    "mets",
    "Kas tihedus mõjutab metsa tagavara hinnangut?",
    "Kui palju mõjutab proovialade paigutus metsa tagavara hinnangut?",
    "Kas proovialade paigutus mõjutab metsa tagavara hinnangut? Mis on puidu maht Eestis?",
    "Kas proovialade paigutus mõjutab metsa tagavara hinnangut ja mitme proovitüki põhjal see leitakse?",
    "Kas proovialade paigutus mõjutas 2024. aastal metsa tagavara hinnangut?",
    "Kas proovialade paigutus mõjutas mullu metsa tagavara hinnangut?",
    "Kas proovialade paigutus mõjutab Saaremaa metsa tagavara hinnangut?",
    "Kas seaduse järgi peab proovialade paigutuse mõju metsa tagavara hinnangule hindama?",
  ]) assert.notEqual(scoreSearchCandidate(query, target, 0, now).typedListingContext, true, query);
});

test("ordinary admission does not override tagged typed, copy or source filters", () => {
  const catalogue = originalCatalogue();
  const target = catalogue.find(({ id }) => id === "wood-balance-overview");
  const beetle = catalogue.find(({ id }) => id === "bark-beetle-guidance");
  const query = "Kuidas liigub puit importimisest tööstuse ja lõpptarbimiseni?";
  assert.equal(scoreSearchCandidate("mets", beetle, 0, now).matched, false);
  assert.equal(scoreSearchCandidate(query, { ...target, evidencePolicy: "route-only", _answerEvidenceEligible: false }, 0, now).matched, false);
  assert.equal(scoreSearchCandidate(query, { ...target, _lawSection: true }, 0, now).matched, false);
  const prose = "Puit liigub tööstuses ja lõpptarbimises pärast importi.";
  const fetched = (id, reviewed, directive = "max-snippet:700", content = prose, summary = prose) => ({
    ...observedArticle({ id, title: "Puidu import ja lõpptarbimine", summary, content, relevance: 7, reviewed, directive }),
    _forestryIntentKinds: ["unrelated-typed-kind"],
  });
  const permitted = fetched("tagged_permitted", true);
  assert.equal(scoreSearchCandidate(query, permitted, 0, now).matched, true);
  assert.equal(scoreSearchCandidate(query, permitted, 0, now + 8 * day).matched, false);
  assert.equal(scoreSearchCandidate(query, permitted, 0, now - 8 * day).matched, false);
  const old = {
    ...observedArticle({ id: "tagged_old", title: "Puidu import ja lõpptarbimine",
      summary: prose, content: prose, relevance: 7, age: 23, reviewed: true }),
    _forestryIntentKinds: ["unrelated-typed-kind"],
  };
  assert.equal(scoreSearchCandidate(query, old, 0, now - 21 * day).matched, false);
  assert.equal(scoreSearchCandidate(query, fetched("tagged_unreviewed", false), 0, now).matched, false);
  assert.equal(scoreSearchCandidate(query, fetched("tagged_denied", true, "nosnippet"), 0, now).matched, false);
  const capped = fetched("tagged_capped", true, "max-snippet:60",
    `${"Lühike üldine teave metsa kohta. ".repeat(5)}${prose}`, "Üldine teave.");
  assert.equal(scoreSearchCandidate(query, capped, 0, now).matched, false);
  const typed = "Kui palju hektareid metsa Eestis on?";
  assert.ok(forestEvidenceIntent(typed));
  assert.equal(scoreSearchCandidate(typed, beetle, 0, now).matched, false);
  const filters = { source: "official", category: "Uudis", year: null, sort: "relevance" };
  const filtered = catalogue.filter((document) => resultMatchesFilters(document, filters));
  assert.ok(!filtered.some(({ id }) => id === target.id));
  assert.ok(!rankPublicSearchCandidates(query, filtered, { now, filters }).some(({ id }) => id === target.id));
});

test("a checked description reaches the retained listing and final job despite competing matches", async () => {
  const query = "Milliste tunnustega puud võivad olla metsas elupaigapuud?";
  const filters = { source: "all", category: "", year: null, sort: "relevance" };
  const ranked = rankPublicSearchCandidates(query, [...descriptionCrowd(), ...originalCatalogue()], { now, filters });
  assert.ok(ranked.length > 36);
  const rank = ranked.findIndex(({ id }) => id === "eu-forest-guide-page-23");
  assert.ok(rank >= 0 && rank < 36, `checked source was outside the retained listing at rank ${rank + 1}`);
  const adjacentTopic = ranked.findIndex(({ id }) => id === "eu-forest-guide-page-26");
  assert.ok(adjacentTopic >= 0 && rank < adjacentTopic, "an unrelated passage must not outrank the checked description");
  const listing = {
    status: "ready", total: ranked.length, totalRelation: "eq", truncated: true,
    page: 1, pageSize: 12, pageCount: 3, hasMore: true, windowId: "description-fixture",
    appliedFilters: filters, items: ranked.slice(0, 12), evidenceCandidates: ranked.slice(0, 36),
  };
  assert.equal(listing.evidenceCandidates.length, 36);
  const events = [];
  const run = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "description-rank-fixture", acquireSlot: async () => () => undefined,
    listing: async () => listing, listingRetentionProbe: () => () => true,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "disabled", reason: "disabled" } }),
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 8_000,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  assert.equal(events.at(-1)?.type, "answer");
  const result = events.at(-1).result;
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.match(result.answer.intro, /tühimike ja õõnsuste olemasolu/u);
  const cited = result.sources.find(({ citation }) => result.answer.introCitations.includes(citation));
  assert.equal(cited?.id, "eu-forest-guide-page-23");
  assert.ok(cited.url.endsWith("#page=23"));
});

test("checked description ordering preserves different subjects, ordinary passage ranking and expiry", () => {
  const catalogue = originalCatalogue();
  const crowd = descriptionCrowd();
  const traitQuery = "Kuidas elupaigapuud ära tunda?";
  const traitRanked = rankPublicSearchCandidates(traitQuery, [...crowd, ...catalogue], { now });
  const traitIndex = traitRanked.findIndex(({ id }) => id === "eu-forest-guide-page-23");
  assert.ok(traitIndex >= 0 && traitIndex < 36);
  const roleRanked = rankPublicSearchCandidates("Mis ülesandeid täidavad seened metsamullas?", [...crowd, ...catalogue], { now });
  const roleIndex = roleRanked.findIndex(({ id }) => id === "eu-forest-guide-page-24");
  assert.ok(roleIndex >= 0 && roleIndex < 36);
  const deadwood = rankPublicSearchCandidates("Miks on lagupuit metsa elurikkusele kasulik?", [...crowd, ...catalogue], { now });
  assert.equal(deadwood[0]?.id, "eu-forest-guide-page-26");
  const understory = rankPublicSearchCandidates("Miks on alustaimestik metsas oluline?", [...crowd, ...catalogue], { now });
  const understoryIndex = understory.findIndex(({ id }) => id === "eu-forest-guide-page-69");
  assert.ok(understoryIndex >= 0 && understoryIndex < 36);
  const stale = catalogue.map((source) => source.id === "eu-forest-guide-page-23"
    ? { ...source, _evidenceStatusAt: "2000-01-01T00:00:00.000Z" } : source);
  const staleRanked = rankPublicSearchCandidates("Milliste tunnustega puud võivad olla metsas elupaigapuud?", [...crowd, ...stale], { now });
  const staleIndex = staleRanked.findIndex(({ id }) => id === "eu-forest-guide-page-23");
  assert.ok(staleIndex < 0 || staleIndex >= 36);
  const guide = catalogue.find(({ id }) => id === "eu-forest-guide-page-23");
  assert.equal(scoreSearchCandidate(traitQuery, guide, 0, now).reviewedDescription, true);
  assert.equal(scoreSearchCandidate("Kuidas tundlikud elupaigapuud ära tunda?", guide, 0, now).reviewedDescription, false);
  assert.equal(scoreSearchCandidate("Milliste tunnustega puud peavad seaduse järgi olema elupaigapuud?", guide, 0, now).reviewedDescription, false);
  assert.equal(scoreSearchCandidate(traitQuery, { ...guide, descriptiveFacts: [{ subject: "väljamõeldis", spans: [] }] }, 0, now).reviewedDescription, false);
});

test("a promoted canonical alias is one visible source across retained pages", () => {
  const topic = topics[0];
  const fixture = crowdFor(topic);
  const alias = {
    ...fixture.reviewed,
    id: "reviewed_alias",
    url: fixture.reviewed.url.replace("https://", "https://www.").replace("/et/", "/"),
  };
  const ranked = rankPublicSearchCandidates(topic.query, [...fixture.documents, alias], { now });
  const key = sourceResourceKey(fixture.reviewed.url);
  const matching = ranked.filter(({ url }) => sourceResourceKey(url) === key);
  assert.equal(matching.length, 1);
  assert.ok(ranked.indexOf(matching[0]) < 10);
  const prefix = ranked.slice(0, 36);
  const pages = [1, 2, 3].flatMap((page) => pageListingWindow(prefix, { page, pageSize: 12, total: ranked.length }).items);
  assert.equal(pages.filter(({ url }) => sourceResourceKey(url) === key).length, 1);
  const evidence = evidenceDocumentsFromListing({ items: pages.slice(0, 10) }, { now, query: topic.query });
  assert.ok(evidence.some(({ url }) => sourceResourceKey(url) === key));
});

function completeGroundwaterSources() {
  const locations = [
    "näidisala", "põhjaosa", "lõunaosa", "lääneosa", "idaosa", "saared",
    "valgalad", "vesikond", "veeläte", "veekaitse", "veekiht", "veeseire",
  ];
  return locations.map((location, index) => {
    const content = `Põhjavesi on oluline joogivee allikas, sest see varustab inimesi veega ja on kaitstud kiire reostuse eest. Vaatlusala on ${location}.`;
    return reviewedArticle({ id: `right${index}`, title: `Põhjavesi joogivee allikana ${location}`, summary: content, content, relevance: 1 });
  });
}

function irrigationDistractor() {
  const content = "Põhjavesi ja joogivesi on andmebaasis kõrvuti. Käesolev leht selgitab ainult kastmisvee pumpade tehnilisi seadeid.";
  return reviewedArticle({ id: "wrong", title: "Põhjavesi ja joogivesi", summary: content, content, relevance: 8 });
}

test("already visible complete evidence is not displaced by a partial high SQL match", () => {
  const query = topics[1].query;
  const documents = [...completeGroundwaterSources(), irrigationDistractor()];
  const original = rankAndDeduplicate(query, documents, { now });
  const ranked = rankPublicSearchCandidates(query, documents, { now });
  assert.equal(original.findIndex(({ id }) => id === "wrong") + 1, 13);
  assert.deepEqual(ranked.map(({ id }) => id), original.map(({ id }) => id));
});

test("an evidence shortage does not promote a partial subject match on SQL alone", () => {
  const query = topics[1].query;
  const documents = [...completeGroundwaterSources().map((source) => ({ ...source, _answerEvidenceEligible: false })), irrigationDistractor()];
  const original = rankAndDeduplicate(query, documents, { now });
  const ranked = rankPublicSearchCandidates(query, documents, { now });
  assert.equal(original.findIndex(({ id }) => id === "wrong") + 1, 13);
  assert.deepEqual(ranked.map(({ id }) => id), original.map(({ id }) => id));
});

test("one visible strong source reserves at most one place for another strong source", () => {
  const query = topics[1].query;
  const complete = completeGroundwaterSources().map((source, index) => ({
    ...source, _answerEvidenceEligible: [0, 10, 11].includes(index),
  }));
  const ranked = rankPublicSearchCandidates(query, [...complete, irrigationDistractor()], { now });
  const firstTen = ranked.slice(0, 10);
  assert.equal(firstTen.filter((source) => source.id.startsWith("right") && source._answerEvidenceEligible).length, 2);
  assert.ok(firstTen.some((source) => ["right10", "right11"].includes(source.id)));
  assert.ok(!firstTen.some((source) => source.id === "wrong"));
});

test("explicit latest, news and exact navigation retain their original ordering", () => {
  const topic = topics[0];
  const fixture = crowdFor(topic);
  for (const [query, sort] of [
    [topic.query, "newest"],
    ["Kuidas leian kuuse-kooreüraski uudised?", "relevance"],
    ["Miks on kuuse-kooreürask praegu oluline?", "relevance"],
  ]) {
    const beforeWindow = rankAndDeduplicate(query, fixture.documents, { now, sort });
    const publicRanking = rankPublicSearchCandidates(query, fixture.documents, { now, sort });
    assert.deepEqual(publicRanking.map(({ id }) => id), beforeWindow.map(({ id }) => id), query);
  }
  const water = crowdFor(topics[1]);
  const navigation = { ...water.reviewed, id: "route", title: "Põhjavesi", evidencePolicy: "route-only", _answerEvidenceEligible: false };
  const ranked = rankPublicSearchCandidates("Põhjavesi", [{ ...water.fetched, title: "Joogivee kvaliteet" }, navigation], { now });
  assert.equal(ranked[0].id, "route");
  const crowdedNavigation = [...water.documents, navigation];
  assert.deepEqual(
    rankPublicSearchCandidates("Põhjavesi", crowdedNavigation, { now }).map(({ id }) => id),
    rankAndDeduplicate("Põhjavesi", crowdedNavigation, { now }).map(({ id }) => id),
  );
});
