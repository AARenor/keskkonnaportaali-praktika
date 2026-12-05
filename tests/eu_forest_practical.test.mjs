import assert from 'node:assert/strict';
import test from 'node:test';

import { officialCitationUrlEligibility } from '../server/citation-policy.mjs';
import { isReviewedEuForestGuidePassage } from '../server/eu_forest_guide.mjs';
import { rankPublicSearchCandidates } from '../server/retrieval_ranking.mjs';
import { evidenceDocumentsFromListing, publicSearchListing } from '../server/retrieval_listing.mjs';
import { officialServiceCatalogueDocuments } from '../server/search_catalogue.mjs';

const questions = [
  [23, 'Millised puude tunnused loovad metsaliikidele elupaiku?'],
  [27, 'Milliseid asjaolusid arvestada metsas lagupuidu hulga valikul?'],
  [31, 'Kuidas arvestada sõraliste mõju metsa uuendamisele?'],
];

test('reviewed practical guidance reaches ordinary ranked public listings', () => {
  const catalogue = officialServiceCatalogueDocuments();
  for (const [page, query] of questions) {
    const items = rankPublicSearchCandidates(query, catalogue).slice(0, 12);
    const expected = `eu-forest-guide-page-${page}`;
    const source = items.find((item) => item.id === expected);
    assert.ok(source, `page ${page} is not in the visible ranked window`);
    assert.equal(isReviewedEuForestGuidePassage(source), true);
    assert.equal(officialCitationUrlEligibility(source.url).eligible, true);
    const listing = { total: items.length, page: 1, pageSize: 12, items };
    const visible = publicSearchListing(listing).items.find((item) => item.id === expected);
    assert.ok(visible?.summary, `page ${page} has no permitted visible text`);
    assert.match(visible.locator, /CC BY 4\.0/u);
    const admitted = evidenceDocumentsFromListing(listing, { query }).find((item) => item.id === expected);
    assert.ok(admitted?.content, `page ${page} has no permitted evidence text`);
  }
});
