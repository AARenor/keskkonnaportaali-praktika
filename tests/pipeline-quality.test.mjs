import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPortalDraft, searchEnvironmentLive } from '../server/pipeline.mjs';
import { comparisonAnswersQuery, directEvidenceExtract } from '../server/search_answer_evidence.mjs';
import { publicResponse } from '../server/search_public_response.mjs';
import { officialServiceCatalogueDocuments } from '../server/search_catalogue.mjs';
import { publicSearchItem } from '../server/corpus_runtime.mjs';
import { observeSourcePolicy } from '../server/source_policy.mjs';
import { sourceResourceKey } from '../server/source-identity.mjs';
import { namesDefinitionTerm } from '../server/answer_coverage.mjs';
import { reviewedEuForestGuideDocuments } from '../server/eu_forest_guide.mjs';
import { validateGroundedAnswer } from '../server/llm_answer_validation.mjs';
import { externalModelEvidencePack } from '../server/evidence-pack.mjs';
import { streamListingThenAnswer } from '../server/http-stream.mjs';
import { pageListingWindow } from '../server/listing_window.mjs';
import { publicSearchListing } from '../server/retrieval_listing.mjs';
import { createSearchJobRun } from '../server/search_job_runner.mjs';

const soilQuestion = 'Mis on metsamuld?';
const stockOverview = officialServiceCatalogueDocuments().find(source => source.id === 'forest-stock-stable');

async function searchVisibleDefinition(items, generateAnswer = async () => ({
  answer: null, acceptedClaims: [], attempt: { status: 'disabled', reason: 'disabled' },
})) {
  return searchEnvironmentLive(soilQuestion, {
    searchResults: { total: items.length, items },
    useCache: false,
    retainRequest: false,
    generateAnswer,
  });
}

test('a specific forest definition cannot borrow certified national totals', async () => {
  assert.equal(namesDefinitionTerm(soilQuestion, stockOverview.summary, undefined, { deterministicEvidence: true }), false);
  const result = await searchVisibleDefinition([stockOverview]);
  assert.equal(result.answer.eyebrow, 'Vastust ei leitud');
  assert.deepEqual(result.answer.introCitations, []);
  assert.deepEqual(result.answer.parts, []);
});

const soilGuide = reviewedEuForestGuideDocuments().find(source => source.id === 'eu-forest-guide-page-24');
const soilDefinition = 'Metsamuld on omaette ökosüsteem.';
const listingFilters = { source: 'all', category: '', year: null, sort: 'relevance' };

