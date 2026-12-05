import assert from "node:assert/strict";
import test from "node:test";

import { safeSource as auditSafeSource } from "../scripts/evaluate_forestry_acceptance.mjs";
import { officialCitationUrlEligibility } from "../server/citation-policy.mjs";
import { reviewedCatalogueCorpusRecords } from "../server/corpus_ingestion.mjs";
import { isReviewedEuForestGuidePassage } from "../server/eu_forest_guide.mjs";
import { EU_FOREST_GUIDE_META, EU_FOREST_GUIDE_PASSAGES } from "../server/eu_forest_guide_data.mjs";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { deduplicateResults } from "../server/retrieval_deduplication.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { evidenceDocumentsFromListing, publicSearchListing, resultMatchesFilters } from "../server/retrieval_listing.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";
import { sourceComparisonWitnessKey } from "../server/source-identity.mjs";
import { sourceCanSupportPublicCitation, sourceCopyWitness } from "../server/source-registry.mjs";
import { safeExternalHref } from "../src/url-safety.js";

const PDF = "https://op.europa.eu/o/opportal-service/download-handler?identifier=2d1a6e8f-8cda-11ee-8aa6-01aa75ed71a1&format=pdf&language=et&productionSystem=cellar&part=";
const PAGE_26 = `${PDF}#page=26`;
const QUERY = "Millist rolli täidab lagupuit metsaökosüsteemis?";
const FACT = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";
const FILTERS = { source: "all", category: "", year: null, sort: "relevance" };

function rankedListing(query) {
  const ranked = rankPublicSearchCandidates(query, officialServiceCatalogueDocuments());
  const retained = ranked.slice(0, 36);
  return {
    total: ranked.length,
    totalRelation: "gte",
    page: 1,
    pageSize: 12,
    pageCount: Math.min(3, Math.ceil(retained.length / 12)),
    hasMore: retained.length > 12,
    windowId: "eu-guide-test-window",
    queryRevision: "eu-guide-test-revision",
    items: retained.slice(0, 12),
    evidenceCandidates: retained,
    appliedFilters: FILTERS,
  };
}

test("only the checked EU PDF edition and reviewed pages are citable", () => {
  assert.equal(EU_FOREST_GUIDE_META.pdfUrl, PDF);
  assert.equal(EU_FOREST_GUIDE_META.sha256, "4418a7aaead5438dbc57b483d2a51569a620add77082a7df78ed73978b08bdfc");
  assert.ok(EU_FOREST_GUIDE_PASSAGES.some((passage) => passage.page === 26 && passage.excerpt.includes(FACT)));
  assert.equal(officialCitationUrlEligibility(PAGE_26).eligible, true);
  for (const bad of [
    PDF,
    `${PDF}#page=1`,
    `${PDF}#page=999`,
    `${PDF}#page=26&extra=1`,
    `${PDF}&extra=1#page=26`,
    `${PDF}&identifier=other#page=26`,
    PAGE_26.replace("language=et", "language=en"),
    PAGE_26.replace("identifier=2d1a", "identifier=3d1a"),
    PAGE_26.replace("op.europa.eu", "op.europa.eu.example.org"),
    PAGE_26.replace("https:", "http:"),
  ]) assert.equal(officialCitationUrlEligibility(bad).eligible, false, bad);
  assert.equal(safeExternalHref(PAGE_26), PAGE_26);
  assert.equal(auditSafeSource({ url: PAGE_26, title: "Juhis" }).url, PAGE_26);
  assert.deepEqual(auditSafeSource({
    url: "https://keskkonnaportaal.ee/file.pdf?private=example#page=26",
    title: "Muu allikas",
  }), {
    title: "Muu allikas",
    url: "https://keskkonnaportaal.ee/file.pdf#page=26",
    parametersOmitted: true,
  });
});

