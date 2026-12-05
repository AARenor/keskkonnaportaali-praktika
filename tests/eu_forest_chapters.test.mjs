import assert from 'node:assert/strict';
import test from 'node:test';

import { officialCitationUrlEligibility } from '../server/citation-policy.mjs';
import { isReviewedEuForestGuidePassage, reviewedEuForestGuideDocuments } from '../server/eu_forest_guide.mjs';
import { SOURCE_EVIDENCE_COPY_CHARS, sourceCopyWitness } from '../server/source-registry.mjs';
import { rankPublicSearchCandidates } from '../server/retrieval_ranking.mjs';
import { evidenceDocumentsFromListing, publicSearchListing } from '../server/retrieval_listing.mjs';
import { officialServiceCatalogueDocuments } from '../server/search_catalogue.mjs';

const originalPdf = 'https://op.europa.eu/o/opportal-service/download-handler?identifier=2d1a6e8f-8cda-11ee-8aa6-01aa75ed71a1&format=pdf&language=et&productionSystem=cellar&part=';
const originalHash = '4418a7aaead5438dbc57b483d2a51569a620add77082a7df78ed73978b08bdfc';
const newPages = [10, 25, 67, 69];

test('expanded editorial paragraphs preserve unique reviewed page and rights bindings', () => {
  const records = reviewedEuForestGuideDocuments();
  for (const page of newPages) {
    const matching = records.filter((record) => record.url === `${originalPdf}#page=${page}`);
    assert.equal(matching.length, 1, `page ${page}`);
    const record = matching[0];
    assert.equal(isReviewedEuForestGuidePassage(record), true);
    assert.equal(officialCitationUrlEligibility(record.url).eligible, true);
    assert.equal(sourceCopyWitness(record).policy.bodyHash, originalHash);
    assert.equal(sourceCopyWitness(record).policy.rightsReview.status, 'reviewed');
    assert.ok(record.content.length <= SOURCE_EVIDENCE_COPY_CHARS);
    assert.match(record.locator, /CC BY 4\.0/u);
  }
});

test('independent learning questions reach new visible and permitted evidence', () => {
  const catalogue = officialServiceCatalogueDocuments();
  for (const [page, query] of [
    [25, 'Kuidas kaldamets aitab jõgede elustikku?'],
    [67, 'Kuidas saab boreaalses metsas uuenduse viise ühendada?'],
    [10, 'Kuidas metsamajanduses ühendada elurikkuse säilitamist puidutootmisega?'],
    [69, 'Kuidas mõjutab alustaimestiku säilitamine metsas pesitsevaid loomi?'],
    [69, 'Miks metsas alustaimestiku eemaldamist vältida?'],
  ]) {
    const items = rankPublicSearchCandidates(query, catalogue).slice(0, 36);
    const id = `eu-forest-guide-page-${page}`;
    assert.ok(items.some((item) => item.id === id), `page ${page} outside the visible window for ${query}`);
    const listing = { total: items.length, page: 1, pageSize: 36, items };
    assert.ok(publicSearchListing(listing).items.find((item) => item.id === id)?.summary);
    assert.ok(evidenceDocumentsFromListing(listing, { query }).find((item) => item.id === id)?.content);
  }
});
