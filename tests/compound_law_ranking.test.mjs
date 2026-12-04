import assert from "node:assert/strict";
import test from "node:test";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

const now = Date.now();
const freshness = { requiresSourceTimestamp: true, maxAgeMs: 24 * 60 * 60 * 1_000 };
const law = (anchor, content, overrides = {}) => ({
  id: `law-metsaseadus-${anchor}`,
  title: `Metsaseadus § ${anchor === "para29" ? "29" : "3"}`,
  summary: "Metsaseadus",
  content,
  organization: "Riigi Teataja",
  type: "Kehtiv õigusakt",
  url: `https://www.riigiteataja.ee/akt/MS#${anchor}`,
  locator: `Metsaseadus ${anchor}`,
  sourceTier: "official",
  retrieval: "official-service-directory",
  evidencePolicy: "versioned",
  _answerEvidenceEligible: true,
  _evidenceVersion: "test-current-law",
  _evidenceStatusAt: new Date(now).toISOString(),
  freshness,
  _lawSection: true,
  ...overrides,
});
const clearcutLaw = law("para29", "(1) Lageraie korral raiutakse raielangil kõik puud raie algusest arvates ühe aasta jooksul. (4) Lageraie on lubatud puistus, mis vastab vanuse või diameetri tingimustele.");
const forestLaw = law("para3", "(1) Mets on ökosüsteem, mis koosneb metsaalast ja seda hõlmavast elustikust. (2) Metsamaa on maa-ala, mille pindala ja puude kõrgus ning võrade liitus vastavad seaduse tingimustele. (3) Metsamaaks ei loeta seaduses nimetatud muid maa-alasid.");
const notice = officialServiceCatalogueDocuments().find((source) => source.id === "forest-notice-guidance");
assert.ok(notice);

test("a two-question listing retains the available focused law and notice guide", () => {
  const query = "Mis on lageraie ja millal on vaja metsateatist?";
  const ranked = rankPublicSearchCandidates(query, [notice], { intentDocuments: [notice, clearcutLaw], now });
  const visible = ranked.slice(0, 12);
  assert.ok(visible.some((source) => source.id === notice.id));
  assert.ok(visible.some((source) => source.id === clearcutLaw.id && /Lageraie korral raiutakse/u.test(source.content)));
});

test("two definitions from one legal section keep the whole section", () => {
  const query = "Mis on mets? Mida tähendab metsamaa?";
  const ranked = rankPublicSearchCandidates(query, [], { intentDocuments: [forestLaw], now });
  const section = ranked.find((source) => source.id === forestLaw.id);
  assert.match(section?.content || "", /Mets on ökosüsteem/u);
  assert.match(section.content, /Metsamaa on maa-ala/u);
});

test("compound legal promotion respects stale evidence and the selected source filter", () => {
  const query = "Mis on lageraie ja millal on vaja metsateatist?";
  const staleLaw = { ...clearcutLaw, _evidenceStatusAt: new Date(now - 48 * 60 * 60 * 1_000).toISOString() };
  const stale = rankPublicSearchCandidates(query, [notice], { intentDocuments: [notice, staleLaw], now });
  assert.equal(stale.some((source) => source.id === clearcutLaw.id), false);
  const filtered = rankPublicSearchCandidates(query, [notice], {
    intentDocuments: [notice, clearcutLaw], now, filters: { category: notice.type },
  });
  assert.equal(filtered.some((source) => source.id === clearcutLaw.id), false);
});