test("checked PDF passages retain separate page identity and rights evidence", () => {
  const docs = officialServiceCatalogueDocuments();
  const page20 = docs.find((doc) => doc.url === `${PDF}#page=20`);
  const page26 = docs.find((doc) => doc.url === PAGE_26);
  assert.ok(page20);
  assert.ok(page26);
  assert.notEqual(sourceComparisonWitnessKey(page20), sourceComparisonWitnessKey(page26));
  assert.equal(deduplicateResults([page20, page26]).length, 2);
  assert.equal(resultMatchesFilters(page26, { source: "official", sort: "newest" }), true);
  const publicItem = publicSearchListing({ items: [page26] }).items[0];
  assert.equal(publicItem.url, PAGE_26);
  assert.ok(publicItem.locator.includes(EU_FOREST_GUIDE_META.licenseUrl));
  assert.equal(sourceCanSupportPublicCitation(page26).eligible, true);
  const witness = sourceCopyWitness(page26);
  assert.equal(witness.reason, null);
  assert.equal(witness.policy.contentKind, "reviewed-extract");
  assert.equal(witness.policy.bodyHash, EU_FOREST_GUIDE_META.sha256);
  assert.equal(witness.policy.rightsReview.status, "reviewed");
  assert.equal(witness.policy.rightsReview.reference, EU_FOREST_GUIDE_META.licenseUrl);
  assert.match(page26.locator, /26/u);
  assert.match(page26.locator, /CC BY 4\.0/u);
  assert.ok(page26.locator.includes(EU_FOREST_GUIDE_META.licenseUrl));
  assert.match(page26.locator, /vabatahtlik/iu);
  assert.match(page26.locator, /Eesti õigusakt/iu);
  assert.equal(page26.evidenceScope, "voluntary-eu-guidance");
  assert.equal(isReviewedEuForestGuidePassage(page26), true);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, url: `${PDF}#page=20` }), false);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, content: `${page26.content} Võõras lisatekst.` }), false);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, _contentHash: "0".repeat(64) }), false);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, locator: "Teine asukoht" }), false);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, _evidenceVersion: "other-version" }), false);
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, _sourcePolicy: {
    ...page26._sourcePolicy, directives: { ...page26._sourcePolicy.directives, noindex: true },
  } }), false);
  assert.equal(isReviewedEuForestGuidePassage(page26, {
    now: Date.parse(EU_FOREST_GUIDE_META.checkedAt) + 367 * 24 * 60 * 60 * 1_000,
  }), false, "expired source review cannot be made current by keeping its copy");
  assert.equal(isReviewedEuForestGuidePassage({ ...page26, _sourcePolicy: {
    ...page26._sourcePolicy, rightsReview: { status: "unreviewed", reference: null },
  } }), false);
  assert.equal(reviewedCatalogueCorpusRecords().some((record) => record.canonical_url.startsWith(PDF)), false,
    "the generic catalogue seed must not erase the PDF's page and rights proof");
});

test("a public search job ranks and cites the checked deadwood passage", async () => {
  const listing = rankedListing(QUERY);
  const source = listing.evidenceCandidates.find((item) => item.url === PAGE_26);
  assert.ok(source, "the actual catalogue and ranker must retain page 26 inside the visible three-page window");
  assert.ok(evidenceDocumentsFromListing({ items: [source] }, { query: QUERY }).length,
    "the real source permission and evidence gates must admit the passage");
  let modelCalled = false;
  let modelVerdict;
  const events = [];
  const run = createSearchJobRun({
    kind: "search",
    scope: { question: QUERY, retrievalQuery: QUERY, page: 1, pageSize: 12, filters: FILTERS },
    clientKey: "fixture",
    acquireSlot: async () => () => {},
    listing: async () => listing,
    publishListing: publicSearchListing,
    emptyListing: () => ({ total: 0, page: 1, pageSize: 12, pageCount: 0, hasMore: false, items: [] }),
    answerSearch: (options) => searchEnvironmentLive(QUERY, {
      ...options,
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack }) => {
        modelCalled = true;
        const sourceEntry = evidencePack.entries.find((entry) => entry.url === PAGE_26);
        assert.ok(sourceEntry, "the actual model pack must name the same reviewed PDF page");
        assert.match(sourceEntry.content, /Lagupuit omab metsaökosüsteemis/u);
        modelVerdict = validateGroundedAnswer({ intro: FACT, intro_citations: [sourceEntry.citation], parts: [] }, draft, modelQuery, evidencePack);
        return {
          ...modelVerdict,
          attempt: { provider: "offline-fixture", status: modelVerdict.answer ? "ready" : "degraded", reason: modelVerdict.rejectionReason || "none" },
        };
      },
    }),
    fallbackAnswer: () => ({ answer: null, sources: [] }),
    blockedPayload: () => ({ searchResults: { total: 0, items: [] }, answer: null }),
    flow: streamListingThenAnswer,
    listingDeadline: (startedAt) => startedAt + 20_000,
    listingWindow: () => 1_000,
    answerDeadline: (now) => now + 20_000,
    transportReserveMs: 250,
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
  assert.equal(modelCalled, true);
  assert.ok(modelVerdict?.answer, modelVerdict?.rejectionDetail);
  const answer = events.find((event) => event.type === "answer")?.payload?.result;
  assert.ok(answer?.answer, "the public job must publish an answer event");
  assert.match(answer.answer.intro, /Lagupuit/u);
  const cited = answer.sources.find((item) => item.url === PAGE_26);
  assert.ok(cited, "the cited page must survive the public job and listing proof");
  assert.ok(answer.answer.introCitations.includes(cited.citation));
  assert.ok(cited.locator.includes(EU_FOREST_GUIDE_META.licenseUrl));
  assert.equal(safeExternalHref(cited.url), PAGE_26);
});