function soilListing(guideRank) {
  const directory = officialServiceCatalogueDocuments();
  const firstPage = [stockOverview, ...[
    'forest-area', 'forest-condition-review', 'metsainfo-hetkeseis', 'smi', 'forest-smi-2025-tables',
    'forest-smi-2025-presentation', 'forest-smi-2024-summary', 'increment-method',
    'protected-forest-share', 'forest-yearbook-overview', 'forest-smi-methodology-20-years',
  ].map(id => directory.find(source => source.id === id))];
  assert.ok(firstPage.every(Boolean));
  const seen = new Set([...firstPage, soilGuide].map(source => sourceResourceKey(source.url)));
  const ranked = [...firstPage];
  for (const source of directory) {
    const key = sourceResourceKey(source.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ranked.push(source);
    if (ranked.length === 36) break;
  }
  assert.equal(ranked.length, 36);
  ranked.splice(guideRank - 1, 0, soilGuide);
  const pager = pageListingWindow(ranked, { total: ranked.length });
  return {
    ...pager, total: ranked.length, page: 1, pageSize: 12, windowId: 'offline-definition-window',
    appliedFilters: listingFilters, evidenceCandidates: ranked.slice(0, pager.pageCount * 12),
  };
}

async function readRetainedDefinition(guideRank) {
  const listing = soilListing(guideRank);
  const events = [];
  const proposals = [];
  const run = createSearchJobRun({
    kind: 'search',
    scope: { question: soilQuestion, retrievalQuery: soilQuestion, page: 1, pageSize: 12, filters: listingFilters },
    clientKey: 'offline-definition', acquireSlot: async () => () => undefined,
    listing: async () => listing, listingRetentionProbe: value => value === listing ? () => true : null,
    publishListing: publicSearchListing, emptyListing: () => assert.fail('unexpected empty listing'),
    flow: streamListingThenAnswer, listingDeadline: start => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: start => start + 5_000,
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected answer fallback: ${reason}`),
    answerSearch: options => searchEnvironmentLive(soilQuestion, {
      ...options, useCache: false, retainRequest: false,
      generateAnswer: async (query, draft, { evidencePack, singlePassageAttempt }) => {
        const externalPack = externalModelEvidencePack(evidencePack, draft.sources);
        const entry = externalPack?.entries.find(source => source.url === soilGuide.url && source.content.includes(soilDefinition));
        proposals.push({ source: entry?.url, singlePassageAttempt, sourceCount: externalPack?.entries.length });
        if (!entry) {
          return { answer: null, acceptedClaims: [], attempt: { status: 'degraded', reason: 'evidence-insufficient' } };
        }
        const validation = validateGroundedAnswer({
          intro: soilDefinition, intro_citations: [entry.citation], parts: [],
        }, draft, query, externalPack);
        assert.equal(validation.answer?.intro, soilDefinition, validation.rejectionDetail);
        return { ...validation, attempt: { provider: 'offline-fixture', status: 'ready', reason: 'none' } };
      },
    }),
  });
  await run({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  const first = events.find(event => event.type === 'results')?.searchResults;
  assert.equal(first?.pageCount, 3);
  assert.equal(first.items.length, 12);
  assert.equal(first.items[0].url, stockOverview.url);
  assert.ok(first.items.every(source => source.url !== soilGuide.url));
  assert.equal(events.at(-1)?.type, 'answer');
  return { result: events.at(-1).result, proposals };
}

test('a reviewed forest soil definition at rank 13 reaches the public answer from the retained page', async () => {
  const deterministic = { deterministicEvidence: true };
  assert.equal(namesDefinitionTerm(soilQuestion, soilDefinition, undefined, deterministic), true);
  assert.equal(namesDefinitionTerm(soilQuestion, 'Metsamulda kirjeldatakse omaette ökosüsteemina.', undefined, deterministic), true);
  const { result, proposals } = await readRetainedDefinition(13);
  assert.equal(proposals.length, 1, JSON.stringify(result.answerAttempt));
  assert.equal(proposals[0].source, soilGuide.url, JSON.stringify(proposals));
  assert.ok(proposals[0].sourceCount <= 10);
  assert.equal(result.answer.intro, soilDefinition);
  assert.deepEqual(result.answer.introCitations, [1]);
  assert.equal(result.sources[0].url, soilGuide.url);
  assert.equal(result.sources[0].listingPage, 2);
  assert.equal(result.sources[0].listingRank, 13);
  assert.equal(result.sources[0].listingWindowId, 'offline-definition-window');
});

test('a definition outside the retained pages does not make broad results into an answer', async () => {
  const { result, proposals } = await readRetainedDefinition(37);
  assert.ok(proposals.every(proposal => proposal.source === undefined));
  assert.equal(result.answer.eyebrow, 'Vastust ei leitud');
  assert.deepEqual(result.answer.introCitations, []);
  assert.deepEqual(result.answer.parts, []);
});

test('a national forest quantity is not subject to the definition guard', () => {
  assert.equal(namesDefinitionTerm('Kui palju metsa Eestis on?', stockOverview.summary, undefined, {
    deterministicEvidence: true,
  }), true);
});

test('open explanations retain distinct equally relevant evidence without unrelated page context', () => {
  const cause = 'Radoon on ohtlik, sest selle radioaktiivsed laguproduktid kahjustavad hingamisel kopse.';
  const consequence = 'Radoon on ohtlik eelkõige pikaajalisel kokkupuutel, mis suurendab kopsuvähi riski.';
  const unrelated = 'Radooni teemalisel seminaril tutvustatakse mõõteriistade uut kataloogi.';
  const extract = directEvidenceExtract('Miks on radoon ohtlik?', {
    summary: cause,
    content: [cause, consequence, unrelated].join(' '),
  }, null, { requireSubject: true });
  assert.ok(extract.includes(cause));
  assert.ok(extract.includes(consequence));
  assert.ok(!extract.includes(unrelated));
  assert.equal(extract.split(cause).length - 1, 1, 'summary and body duplication must not repeat a fact');
});

test('a rhetorical question is never the answer lead', () => {
  const meta = 'Kui meie eelmine blogipostitus rääkis sellest, kuidas netojuurdekasvu ja raie tasakaal on vaid üks jätkusuutlikku metsamajandust kirjeldav näitaja, siis tänases sissekandes selgitame, mida tähendab jätkusuutlik raiemaht?';
  const answer = 'Jätkusuutlik metsamajandus tähendab metsade majandamist viisil, mis hoiab alles nende mitmekesisuse, tootlikkuse ja uuenemisvõime.';
  const extract = directEvidenceExtract('Mis on jätkusuutlik metsamajandus?', {
    summary: meta,
    content: [meta, answer].join(' '),
  }, null, { requireSubject: true });
  assert.doesNotMatch(extract, /blogipostitus|selgitame, mida tähendab/u);
  assert.match(extract, /mitmekesisuse|tootlikkuse/u);
});

test('a page heading is not the answer to a broad question', () => {
  const heading = 'Kuidas metsaloodus, loomad ja linnud talvel elavad?';
  const body = 'Eesti metsades elavad paljud linnud, näiteks metsis, rähn ja käbilind.';
  const extract = directEvidenceExtract('Millised linnud elavad Eesti metsades?', {
    summary: heading,
    content: [heading, body].join(' '),
  }, null, { requireSubject: true });
  assert.doesNotMatch(extract, /\?/u);
  assert.match(extract, /metsis, rähn ja käbilind/u);
});

test('a focused measurement keeps the requested value instead of appending neighboring years', () => {
  const extract = directEvidenceExtract('jäätmete ringlussevõtu määr 2023', {
    summary: 'Olmejäätmete ringlussevõtu määr oli 2022. aastal 32%.',
    content: 'Olmejäätmete ringlussevõtu määr oli 2023. aastal 38%.',
  });
  assert.match(extract, /2023.*38%/u);
  assert.doesNotMatch(extract, /2022|32%/u);
});

test('a risk question answers the health effect rather than describing the guide', () => {
  const source = officialServiceCatalogueDocuments().find(document => document.id === 'radon-guidance');
  assert.ok(source);
  const extract = directEvidenceExtract('Miks on radoon ohtlik?', source, null, { requireSubject: true });
  assert.match(extract, /sissehingami[\s\S]*kopsuväh/iu);
  assert.doesNotMatch(extract, /juhend selgitab|seminar/iu);
});

// A hydrated row becomes answer evidence only while it carries the source use
// witness of the read that produced it: the witness has to be observed at the
// row's fetch time and it has to bind the stored body hash. Without it the same
// row is link metadata only, which is the safeguard under test elsewhere. The
// fixture keeps the publisher's extracted text and no separate raw response, so
// the read is observed over that text and the two digests both name it.
async function currentFactCheckSource() {
  const row = JSON.parse(await readFile(new URL('./fixtures/forest-fact-check-article.json', import.meta.url), 'utf8'));
  const observedAt = new Date().toISOString();
  const readHash = createHash('sha256').update(row.content).digest('hex');
  assert.equal(row.content_hash, readHash, 'the fixture hash names the body it stores');
  const sourcePolicy = observeSourcePolicy({
    requestedUrl: row.canonical_url,
    finalUrl: row.canonical_url,
    observedAt,
    contentKind: 'fetched-html',
    bodyHash: readHash,
    artifactHash: row.content_hash,
    robotsObservation: {
      status: 'allowed',
      origin: new URL(row.canonical_url).origin,
      checkedAt: observedAt,
    },
    html: row.content,
  });
  assert.equal(sourcePolicy.use.answerEvidence, true, 'the observed decision still permits evidence');
  return publicSearchItem({
    ...row,
    source_key: 'official-page-hydration',
    fetched_at: observedAt,
    metadata: {
      hydrated: true,
      source_kind: 'official-page-hydration',
      source_policy: sourcePolicy,
      sourceResourceKey: sourceResourceKey(row.canonical_url),
    },
  }, true);
}

test('a fact-check answer keeps the source response, disputed headings and historical qualification', async () => {
  const source = await currentFactCheckSource();
  const query = 'Millised on levinud valeväited Eesti metsa kohta?';
  const draft = await createPortalDraft(query, {
    deadlineAt: Date.now(),
    searchResults: { total: 1, items: [source] },
  });
  const response = publicResponse(draft);
  assert.match(response.answer.intro, /^Väide:[\s\S]*10 aasta/iu);
  assert.match(response.answer.parts[0].text, /mingit krahhi aga oodata ei ole/iu);
  assert.equal(response.clarification, null);
  assert.ok(response.answer.introCitations.length);
  const registry = response.answer.parts.find(part => /Väide:[\s\S]*Metsaregistrile/iu.test(part.title));
  assert.ok(registry, 'the allegation is explicitly labeled, not published as the correction');
  assert.match(registry.text, /andmed on korrektsed[\s\S]*metoodikate erinevus/iu);
  assert.doesNotMatch(registry.text, /Metsaregistrile esitatakse valeandmeid/iu);
  const international = response.answer.parts.find(part => /Forest Europe/iu.test(part.title));
  assert.ok(international);
  assert.match(international.text, /59[\s\S]*61[\s\S]*klapivad/iu);
  assert.match(response.answer.note, /17\.03\.2023/);
  assert.match(response.answer.note, /mitte[\s\S]*tänase metsaseisu/iu);
  assert.equal(response.sources[0].url, source.url);
  assert.ok(response.sources[0].evidenceExcerpt.includes(registry.text.split('. ')[0]));
});

test('a sustainability correction does not stand in for a dated growth and harvest comparison', () => {
  const source = officialServiceCatalogueDocuments().find(document => document.id === 'forest-balance-kaur-methodology');
  assert.ok(source);
  const conceptual = 'Suurem juurdekasvu number tõestab automaatselt kestliku metsamajanduse';
  const dated = 'Kas 2023. aasta kogu juurdekasv oli raiemahust suurem ja kas see tõestab automaatselt kestlikku metsamajandust?';
  const yearless = 'Kas kogu juurdekasv oli raiemahust suurem ja kas see tõestab automaatselt kestlikku metsamajandust?';
  assert.equal(comparisonAnswersQuery(conceptual, source.content, 'forest-harvest-balance'), true);
  assert.equal(comparisonAnswersQuery(dated, source.content, 'forest-harvest-balance'), false);
  assert.equal(comparisonAnswersQuery(yearless, source.content, 'forest-harvest-balance'), false);
});

test('fact-check rendering cannot recycle a forest overview or an excluded historical source', async () => {
  const query = 'Millised on levinud valeväited Eesti metsa kohta?';
  const overview = officialServiceCatalogueDocuments().find(source => source.id === 'forest-area');
  const draft = await createPortalDraft(query, {
    deadlineAt: Date.now(),
    searchResults: { total: 1, items: [overview] },
  });
  assert.equal(draft.evidence.answerable, false);
  assert.deepEqual(draft.answer.introCitations, []);
  const source = await currentFactCheckSource();
  const filters = { source: 'all', category: '', year: 2026, sort: 'relevance' };
  const filtered = await searchEnvironmentLive(query, {
    useCache: false, filters,
    searchResults: { total: 1, items: [source], appliedFilters: filters },
  });
  assert.ok(!filtered.sources.some(candidate => candidate.url === source.url));
  assert.deepEqual(filtered.answer.introCitations, []);
});
