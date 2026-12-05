// The complete national aggregate grammar is shared by privacy and answer
// routing. Every meaningful token must be consumed; names, locations, other
// years, volumes and additional clauses cannot inherit an aggregate decision.
const SHARE = String.raw`(?:kui suur osa|mitu protsenti|mis osakaal)`;
const AMOUNT = String.raw`kui palju`;
const SHARE_NOUN = String.raw`(?:metsast|metsadest|metsamaast)`;
const AMOUNT_NOUN = String.raw`(?:metsa|metsamaad|metsasid)`;
const OWNER_DATIVE = String.raw`(?:riigile|eraomanikele|eraisikutele|fuusilistele isikutele|juriidilistele isikutele)`;
const OWNER_GENITIVE = String.raw`(?:riigi|eraomanike|eraisikute|fuusiliste isikute|juriidiliste isikute)`;
const METRIC = String.raw`(?:${SHARE} (?:eesti ${SHARE_NOUN}|${SHARE_NOUN} eestis)|${AMOUNT} (?:eesti ${AMOUNT_NOUN}|${AMOUNT_NOUN} eestis|eesti ${SHARE_NOUN}|${SHARE_NOUN} eestis))`;
const RELATION = String.raw`(?:(?:kuulub|kuulus|kuulusid) ${OWNER_DATIVE}|(?:on|oli) ${OWNER_GENITIVE} (?:omandis|valduses|kaes))`;
const COMPARISON = String.raw`(?: (?:ja|ning) (?:(?:kui suur osa|kui palju|mitu protsenti|mis osakaal) )?(?:(?:(?:kuulub|kuulus) )?${OWNER_DATIVE}|(?:(?:on|oli) )?${OWNER_GENITIVE} (?:omandis|valduses|kaes)))?`;
const DISTRIBUTION = String.raw`(?:milline|mis) on eesti (?:metsamaa|metsade|metsa) jaotus ${OWNER_GENITIVE} ja ${OWNER_GENITIVE} vahel`;
const CATEGORY = String.raw`(?:kuidas (?:jaotub|jaguneb|jaotus|jagunes) eesti (?:metsamaa|mets|metsad) (?:omandivormide|omanikuliikide) (?:jargi|kaupa|loikes)|metsamaa pindala (?:omandivormi|omandivormide|omanikuliigi|omanikuliikide) (?:jargi|kaupa|loikes) eestis)`;
const IMPLICIT_NATIONAL_COMPARISON = String.raw`kui suur osa (?:metsamaast|metsadest) kuulub riigile ja kui suur osa (?:kuulub )?eraomanikele`;
const NAMED_FOREST_CATEGORY = String.raw`kui palju (?:on )?(?:eestis )?(?:riigimetsa|erametsa)(?: eestis)?`;
const FOREST_CATEGORY_SHARE = String.raw`(?:kui palju|kui suur osa|mitu protsenti) (?:eesti metsast|metsast eestis) on (?:riigimets|eramets)`;
const OWNERSHIP_CATEGORY_COMPARISON = String.raw`kui suur on (?:riigi ja erametsa|era ja riigimetsa|riigimetsa ja erametsa) osakaal`;
const NATIONAL_OWNERSHIP = new RegExp(
  String.raw`^(?:${METRIC} ${RELATION}${COMPARISON}|${DISTRIBUTION}|${CATEGORY}|${IMPLICIT_NATIONAL_COMPARISON}|${NAMED_FOREST_CATEGORY}|${FOREST_CATEGORY_SHARE}|${OWNERSHIP_CATEGORY_COMPARISON})$`,
  "u",
);

export function isNationalForestOwnershipQuestion(value) {
  const raw = String(value || "");
  const compatibilityText = raw.normalize("NFKD").replace(/\p{Mark}/gu, "");
  if ([...compatibilityText].some((character) => (
    /[\p{L}\p{N}]/u.test(character) && !/[A-Za-z0-9]/u.test(character)
  ))) return false;
  let text = raw.normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .replace(/[\p{P}\p{S}\p{Z}\p{C}_]+/gu, " ")
    .toLocaleLowerCase("et")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
  const years = text.match(/\b2025\b/gu) || [];
  if ((/\b(?:kuulus|kuulusid|oli|jagunes)\b/u.test(text) || /^kuidas jaotus\b/u.test(text))
    && years.length !== 1) return false;
  if (years.length > 1) return false;
  if (years.length === 1) text = text.replace(/\b2025(?: aastal| aasta seisuga| seisuga)?\b/u, " ").replace(/\s+/gu, " ").trim();
  return NATIONAL_OWNERSHIP.test(text);
}

// This is a conservative topic signal, not proof that a query is national,
// public, answerable, current or exclusively about ownership.
export function hasForestOwnershipSubject(value) {
  const text = String(value || "").normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .toLocaleLowerCase("et")
    .replace(/[^a-z0-9]+/gu, " ")
    .replace(/\briigi\s+pindala\w*\b/gu, " ");
  return /\b(?:eraomanik\w*|eraisik\w*|riigimets\w*|eramets\w*|omandivorm\w*|omanikuli(?:ik|ig)\w*|riik|riigi|riigile|riigilt)\b/u.test(text)
    || /\b(?:fuusilis\w*|juriidilis\w*)(?: ja (?:fuusilis\w*|juriidilis\w*))? isik\w*\b/u.test(text);
}
