import assert from 'node:assert/strict';
import test from 'node:test';

import { officialCitationUrlEligibility } from '../server/citation-policy.mjs';
import { EU_FOREST_GUIDE_META } from '../server/eu_forest_guide_data.mjs';
import { isReviewedEuForestGuidePassage } from '../server/eu_forest_guide.mjs';
import { rankPublicSearchCandidates } from '../server/retrieval_ranking.mjs';
import { officialServiceCatalogueDocuments } from '../server/search_catalogue.mjs';

const newPages = [7, 15, 34];
const id = (page) => `eu-forest-guide-page-${page}`;
const rank = (query, documents) => rankPublicSearchCandidates(query, documents);

test('new checked forest paragraphs join ordinary ranking without changing source boundaries', () => {
  const all = officialServiceCatalogueDocuments();
  const prior = all.filter((doc) => !newPages.some((page) => doc.id === id(page)));
  for (const [page, query] of [
    [7, 'Kuidas metsad mõjutavad veeringet ja õhu kvaliteeti?'],
    [15, 'Kuidas puistukihtide mitmekesisus toetab metsaelupaiku?'],
    [34, 'Millised tegurid mõjutavad metsamajandamise majanduslikku elujõulisust?'],
  ]) {
    const source = all.find((doc) => doc.id === id(page));
    assert.ok(source, `missing page ${page}`);
    assert.equal(isReviewedEuForestGuidePassage(source), true);
    assert.equal(officialCitationUrlEligibility(source.url).eligible, true);
    assert.ok(rank(query, all).slice(0, 12).some((doc) => doc.id === source.id), `page ${page} outside first 12`);
  }
  assert.equal(officialCitationUrlEligibility(`${EU_FOREST_GUIDE_META.pdfUrl}#page=99`).eligible, false);
  assert.equal(officialCitationUrlEligibility(`${EU_FOREST_GUIDE_META.pdfUrl.replace('language=et', 'language=en')}#page=7`).eligible, false);

  const ordinary = 'Millist rolli täidab lagupuit metsaökosüsteemis?';
  assert.ok(rank(ordinary, prior).slice(0, 12).some((doc) => doc.id === id(26)));
  assert.ok(rank(ordinary, all).slice(0, 12).some((doc) => doc.id === id(26)));
  for (const query of ['Millised on metsaseaduse raienõuded?', 'Kui suur on Eesti metsamaa pindala riikliku statistika järgi?']) {
    const before = rank(query, prior);
    const after = rank(query, all);
    assert.equal(after[0]?.id, before[0]?.id, query);
    assert.ok(!newPages.some((page) => after[0]?.id === id(page)), query);
  }
});
