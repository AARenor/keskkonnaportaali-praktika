import assert from "node:assert/strict";
import test from "node:test";
import { verifiedListingWitnesses } from "../scripts/evaluation_listing_witness.mjs";
import { publishedYear } from "../scripts/audit_listing_year.mjs";

const source = { url: "https://www.riigiteataja.ee/akt/123", locator: "§ 2", listingRank: 3, listingPage: 2, listingWindowId: "window-a" };
const first = { url: "https://www.riigiteataja.ee/akt/123", locator: "§ 1" };
const listing = { page: 1, pageSize: 2, pageCount: 3, windowId: "window-a", queryRevision: "rev-a", items: [first] };
const page = { page: 2, pageSize: 2, pageCount: 3, windowId: "window-a", queryRevision: "rev-a", items: [source] };

test("independent page fetch verifies exact witness and rank", async () => {
  const calls = [];
  const found = await verifiedListingWitnesses([source], listing, async (number) => { calls.push(number); return page; });
  assert.equal(found.has(source), true);
  assert.deepEqual(calls, [2]);
});

test("the final retained rank is independently verified on page three", async () => {
  const claimed = { ...source, listingRank: 150, listingPage: 3 };
  const firstPage = { ...listing, pageSize: 50 };
  const thirdPage = { ...page, page: 3, pageSize: 50, items: [...Array(49).fill(first), claimed] };
  const calls = [];
  const found = await verifiedListingWitnesses([claimed], firstPage, async (number) => {
    calls.push(number);
    return thirdPage;
  });
  assert.equal(found.has(claimed), true);
  assert.deepEqual(calls, [3]);
});

test("the machine publication year takes precedence over a contradictory display label", () => {
  assert.equal(publishedYear({ publicationYear: 2024, published: "Koostatud 2009" }), 2024);
  assert.equal(publishedYear({ published: "Koostatud 2009" }), 2009);
  assert.equal(publishedYear({ publicationYear: "2024", published: "Koostatud 2009" }), null);
});

test("wrong rank, different section, stale window and page four never establish a witness", async () => {
  for (const [candidate, returned] of [
    [{ ...source, listingRank: 4 }, page],
    [source, { ...page, items: [first] }],
    [source, { ...page, windowId: "window-b" }],
    [{ ...source, listingRank: 7, listingPage: 4 }, page],
  ]) {
    const calls = [];
    const found = await verifiedListingWitnesses([candidate], listing, async (number) => { calls.push(number); return returned; });
    assert.equal(found.has(candidate), false);
    if (candidate.listingPage === 4) assert.deepEqual(calls, []);
  }
});

test("a page one witness needs no extra request", async () => {
  const found = await verifiedListingWitnesses([first], listing, async () => { throw new Error("unexpected fetch"); });
  assert.equal(found.has(first), true);
});


test("a false first page position is not rescued by the right witness elsewhere on that page", async () => {
  const claimed = { ...first, listingRank: 2, listingPage: 1, listingWindowId: "window-a" };
  const found = await verifiedListingWitnesses([claimed], listing, async () => { throw new Error("unexpected fetch"); });
  assert.equal(found.has(claimed), false);
});