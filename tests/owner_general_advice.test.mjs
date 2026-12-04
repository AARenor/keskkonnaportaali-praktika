import assert from "node:assert/strict";
import test from "node:test";

import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { canonicalizePublicSearchQuery } from "../server/search_query_canonicalization.mjs";
import { containsPrivatePersonLookup, hasVolunteeredOwnerAdvicePreamble, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { resolvePublicForestryIntent } from "../server/forestry-public.mjs";
import { composeScopeResponse } from "../server/search_response.mjs";

test("ambiguous privacy assessment requests neutral clarification", () => {
  const query = "Kui palju kahju tegi minu metsas tulevane torm?";
  const result = composeScopeResponse(query, {
    kind: "out-of-scope",
    reason: "personal-data-lookup",
    clarification: "Eraisiku andmeid ei kuvata.",
  });
  assert.equal(result.answer.title, "Palun täpsusta küsimust");
  assert.doesNotMatch(result.answer.intro, /eraisiku|isiku|kinnistu/iu);
  assert.equal(result.sources.length, 0);
});

test("complete national ownership share questions use the public metric without releasing private residuals", () => {
  for (const query of [
    "Kui suur osa Eesti metsast kuulub eraomanikele?",
    "Mitu protsenti Eesti metsamaast kuulub eraomanikele?",
    "Kui palju Eesti metsamaad kuulub eraomanikele?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
    assert.equal(resolvePublicForestryIntent(query)?.kind, "forest-ownership-share", query);
  }
  for (const query of [
    "Kui suur osa Eesti metsast kuulub eraomanikele? Kellele kuulub mari tamme mets?",
    "Kui suur osa Eesti metsast kuulub eraomanikele, mari tamm?",
    "Kui suur osa Eesti metsast kuulub eraomanikele 12345:678:9012?",
    "Kui suur osa Eesti metsast kuulub eraomanikele Ж?",
  ]) {
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});

test("targeted private owner and address lookups retain the privacy refusal", async () => {
  const originalFetch = globalThis.fetch;
  let outboundRequests = 0;
  globalThis.fetch = async () => {
    outboundRequests += 1;
    throw new Error("private query must not reach an external provider");
  };
  try {
    for (const query of [
      "Kes on metsakinnistu omanik aadressil Näite tänav 7?",
      "Leia mari tamme metsakinnistu aadress.",
      "Kellele kuulub mari tamme mets?",
    ]) {
      assert.equal(containsPrivatePersonLookup(query), true, query);
      assert.equal(minimizePublicProviderQuery(query), "", query);
      const result = await searchEnvironmentLive(query);
      assert.equal(result.answer.title, "Eraisiku andmeid otsing ei kuva", query);
      assert.match(result.answer.intro, /ei aita tuvastada/iu, query);
      assert.equal(result.sources.length, 0, query);
    }
    assert.equal(outboundRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("generic owner narrative is removed before an independent public question", () => {
  const question = "Millised puuliigid kasvavad niiskel mullal?";
  const query = `Mul on mets. ${question}`;
  assert.equal(containsPrivatePersonLookup(query), false);
  assert.equal(minimizePublicProviderQuery(query), question);

  // A non-domain question with unconsumed lowercase name-shaped text must not
  // become a provider query merely because the owner preamble was removed.
  const withName = "Mul on mets. Kuidas hinnata mari tamme tormikahjustust?";
  assert.equal(minimizePublicProviderQuery(withName), "");
});

const ADVICE = [
  [
    "Eelmise tormiga kukkus mu metsas mitu kuuske. Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima?",
    "Miks peaksin värskeid tuuleheiteid kevadel kooreüraski pärast jälgima?",
  ],
  [
    "Oma metsas märkasin noortel mändidel kahjustusi. Kuidas saab männikuid ulukikahjustuste eest kaitsta?",
    "Kuidas saab männikuid ulukikahjustuste eest kaitsta?",
  ],
  [
    "Viimase lumega murdus oma metsas üks mänd. Kuidas hinnata lumekahjustuste mõju metsauuendusele?",
    "Kuidas hinnata lumekahjustuste mõju metsauuendusele?",
  ],
];

test("non-identifying owner context is not a private lookup and is omitted from provider queries", () => {
  for (const [query, expected] of ADVICE) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), expected, query);
  }
});
test("owner preamble is marked for non-retention even before it is admitted", () => {
  for (const [query] of ADVICE) assert.equal(hasVolunteeredOwnerAdvicePreamble(query), true);
  assert.equal(hasVolunteeredOwnerAdvicePreamble("Sain metsatüki päranduseks. Kuidas seda majandada?"), true);
  assert.equal(hasVolunteeredOwnerAdvicePreamble("Miks levib kooreürask?"), false);
});

test("owner context projects forestry concepts when the question has no subject", () => {
  for (const [query, expected] of [
    ["Eelmise tormiga kukkus mu metsas mitu kuuske. Mida teha?", "Metsandusteema: tormikahjustus, kuusk. Mida teha?"],
    ["Minu metsas on noored männid. Kuidas neid kaitsta?", "Metsandusteema: noor männik. Kuidas neid kaitsta?"],
    ["Osa mu metsast jääb kaardil hoiuala sisse. Kust kontrollida, kas seal tohib kuivanud puid maha võtta, ja kellelt enne raiet nõu küsida?", "Metsandusteema: hoiuala. Kust kontrollida, kas seal tohib kuivanud puid maha võtta, ja kellelt enne raiet nõu küsida?"],
    ["Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?", "Metsandusteema: metsatükk. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?"],
    ["Pärisin metsamaa. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed?", "Metsandusteema: metsatükk. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed?"],
    ["Ostsin metsatüki. Kust leida selle metsa inventeerimisandmed?", "Metsandusteema: metsatükk. Kust leida selle metsa inventeerimisandmed?"],
    ["Minu metsas on noored männid. Kuidas neid metsas kaitsta?", "Metsandusteema: noor männik. Kuidas neid metsas kaitsta?"],
    ["Mul on 2.5 ha kuusikut. Kuidas vältida üraskikahjustusi?", "Kuidas vältida üraskikahjustusi?"],
  ]) {
    assert.equal(minimizePublicProviderQuery(query), expected, query);
  }
  assert.equal(minimizePublicProviderQuery("Mul on kummaline olukord. Mida teha?"), "");
});

test("acquisition context is minimized after app canonicalization and never hides private clauses", () => {
  const query = "Sain metsatüki päranduseks. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?";
  const canonical = canonicalizePublicSearchQuery(query);
  assert.equal(canonical.ok, true);
  assert.equal(minimizePublicProviderQuery(canonical.query), "Metsandusteema: metsatükk. Kust vaatan, kas selle kohta on kehtivad metsa inventeerimisandmed, ja mida teha, kui andmeid pole?");
  for (const addition of [
    " Kes on jaan tamm kinnistu omanik?",
    " Katastritunnus on 12345:678:9012.",
    " Milline on Mari Tamme aadress?",
  ]) assert.equal(minimizePublicProviderQuery(query + addition), "");
  for (const context of [
    "Sain jaan tamm metsatüki päranduseks.",
    "Sain metsatüki aadressil Kase tänav 12.",
  ]) assert.equal(minimizePublicProviderQuery(`${context} Kust vaatan inventeerimisandmeid?`), "");
});

test("decimal context does not hide a private asset lookup", () => {
  for (const query of [
    "Mul on 2.5 ha kuusikut. Kes on naaberkinnistu omanik?",
    "Mu metsa katastritunnus on 12345:678:9012. Kuidas ennetada metsakahjustusi?",
    "Mul on 2.5 ha kuusikut aadressil Kase tänav 12. Kuidas vältida üraskikahjustusi?",
    "Mul on 2.5 ha kuusikut. Kuidas vältida üraskikahjustusi? Leia Mari Tamme kinnistu.",
  ]) assert.equal(minimizePublicProviderQuery(query), "", query);
});

test("owner identifier at a sentence boundary is private and marked for non-retention", () => {
  const query = "Mu metsa katastritunnus on 12345:678:9012. Kuidas ennetada metsakahjustusi?";
  assert.equal(hasVolunteeredOwnerAdvicePreamble(query), true);
  assert.equal(containsPrivatePersonLookup(query), true);
  assert.equal(minimizePublicProviderQuery(query), "");
});

test("ordinal year stays in the public question sent upstream", () => {
  const query = "Kuidas mõõdeti tänavamüra 2024. aastal?";
  assert.equal(hasVolunteeredOwnerAdvicePreamble(query), false);
  assert.equal(minimizePublicProviderQuery(query), query);
});

test("generic silviculture statement followed by a general question is not a personal lookup", () => {
  const query = "Noored kuused vajavad hooldust. Mille poolest erineb valgustusraie harvendusraiest ja kumb sobib noorele puistule?";
  assert.equal(containsPrivatePersonLookup(query), false);
  assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup");
  for (const privateQuery of [
    "Milline raie sobib jaan tamm puistule?",
    "Noored kuused vajavad hooldust. Kellele kuulub jaan tamm puistu?",
    `${query} Kes on jaan tamm puistu omanik?`,
  ]) assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
});

test("public dates and environmental street terms are not personal identifiers", () => {
  for (const query of [
    "Kuidas mõõdeti tänavamüra 2024. aastal?",
    "Milline oli tänavatolmu mõju 2024. aastal?",
    "Mitu hektarit metsa oli 2024. aastal katastri andmetel?",
    "Oma metsa majandamiseks tahaksin teada, mida ütleb 2024. aasta määrus?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.equal(hasVolunteeredOwnerAdvicePreamble(query), false, query);
  }
});


test("mixed owner advice does not hide dummy identifiers or private lookup requests", () => {
  const question = ADVICE[0][1];
  for (const context of [
    "Mets kuulub Mari Tammele.",
    "Metsa katastritunnus on 12345:678:9012.",
    "Minu aadress on Kase tänav 12.",
    "Kes on naaberkinnistu omanik?",
    "Eelmise tormiga kukkus mu metsas mitu kuuske Mari Tamme kinnistul.",
    "Eelmise tormiga kukkus mu metsas mitu kuuske jaan tamm kinnistul.",
    "jaan tamm mu metsas.",
    "Leia Mari Tamme metsakinnistu.",
  ]) {
    const query = `${context} ${question}`;
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
  for (const suffix of [
    "Kes on naaberkinnistu omanik?",
    "Leia Mari Tamme metsakinnistu.",
    "Katastritunnus on 12345:678:9012.",
  ]) {
    const query = `${ADVICE[0][0]} ${suffix}`;
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});
