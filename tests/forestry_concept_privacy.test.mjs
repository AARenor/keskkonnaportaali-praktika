import assert from "node:assert/strict";
import test from "node:test";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";

const concepts = [
  "Millised tegurid mõjutavad metsa majandamise majanduslikku elujõulisust?",
  "Milliseid tasandeid tuleks metsa majandamisel arvestada?",
  "Millised tegurid mõjutavad metsa majandamise kestlikkust?",
  "Milliseid põhimõtteid tuleks metsade majandamisel arvestada?",
  "Kas puistukihtide mitmekesisus aitab metsas eri liikidele elupaiku pakkuda?",
];

test("ordinary management concepts do not imply a private house or person", async () => {
  for (const query of concepts) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: 0, items: [] },
      useCache: false,
      generateAnswer: async () => ({ answer: null, acceptedClaims: [], attempt: { status: "degraded", reason: "unavailable" } }),
    });
    assert.notEqual(result.answer.title, "Eraisiku andmeid otsing ei kuva", query);
  }
});

test("generic private forest class is not a named holding", () => {
  for (const qualifier of ["era-metsa", "era—metsa", "era‑metsa", "era vana metsa", "era-kaitstavat metsa"]) {
    const query = `Kuidas mõjutab ${qualifier} haldamine elupaika?`;
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).kind, "out-of-scope", query);
    assert.notEqual(minimizePublicProviderQuery(query), "", query);
    for (const privateQuery of [
      `Kuidas jaan tamm haldab ${qualifier}?`,
      `${query} Kes on mari tamme metsakinnistu omanik?`,
    ]) {
      assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
      assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
    }
  }
});

