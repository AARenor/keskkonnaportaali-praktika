import assert from 'node:assert/strict';
import test from 'node:test';

import { isReviewedEuForestGuidePassage, reviewedEuForestGuideDocuments, reviewedEuForestDescriptions } from '../server/eu_forest_guide.mjs';

const source = (page) => reviewedEuForestGuideDocuments().find((item) => item.url.endsWith(`#page=${page}`));

test('descriptive annotations remain literal and bound to the reviewed source', () => {
  for (const [page, subject] of [[23, 'elupaigapuud'], [24, 'seened']]) {
    const record = source(page);
    const descriptions = reviewedEuForestDescriptions(record);
    assert.equal(descriptions.length, 1);
    assert.equal(descriptions[0].subject, subject);
    assert.equal(descriptions[0].spans.length, page === 23 ? 2 : 1);
    assert.ok(descriptions[0].spans.every((span) => /[.!?]$/u.test(span)));
    assert.ok(record.content.includes(subject));
    assert.ok(descriptions[0].spans.every((span) => record.content.includes(span)));
    assert.equal(isReviewedEuForestGuidePassage(record), true);
    assert.deepEqual(reviewedEuForestDescriptions({ ...record, locator: `${record.locator} changed` }), []);
    assert.deepEqual(reviewedEuForestDescriptions({ ...record, content: 'invented text', summary: '' }), []);
    assert.deepEqual(reviewedEuForestDescriptions({ ...record, descriptiveFacts: [{ subject: 'fabricated', spans: descriptions[0].spans }] }), []);
    assert.deepEqual(reviewedEuForestDescriptions(record, { now: Date.parse('2030-01-01T00:00:00Z') }), []);
    assert.deepEqual(reviewedEuForestDescriptions({ ...record, content: descriptions[0].spans[0], summary: '' }), []);
  }
  assert.deepEqual(reviewedEuForestDescriptions(source(26)), []);
});
