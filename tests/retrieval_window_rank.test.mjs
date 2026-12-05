import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { pageListingWindow } from "../server/listing_window.mjs";
import { evidenceDocumentsFromListing } from "../server/retrieval_listing.mjs";
import { rankAndDeduplicate, rankPublicSearchCandidates, scoreSearchCandidate } from "../server/retrieval_ranking.mjs";
import { sourceCanSupportPublicCitation, sourceCopyPermission } from "../server/source-registry.mjs";
import { sourceResourceKey } from "../server/source-identity.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";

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
