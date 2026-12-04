import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAnyPrefixTsQuery,
  buildPrefixTsQuery,
  corpusQueryTerms,
} from "../server/corpus_query.mjs";
import {
  assertClaimGrounding,
  groundingValidationContext,
  numericClaimBindingsMatch,
} from "../server/llm_claim_grounding.mjs";

const REVIEWED_DRAFT = { evidence: { kind: "reviewed-forestry-knowledge" } };

function prefixQueryMatches(query, text) {
  const groups = buildPrefixTsQuery(query).split(" & ").map((group) => {
    const variants = group.startsWith("(") ? group.slice(1, -1).split(" | ") : [group];
    return variants.map((variant) => variant.replace(/:\*$/u, ""));
  });
  const tokens = String(text).toLocaleLowerCase("et").match(/[0-9a-zõäöüšž]+/giu) || [];
  return groups.every((variants) => tokens.some((token) => (
    variants.some((variant) => token.startsWith(variant))
  )));
}

function groundingVerdict(evidence, claim) {
  const context = groundingValidationContext({
    entries: [{ citation: 1, content: evidence }],
  });
  try {
    assertClaimGrounding(claim, [1], REVIEWED_DRAFT, "part", "", context);
    return true;
  } catch {
    return false;
  }
}

test("a metsauuendus fixture is queryable from uuendati", () => {
  assert.deepEqual(corpusQueryTerms("uuendati"), ["uuend", "metsauuendu"]);
  assert.equal(buildPrefixTsQuery("uuendati"), "(uuend:* | metsauuendu:*)");
  assert.equal(buildAnyPrefixTsQuery("uuendati"), "(uuend:* | metsauuendu:*)");

  const fixture = "Metsauuendus toimub Keskkonnaameti juhtimisel.";
  assert.equal(prefixQueryMatches("uuendati", fixture), true);
  assert.equal(prefixQueryMatches("metsauuendus", "Uuendati toimub."), true);
  assert.equal(prefixQueryMatches("uuendati", "Metsatulekahju toimub."), false);
});

test("a conversational lead-in does not crowd the requested practice out of corpus discovery", () => {
  const query = "Pärast lageraiet on lank ise võssa läinud. Kuidas aru saada, kas see loeb metsa uuenemiseks või pean istutama?";
  const roots = corpusQueryTerms(query);
  for (const titleWord of ["uuenemine", "istutamise"]) {
    assert.ok(roots.some((term) => titleWord.startsWith(term)), `missing search witness for ${titleWord}`);
  }
  assert.ok(roots.some((term) => "lageraie".startsWith(term)), "the situation described before the question is retained");
});

test("registry and notice searches do not match arbitrary forest titles", () => {
  for (const [query, title] of [
    ["metsaregistrist", "Metsaregistri kasutusjuhend"],
    ["metsateatise", "Metsateatise esitamine"],
  ]) {
    assert.ok(prefixQueryMatches(query, title));
    assert.equal(prefixQueryMatches(query, "Metsanduse aastaraamat"), false);
  }
});

test("inflected forest compounds find their own titles without matching unrelated forest pages", () => {
  for (const [subject, title] of [
    ["metsaseaduse", "Metsaseadus"],
    ["metsakahjustusi", "Metsakahjustuste seire"],
    ["metsauuenduse", "Metsauuendus"],
    ["metsamajandust", "Metsamajanduse andmed"],
  ]) {
    assert.ok(prefixQueryMatches(subject, title), subject);
    assert.equal(prefixQueryMatches(subject, "Metsateatis ja metsaregister"), false, subject);
  }
  assert.equal(prefixQueryMatches("metsamajandusprojekti", "Metsamajanduse andmed"), false);
});

test("a question about tree species can find the other grammatical case in a source title", () => {
  for (const [query, title] of [
    ["kuusk", "Kuuse kasvukohad"], ["männi", "Mänd kasvukohal"], ["kask", "Kase tunnused"],
  ]) {
    assert.ok(prefixQueryMatches(query, title), query);
    assert.equal(prefixQueryMatches(query, "Metsade ülevaade"), false);
  }
});

test("impact and management queries use only their reviewed stems", () => {
  assert.deepEqual(corpusQueryTerms("mõjutab"), ["mõju"]);
  assert.deepEqual(corpusQueryTerms("mõju"), ["mõju"]);
  assert.deepEqual(corpusQueryTerms("majandamine"), ["majand"]);
  assert.deepEqual(corpusQueryTerms("majandatakse"), ["majand"]);
  assert.equal(prefixQueryMatches("mõju", "Mõjutab metsa."), true);
  assert.equal(prefixQueryMatches("majandamine", "Metsa majandatakse."), true);
  assert.equal(prefixQueryMatches("mõjutab", "Metsa mõõdetakse."), false);
});

test("qualitative grounding accepts only the reviewed token equivalences", () => {
  assert.equal(groundingVerdict("Metsauuendus.", "Uuendati."), true);
  assert.equal(groundingVerdict("Uuendati.", "Metsauuendus."), true);
  assert.equal(groundingVerdict("Uuendamine.", "Uuendatud."), true);
  assert.equal(groundingVerdict("Mõjutab.", "Mõju."), true);
  assert.equal(groundingVerdict("Majandatakse.", "Majandamine."), true);
  assert.equal(groundingVerdict("Metsauuendus.", "Uuendus."), false);
  assert.equal(groundingVerdict("Metsauuendus.", "Metsatulekahju."), false);
});

test("number, year, actor and polarity gates stay strict beside the stems", () => {
  const measurement = "Metsauuendus 12 hektarit Keskkonnaameti juhtimisel.";
  assert.equal(numericClaimBindingsMatch(measurement, measurement), true);
  assert.equal(numericClaimBindingsMatch(
    "Metsauuendus 13 hektarit Keskkonnaameti juhtimisel.",
    measurement,
  ), false);
  assert.equal(numericClaimBindingsMatch(
    "Metsauuendus 12 hektarit Keskkonnaministeeriumi juhtimisel.",
    measurement,
  ), false);

  const yearEvidence = "Metsauuendus toimus 2024. aastal.";
  assert.equal(numericClaimBindingsMatch(yearEvidence, yearEvidence), true);
  assert.equal(numericClaimBindingsMatch(
    "Metsauuendus toimus 2025. aastal.",
    yearEvidence,
  ), false);

  assert.equal(groundingVerdict(measurement, "Metsauuendus 13 hektarit Keskkonnaameti juhtimisel."), false);
  assert.equal(groundingVerdict(measurement, "Metsauuendus 12 hektarit Keskkonnaministeeriumi juhtimisel."), false);
  assert.equal(groundingVerdict("Metsauuendus.", "Uuendati 12 hektarit."), false);
  assert.equal(groundingVerdict("Metsauuendus.", "Uuendati 2024. aastal."), false);
  assert.equal(groundingVerdict("Uuendati.", "Ei uuendatud."), false);
});