test("a cached reviewed guide citation survives a second detached search job", async () => {
  const listing = rankedListing(QUERY);
  let modelCalls = 0;
  const records = [];
  const runJob = async (currentListing = listing) => {
    const events = [];
    const run = createSearchJobRun({
      kind: "search",
      scope: { question: QUERY, retrievalQuery: QUERY, page: 1, pageSize: 12, filters: FILTERS },
      clientKey: "cache-fixture",
      acquireSlot: async () => () => {},
      listing: async () => currentListing,
      listingRetentionProbe: () => () => true,
      publishListing: publicSearchListing,
      emptyListing: () => ({ total: 0, page: 1, pageSize: 12, pageCount: 0, hasMore: false, items: [] }),
      answerSearch: (options) => searchEnvironmentLive(QUERY, {
        ...options,
        useCache: true,
        recordSearch: async (record) => { records.push(record); return { status: "disabled" }; },
        readCache: async () => null,
        generateAnswer: async (modelQuery, draft, { evidencePack }) => {
          modelCalls += 1;
          const entry = evidencePack.entries.find((candidate) => candidate.url === PAGE_26);
          if (!entry) return {
            answer: null, acceptedClaims: [],
            attempt: { provider: "offline-fixture", status: "degraded", reason: "evidence-insufficient" },
          };
          const intro = "Lagupuit täidab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika.";
          const verdict = validateGroundedAnswer({ intro, intro_citations: [entry.citation], parts: [] }, draft, modelQuery, evidencePack);
          assert.ok(verdict.answer, verdict.rejectionDetail);
          return {
            ...verdict,
            attempt: { provider: "offline-fixture", status: "ready", reason: "none" },
          };
        },
      }),
      fallbackAnswer: () => ({ answer: null, sources: [] }),
      blockedPayload: () => ({ searchResults: { total: 0, items: [] }, answer: null }),
      flow: streamListingThenAnswer,
      listingDeadline: (startedAt) => startedAt + 20_000,
      listingWindow: () => 1_000,
      answerDeadline: (now) => now + 20_000,
      transportReserveMs: 250,
    });
    await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, payload }) });
    return events.find((event) => event.type === "answer")?.payload?.result;
  };
  const first = await runJob();
  assert.ok(first.sources.some((source) => source.url === PAGE_26));
  assert.equal(records[0]?.answerStatus, "ready", `first answer status: ${records[0]?.answerStatus}; provider: ${records[0]?.answerProvider}; attempt: ${records[0]?.attempt?.reason}`);
  const second = await runJob();
  assert.equal(modelCalls, 1, "the second job must use the in-memory cache");
  assert.equal(second.usage_telemetry.status, "cache_hit");
  assert.match(second.answer.intro, /Lagupuit/u);
  const cited = second.sources.find((source) => source.url === PAGE_26);
  assert.ok(cited, "the original reviewed passage must survive cache replay");
  assert.ok(second.answer.introCitations.includes(cited.citation));
  assert.doesNotMatch(JSON.stringify(second), /_sourcePolicy|_catalogueReviewedAt|snapshotHash/u);
  const revoke = (source) => source.url === PAGE_26 ? {
    ...source,
    _sourcePolicy: { ...source._sourcePolicy, rightsReview: { status: "unreviewed", reference: null } },
  } : source;
  const changed = {
    ...listing,
    items: listing.items.map(revoke),
    evidenceCandidates: listing.evidenceCandidates.map(revoke),
  };
  const afterRevocation = await runJob(changed);
  assert.notEqual(afterRevocation.usage_telemetry.status, "cache_hit");
  assert.notEqual(afterRevocation.answer.intro, second.answer.intro);
  assert.ok(!afterRevocation.sources.some((source) => (
    source.url === PAGE_26 && (source.evidenceExcerpt || source.summary)
  )), "a revoked guide must not publish its cached passage");
});
