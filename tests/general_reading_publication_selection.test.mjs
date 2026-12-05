import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidencePack, evidencePackMatchesSources, externalModelEvidencePack, selectGeneralReadingSources } from "../server/evidence-pack.mjs";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { sourceResourceKey, sourceWitnessKey } from "../server/source-identity.mjs";

const question = "Kuidas toetab lagupuit metsa elurikkust?";
const pages = reviewedEuForestGuideDocuments();
const broad = pages.find(({ id }) => id === "eu-forest-guide-page-7");
const specific = pages.find(({ id }) => id === "eu-forest-guide-page-26");

// Both witnesses are actually reviewed extracts from the same publication.
test("the ordinary model pack keeps the best eligible page of a publication", () => {
  assert.equal(sourceResourceKey(broad.url), sourceResourceKey(specific.url));
  assert.notEqual(sourceWitnessKey(broad), sourceWitnessKey(specific));
  const listing = rankPublicSearchCandidates(question, [broad, specific], {
    filters: { source: "all", category: "", year: null, sort: "relevance" },
  });
  assert.ok(listing.some(({ id }) => id === broad.id));
  assert.ok(listing.some(({ id }) => id === specific.id));
  assert.equal(selectGeneralReadingSources(question, [broad])[0]?.id, broad.id);
  assert.equal(selectGeneralReadingSources(question, [specific])[0]?.id, specific.id);

  const selected = selectGeneralReadingSources(question, [broad, specific]);
  assert.deepEqual(selected.map(({ id }) => id), [specific.id]);
  const pack = buildEvidencePack({
    sources: selected.map((source, index) => ({ ...source, citation: index + 1 })),
    query: question,
    plan: { kind: "general-passage-reading" },
  });
  assert.equal(pack.entries.length, 1);
  assert.equal(pack.entries[0].url, specific.url);
  assert.equal(pack.entries[0].locator.replace(/\s+/gu, " "), specific.locator);
  assert.ok(pack.entries[0].content.includes("Lagupuit omab metsaökosüsteemis olulist rolli"));
  assert.ok(pack.entries[0].content.length <= 700);
});

test("duplicate and denied witnesses do not hide an eligible page", () => {
  const denied = { ...specific, _sourcePolicyBinding: "not-the-reviewed-policy" };
  assert.deepEqual(selectGeneralReadingSources(question, [denied, specific, specific]).map(({ id }) => id), [specific.id]);
});

const considerations = "Mida arvestatakse looduslähedases metsamajandamises?";
const page = (number) => pages.find(({ id }) => id === `eu-forest-guide-page-${number}`);

test("the model pack retains a distinct relevant chapter when one publication has four competing pages", () => {
  const candidates = [page(28), page(34), page(40), page(13)];
  assert.ok(candidates.every((candidate) => selectGeneralReadingSources(considerations, [candidate]).length === 1));
  assert.equal(new Set(candidates.map(({ url }) => sourceResourceKey(url))).size, 1);
  assert.equal(new Set(candidates.map(sourceWitnessKey)).size, 4);

  const selected = selectGeneralReadingSources(considerations, candidates);
  assert.equal(selected.length, 3);
  assert.ok(selected.includes(page(13)));
  assert.equal(new Set(selected.map(sourceWitnessKey)).size, 3);

  const sources = selected.map((source, index) => ({ ...source, citation: index + 1 }));
  const pack = buildEvidencePack({ sources, query: considerations, plan: { kind: "general-passage-reading" } });
  assert.ok(evidencePackMatchesSources(pack, sources));
  const external = externalModelEvidencePack(pack, sources);
  assert.ok(external);
  assert.equal(external.entries.length, 3);
  assert.equal(new Set(external.entries.map(({ url }) => sourceResourceKey(url))).size, 1);
  for (const entry of external.entries) {
    const source = sources.find(({ citation }) => citation === entry.citation);
    assert.equal(entry.url, source.url);
    assert.equal(entry.locator.replace(/\s+/gu, " "), source.locator);
    assert.ok(source.content.includes(entry.content));
    assert.ok(entry.content.length > 0 && entry.content.length <= 700);
  }
  const overview = external.entries.find(({ url }) => url === page(13).url);
  assert.ok(overview.content.includes("ökosüsteemi toimimise ja vastupanuvõime kaitsmisele"));
  assert.ok(overview.content.includes("tehnilisi, majanduslikke ja sotsiaalseid kaalutlusi"));
});

test("repeated pages and unverified fragments cannot fill a spare reading slot", () => {
  const first = page(28);
  const second = page(13);
  const firstSentence = second.content.slice(0, second.content.indexOf(".") + 1);
  const overlapping = { ...second, summary: firstSentence, content: firstSentence };
  const forgedPage = { ...second, url: second.url.replace("#page=13", "#page=777") };
  const trackingFragment = { ...second, url: `${second.url}&utm_source=tracking` };
  const denied = { ...page(34), _sourcePolicyBinding: "not-the-reviewed-policy" };
  assert.equal(selectGeneralReadingSources(considerations, [overlapping]).length, 1);
  assert.equal(sourceWitnessKey(overlapping), sourceWitnessKey(second));
  const selected = selectGeneralReadingSources(considerations, [
    first, first, overlapping, forgedPage, trackingFragment, denied, second, second,
  ]);
  assert.equal(selected.length, 2);
  assert.ok(selected.includes(first));
  assert.ok(selected.includes(second));
  assert.ok(!selected.includes(forgedPage));
  assert.ok(!selected.includes(trackingFragment));
  assert.ok(!selected.includes(denied));
  assert.ok(!selected.includes(overlapping));
});

test("another relevant publication is selected before extra pages of a reviewed work", () => {
  const query = "Kuidas mõjutab metsamajandamine elurikkust?";
  const other = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-condition-review");
  assert.equal(selectGeneralReadingSources(query, [other]).length, 1);
  const selected = selectGeneralReadingSources(query, [page(28), page(34), page(40), page(13), other]);
  assert.ok(selected.includes(other));
  assert.equal(new Set(selected.map(({ url }) => sourceResourceKey(url))).size, 2);
  assert.ok(selected.length <= 3);
});