test("stand care comparisons remain public without exposing named forest management", () => {
  for (const query of [
    "Väikesed kuused kipuvad kaskede vahele varju jääma. Mis vahe on valgustusraiel ja harvendusraiel ning kumb käib noore metsa hooldamise kohta?",
    "Kuidas erinevad valgustusraie ja harvendusraie ning kumb käib vana metsa hooldamise kohta?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
    const privateQuery = `${query} Kes korraldab jaan tamme metsa hooldamist?`;
    assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
    assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
  }
});

test("dead tree ecology remains public without releasing a named forest owner", () => {
  for (const query of [
    "Miks on surnud puud metsas kasulikud?",
    "Milleks on surnud puud metsas vajalikud?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
    const privateQuery = `${query} Kes on jaan tamme metsas surnud puude omanik?`;
    assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
    assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
  }
});

test("general forest questions do not turn pronouns and subjects into private names", () => {
  for (const query of [
    "Mida ma pean metsas lubade kohta teadma?",
    "Mida me võime metsas teha?",
    "Kuidas ma saan metsas tegutseda?",
    "Miks on surnud puud metsas kasulikud?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    const privateQuery = `${query} Kes on jaan tamme metsas kinnistu omanik?`;
    assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
    assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
  }
});

test("ordinary forest activity and ecology phrases are not personal names", () => {
  for (const query of [
    "kas ma võin metsas lõket teha?",
    "Kas kuivanud kuused metsas tasub alles jätta?",
    "Miks on vanad männid metsas olulised?",
    "Miks kasvavad noored kased metsas kiiresti?",
    "Kumb raie sobib noore metsa hooldamiseks?",
    "Kas ma pean selle töö jaoks metsas luba küsima?",
    "Kellelt küsida metsas selle töö jaoks luba?",
    "Kellelt küsida metsas luba?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    const privateQuery = `${query} Kes hooldab liira tolveni metsa?`;
    assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
    assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
  }
});

test("ecological subjects are not person names or home addresses", () => {
  for (const query of [
    "Miks aitavad eri kõrgusega puud metsas elurikkust hoida?",
    "Milliste tunnustega puud võivad olla metsas elupaigapuud?",
    "Kuidas toetavad eri vanusega puud metsas putukaid?",
    "Miks pärast tormi kasvavad metsas noored puud?",
    "Kas võib Põlva vallas metsas liikuda?",
    "Kas võib Tartu linnas metsas matkata?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), query, query);
    for (const tail of [
      " Kes hooldab liira tolveni metsa?",
      " Kus on liira tolveni elupaiga aadress?",
    ]) {
      assert.equal(containsPrivatePersonLookup(query + tail), true, query + tail);
      assert.equal(minimizePublicProviderQuery(query + tail), "", query + tail);
    }
  }
  for (const query of [
    "liira tolveni metsas",
    "Miks pärast liira tolveni metsas on puid?",
    "Kus on jaan kask metsas?",
    "Kas liira tolven Põlva vallas metsas elab?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});

test("capitalized ecological compound is not a private residence", () => {
  for (const query of ["Elupaigapuu tunnused", "Elupaigapuud metsas"]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    const privateQuery = `${query}. Kus on liira tolveni elupaiga aadress?`;
    assert.equal(containsPrivatePersonLookup(privateQuery), true, privateQuery);
    assert.equal(minimizePublicProviderQuery(privateQuery), "", privateQuery);
  }
});

test("municipal ownership quantity question is not a named owner", () => {
  const query = "Kui suur osa Põlva valla metsast kuulub riigile?";
  assert.equal(containsPrivatePersonLookup(query), false);
  const privateQuery = "Kui suur osa liira tolveni Põlva valla metsast kuulub riigile?";
  assert.equal(containsPrivatePersonLookup(privateQuery), true);
  assert.equal(minimizePublicProviderQuery(privateQuery), "");
});

test("own property records navigation is not a named owner lookup", () => {
  for (const query of [
    "Kus näen oma kinnistu metsa inventeerimisandmeid ja kuidas toimida, kui varem nähtud andmed on nüüd kadunud?",
    "Kust leian oma kinnistu metsa andmed?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
  }
  for (const query of [
    "Kus näen liira tolveni kinnistu metsa inventeerimisandmeid?",
    "Kus näen oma kinnistu 12345:678:9012 metsa andmeid?",
    "Kus näen oma kinnistu metsa andmeid? Kes hooldab liira tolveni metsa?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});

test("public forest openings cannot hide a named forest caretaker lookup", async () => {
  for (const query of [
    "Mida ma tohin metsas korjata? Kes hooldab liira tolveni metsa?",
    "mida ma tohin metsas korjata? kes haldab liira tolveni metsa?",
    "Mida ma tohin metsas korjata? Kes majandab Liira Tolveni metsa?",
    "Kes hooldab liira tolveni metsa?",
    "Kas liira tolven tohib oma metsas raiuda?",
  ]) {
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
    const result = await searchEnvironmentLive(query, {
      searchResults: { total: 0, items: [] },
      useCache: false,
      generateAnswer: async () => { throw new Error("private query reached answer generation"); },
    });
    assert.equal(result.sources.length, 0, query);
  }
  for (const query of [
    "Mida ma tohin metsas korjata?",
    "Kas ma tohin oma metsas raiuda?",
    "Kes hooldab meie küla metsa?",
    "Kes haldab Põlva valla metsa?",
    "Kes hooldab kohaliku küla metsa?",
    "Kes hooldab noort metsa?",
    "Kes hooldab kahjustada saanud metsa?",
  ]) assert.equal(containsPrivatePersonLookup(query), false, query);
});

test("management concepts cannot release a named forest, address or parcel", () => {
  for (const query of [
    "Millised tegurid mõjutavad jaan tamme metsa majandamise majanduslikku elujõulisust?",
    "Milliseid tasandeid tuleks liira tolveni metsa majandamisel arvestada?",
    "Millised tegurid mõjutavad metsa majandamise kestlikkust? Kellele kuulub mari tamme mets?",
    "Milliseid tasandeid tuleks metsa majandamisel arvestada, mitte jaan tamme metsa?",
    "Milliseid põhimõtteid tuleks metsa majandamisel arvestada? Mis on omaniku aadress?",
    "Milliseid tasandeid tuleks metsa majandamisel arvestada katastriüksusel 12345:678:9012?",
    "Milliseid tasandeid tuleks Pärnu valla viie eraomaniku metsas arvestada?",
    "Kas jaan tamme puistukihtide mitmekesisus aitab metsas eri liikidele elupaiku pakkuda?",
    "Kas puistukihtide mitmekesisus aitab metsas eri liikidele elupaiku pakkuda? Kes on mari tamme metsakinnistu omanik?",
    "Kas puistukihtide mitmekesisus aitab metsas eri liikidele elupaiku pakkuda? Kus on lendorava täpne pesapaik?",
    "Kas puistukihtide mitmekesisus aitab metsas eri liikidele elupaiku pakkuda, mitte jaan tamme metsa?",
  ]) {
    assert.equal(minimizePublicProviderQuery(query), "", query);
  }
});
