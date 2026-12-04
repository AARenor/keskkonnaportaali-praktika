import assert from "node:assert/strict";
import test from "node:test";
import { askedLawTerm, focusedLawSection } from "../server/law-texts.mjs";
import { analyzeQueryIntent, supportsIntentConcept } from "../server/query_intent.mjs";
import { queryTerms } from "../server/search_query_terms.mjs";

const clearcutLaw = {
  id: "metsaseadus-29",
  url: "https://www.riigiteataja.ee/akt/MS#para29",
  title: "Metsaseadus § 29. Lageraie",
  _lawSection: true,
  content: "(1) Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud seemnepuud, elujõuline järelkasv ja säilikpuud. (4) Lageraie on lubatud puistus, mis vastab vähemalt ühele järgmistest tingimustest.",
};

test("plain language requests select the cited statutory definition, not permission", () => {
  for (const query of [
    "Mida tähendab lageraie lihtsas keeles?",
    "Lühidalt: mis on lageraie?",
    "Selgita palun lihtsate sõnadega lageraiet.",
    "Lageraie: mida see tähendab tavakeeles?",
  ]) {
    const source = focusedLawSection(query, [clearcutLaw]);
    assert.equal(source?.url, clearcutLaw.url, query);
    assert.match(source._lawDefinition, /ühe aasta jooksul/u, query);
    assert.doesNotMatch(source.content, /on lubatud/u, query);
  }
});

test("discovery does not search for the vocabulary of a style hint", () => {
  assert.deepEqual(queryTerms("Mida tähendab lageraie lihtsas keeles?"), queryTerms("Mida tähendab lageraie?"));
});

test("generic legal definitions ignore style hints without dropping another subject", () => {
  assert.deepEqual(askedLawTerm("Mida tähendab turberaie arusaadavas keeles?"), ["turberaie"]);
  assert.deepEqual(askedLawTerm("Lühidalt: mida tähendab turberaie?"), ["turberaie"]);
  assert.equal(askedLawTerm("Mida tähendab turberaie ja lageraie lihtsas keeles?"), null);
});

test("questions asking what is called a term select its legal definition", () => {
  const query = "Mis tegevust nimetatakse lageraieks?";
  const source = focusedLawSection(query, [clearcutLaw]);
  assert.equal(source?.url, clearcutLaw.url);
  assert.match(source._lawDefinition, /ühe aasta jooksul/u);
  assert.deepEqual(queryTerms(query), queryTerms("lageraie"));
  assert.deepEqual(askedLawTerm("Mida nimetatakse turberaieks?"), ["turberaie"]);
});

test("naming a term does not discard other subjects, dates, or permission", () => {
  const multiple = "Mis tegevust nimetatakse lageraieks ja turberaieks?";
  assert.equal(analyzeQueryIntent(multiple).intent, "definition");
  assert.equal(focusedLawSection(multiple, [clearcutLaw]), null);

  const dated = "Mis tegevust nimetatakse lageraieks 2026. aastal?";
  assert.ok(analyzeQueryIntent(dated).terms.includes("2026"));
  assert.equal(focusedLawSection(dated, [clearcutLaw]), null);

  const permission = "Mis tegevust nimetatakse lageraieks ja millal on see lubatud?";
  assert.equal(analyzeQueryIntent(permission).intent, "conditions");
  assert.equal(focusedLawSection(permission, [clearcutLaw]), null);
});

test("independently framed definitions cannot select one legal concept", () => {
  for (const query of [
    "Mis on lageraie ja mis on mets lihtsas keeles?",
    "Mida tähendab mets ning mida tähendab lageraie tavakeeles?",
    "Mis on mets? Mida tähendab metsamaa?",
  ]) {
    const intent = analyzeQueryIntent(query);
    assert.equal(intent.intent, "definition", query);
    assert.equal(supportsIntentConcept(intent), false, query);
    assert.equal(askedLawTerm(query), null, query);
    assert.equal(focusedLawSection(query, [clearcutLaw]), null, query);
  }
});

test("a place qualifier or repeated wording does not add another legal concept", () => {
  for (const query of [
    "Mida tähendab lageraie metsas lihtsas keeles?",
    "Mis on lageraie ja mida tähendab lageraie?",
  ]) {
    assert.equal(supportsIntentConcept(analyzeQueryIntent(query)), true, query);
    assert.equal(focusedLawSection(query, [clearcutLaw])?.url, clearcutLaw.url, query);
  }
});

test("style hints leave other requested concepts and date constraints intact", () => {
  const comparison = analyzeQueryIntent("Mis on lageraie ja turberaie lihtsas keeles?");
  assert.deepEqual(comparison.terms, ["lageraie", "turberaie"]);
  assert.equal(supportsIntentConcept(comparison), false);

  const recognizedPair = analyzeQueryIntent("Mida tähendab lageraie ja mets lihtsas keeles?");
  assert.deepEqual(recognizedPair.terms, ["lageraie", "mets"]);
  assert.equal(supportsIntentConcept(recognizedPair), false);

  const datedPermission = analyzeQueryIntent("Kas 2026. aastal tohib lageraiet teha? Selgita lihtsas keeles.");
  assert.equal(datedPermission.intent, "conditions");
  assert.ok(datedPermission.terms.includes("2026"));
  assert.equal(supportsIntentConcept(datedPermission), false);

  const permission = focusedLawSection("Millal on lageraie lubatud? Selgita lühidalt.", [clearcutLaw]);
  assert.match(permission?.content, /Lageraie on lubatud/u);
  assert.equal(permission._lawDefinition, "");
});
