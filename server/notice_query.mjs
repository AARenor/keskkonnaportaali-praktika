import { hasEarlyBoundedNamedPrivateAssetAssociation, hasEarlyNamedPersonSensitiveAssociation } from "./search_privacy_asset_association.mjs";

// Recognize a general filing speech act separately from volunteered context.
// The original input still passes the private-person classifier before use.
const FILING_FRAME_WORDS = new Set([
  "olen", "on", "ma", "mina", "minu", "mu", "oma", "enda", "meie",
  "kuidas", "kuhu", "saab", "saan", "saame", "voib", "voin", "voime",
  "soovin", "tahan", "tahaks", "palun", "ja", "ning", "metsas", "metsast",
  "metsa", "metsale", "mets", "keskkonnaametile", "ametile",
]);
const OWNER_WORD = /^(?:metsaomanik|omanik)(?:u|ud|ul|ule|una)?$/u;
const FELLING_WORD = /^(?:raie(?:st|s|le|l|ga|ks|ni|ta)?|raiet(?:e(?:st|ga|l)?)?|raiumis(?:e|est|el)?|rai(?:uda|uma)|raie(?:plaan|kavatsus)(?:i|is|ist|e|est)?)$/u;
const REPORT_WORD = /^(?:teata(?:da|ma|n|d|b|me|te|vad|mine|misest)|teavit(?:ada|ama|an|ab|amine|amisest))$/u;
const PLANNED_WORD = /^(?:plaani|plaanit|planeeri|kavanda|kavats)[a-z]*$/u;

// Volunteered context must contain only generic first-person forestry words.
// A legal condition, named person, or identifiable parcel must not disappear
// when the request is reduced to the public filing question.
const FILING_CONTEXT_WORDS = new Set([
  "ma", "mina", "me", "meie", "minu", "mu", "oma", "enda", "endale", "mulle", "meile",
  "mul", "meil", "olen", "oleme", "on", "kuulub", "oman", "metsaomanik", "omanik",
  "ostsin", "ostsime", "soetasin", "soetasime", "sain", "saime", "parisin", "parisime",
  "emalt", "isalt", "vanemalt", "vanaemalt", "vanaisalt", "perelt", "perekonnalt",
  "mets", "metsa", "metsas", "metsast", "metsale", "metsamaa", "metsamaad", "metsamaal",
  "metsamaatuki", "metsakinnistu", "metsakinnistul", "metsatukk", "metsatuki", "metsatukil", "kinnistu",
  "uus", "uue", "asja", "hiljuti", "uhe", "uks", "vaikese", "veidi", "osa", "moned", "paar",
  "puu", "puud", "puid", "puidu", "sealt", "seal", "seda", "selle", "sellelt", "kust",
  "talvel", "suvel", "sugisel", "kevadel", "jargmisel", "tuleval", "sel", "aastal",
  "plaanin", "plaanime", "planeerin", "kavatsen", "kavatseme", "soovin", "soovime",
  "tahan", "tahaksin", "sooviksin", "motlen", "motleme",
  "raie", "raiet", "raietoid", "raiuda", "raiun", "raiuma", "raiumist",
  "langetada", "langetama", "maha", "votta", "teha", "ja", "ning",
]);
const FILING_CONTEXT_SELF_WORDS = new Set([
  "ma", "mina", "me", "meie", "minu", "mu", "oma", "enda", "endale", "mulle", "meile", "mul", "meil", "oman",
  "ostsin", "ostsime", "soetasin", "soetasime", "sain", "saime", "parisin", "parisime",
]);
const FILING_QUESTION_START = /\b(?:kuidas|kuhu|kus|kust|mida|mis|milline|millised|millise|millist|milliseid|kas)\b/iu;

// A relative clause can contain "kust" before the actual question. Prefer a
// question beginning a later sentence, while retaining the same-sentence form.
function filingQuestionStart(value) {
  const sentence = /[.!;]\s*(kuidas|kuhu|kus|kust|mida|mis|milline|millised|millise|millist|milliseid|kas)\b/iu.exec(value);
  return sentence ? sentence.index + sentence[0].length - sentence[1].length : value.search(FILING_QUESTION_START);
}

// These complete, generic phrases can otherwise look like a two-token name.
// The forest noun and all unconsumed context still reach the privacy checks.
function withoutReviewedOwnerContext(value) {
  return value
    .replace(/(?<!\p{L})(?:p[äa]risin|p[äa]risime|sain|saime)\s+(?:emalt|isalt|vanemalt|vanaemalt|vanaisalt|perelt|perekonnalt)(?=\s+(?:metsa|metsamaa|metsat[üu]ki|metsakinnistu)(?!\p{L}))/giu, " ")
    .replace(/(?<!\p{L})(?:j[äa]rgmisel|tuleval|sel)\s+(?:suvel|talvel|s[üu]gisel|kevadel)\s+(?:(?:oma|minu|mu|meie)\s+)?(?=metsas(?!\p{L}))/giu, " ");
}

function hasPlannedForestContext(words) {
  const mentionedCutting = words.some((word) => /^(?:raie|raiet|raietoid)$/u.test(word));
  const plannedCutting = words.some((word) => /^(?:raiuda|raiun|raiuma|raiumist|langetada|langetama)$/u.test(word))
    || (mentionedCutting && words.includes("teha"))
    || (words.includes("maha") && words.includes("votta"));
  return words.some((word) => FILING_CONTEXT_SELF_WORDS.has(word))
    && words.some((word) => /^mets[a-z]*$/u.test(word))
    && words.some((word) => /^(?:plaanin|plaanime|planeerin|kavatsen|kavatseme|soovin|soovime|tahan|tahaksin|sooviksin|motlen|motleme)$/u.test(word))
    && plannedCutting;
}

function personalPreamble(query) {
  if (typeof query !== "string" || query.length > 180) return null;
  const questionAt = filingQuestionStart(query);
  if (questionAt <= 0) return null;
  const context = query.slice(0, questionAt);
  const words = context.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "").match(/[a-z]+/gu) || [];
  return hasPlannedForestContext(words) ? context : null;
}

// This signal only prevents disclosure or retention. It does not admit a query
// or make any claim about whether its suffix is public.
export function volunteeredNoticePersonalPreamble(query) {
  return personalPreamble(query) !== null;
}

// Closed inflection set: only generic filing objects, never names, parcels or
// legal conditions. These words still need an explicit filing speech act.
const FILING_OBJECT_WORDS = new Set([
  "metsateatis", "metsateatise", "metsateatist", "metsateatised", "metsateatisi",
  "teatis", "teatise", "teatist", "teatised", "teatisi",
  "dokument", "dokumendi", "dokumenti", "dokumendid", "dokumente",
  "paber", "paberi", "paberit", "paberid", "pabereid",
  "vorm", "vormi", "vormid", "vorme",
]);

const REPORT_QUESTION_WORDS = new Set([
  "kuidas", "kuhu", "kus", "kust", "mis", "mida", "milline", "millise", "millist", "millised", "milliseid",
  "voi", "ja", "ning", "ma", "mina", "me", "meie", "oma",
  "selle", "sellest", "seda", "pean", "peaksin", "peame", "peaksime", "saan", "saame",
  "saab", "tuleb", "voin", "voime", "voiksin", "enne", "riigile", "riiki", "ametile",
  "ametiasutusele", "asutusele", "keskkonnaametile", "vaja", "on", "see",
  "teada", "anda", "andma", "annan", "esitan", "esitame", "esitada", "esitama", "esitatakse",
  "teha", "palun",
]);
// A complete owner statement and a fully consumed filing question can be
// projected without carrying the speaker's identity into public searches.
export function ownerNoticeQuestionCandidate(query) {
  if (typeof query !== "string" || query.length > 180) return null;
  const text = query.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const parts = text.trim().split(/\.\s*/u);
  if (parts.length !== 2) return null;
  const owner = /^(?:(?:ma|mina)\s+)?olen\s+(?:metsaomanik|omanik)$/u;
  const filingStatement = /^(?:(?:ma|mina)\s+)?olen\s+(?:metsaomanik|omanik)\s+(?:ja|ning)\s+(?:soovin|tahan)\s+(?:esitada|esitama)\s+metsateatis(?:e|t)$/u;
  if (filingStatement.test(parts[0])
    && /^kuidas\s+(?:(?:ma|mina)\s+)?(?:seda|selle)\s+(?:teen|teha|esitan|esitada)\?$/u.test(parts[1])) {
    return "Kuidas esitada metsateatist?";
  }
  if (owner.test(parts[0])
    && /^kuidas\s+(?:(?:ma|mina)\s+)?(?:esitan|esitada|esitame)\s+metsateatis(?:e|t)\s+(?:ja|ning)\s+kui\s+kaua\s+(?:seda|selle)\s+(?:menetletakse|menetlemine\s+kestab)\?$/u.test(parts[1])) {
    return "Kuidas esitada metsateatist ja kui kaua selle menetlemine kestab?";
  }
  return null;
}


export function volunteeredNoticeFilingCandidate(query) {
  if (typeof query !== "string" || query.length > 180) return null;
  for (const match of query.matchAll(/\p{L}+/gu)) {
    if (!/^\p{Lu}/u.test(match[0]) || match.index === 0) continue;
    const before = query.slice(0, match.index);
    if (!/[.!?;]\s*$/u.test(before) && !/^Keskkonnaamet\p{L}*$/u.test(match[0])) return null;
  }
  const text = query.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (/[^a-z\s.,!?;]/u.test(text) || (text.match(/\?/gu) || []).length > 1) return null;
  const questionAt = filingQuestionStart(text);
  if (questionAt <= 0) return null;
  const context = text.slice(0, questionAt);
  if (/[?!]/u.test(context)) return null;
  const contextWords = context.match(/[a-z]+/gu) || [];
  const questionWords = text.slice(questionAt).match(/[a-z]+/gu) || [];
  if (contextWords.some((word) => !FILING_CONTEXT_WORDS.has(word))
    || !hasPlannedForestContext(contextWords)) return null;
  const privacyQuery = withoutReviewedOwnerContext(query);
  if (contextWords.some((word) => /^(?:naabr|voora|teise|kellegi|tema|sobra|sober|kahjust|ebaseadus|loppetatud|lopetatud)/u.test(word))
    || hasEarlyNamedPersonSensitiveAssociation(privacyQuery) || hasEarlyBoundedNamedPrivateAssetAssociation(privacyQuery)) return null;
  if (questionWords.some((word) => !REPORT_QUESTION_WORDS.has(word) && !FILING_OBJECT_WORDS.has(word) && !REPORT_WORD.test(word))) return null;
  const asksReporting = questionWords.some((word) => REPORT_WORD.test(word))
    || (questionWords.includes("teada") && questionWords.some((word) => ["anda", "andma", "annan"].includes(word)))
    || (questionWords.some((word) => ["esitan", "esitame", "esitada", "esitama", "esitatakse"].includes(word))
      && questionWords.some((word) => FILING_OBJECT_WORDS.has(word) || ["mida", "mis", "milline", "millise", "millist", "millised", "milliseid"].includes(word)));
  return asksReporting ? "Kuidas esitada metsateatist?" : null;
}

const PROTECTED_FOREST_QUESTION_WORDS = new Set([
  "kas", "mis", "mida", "millised", "milliseid", "milline", "millise", "millist", "kuidas",
  "mets", "metsa", "metsas", "metsaraie", "metsaraiet", "metsaraiel", "metsaraiele",
  "metsaraiete", "metsaraietele", "raie", "raiet", "raiel", "raiele", "raietele",
  "raiuda", "raiudes", "raiumisel", "kaitsealal", "looduskaitsealal", "hoiualal",
  "kaitsevoondis", "sihtkaitsevoondis", "piiranguvoondis", "piirangud", "piiranguid",
  "nouded", "noudeid", "reeglid", "reegleid", "tingimused", "tingimusi", "seal",
  "metsateatis", "metsateatise", "metsateatist", "teatis", "teatise", "teatist",
  "esitan", "esitame", "esitada", "esitama", "pean", "peaksin", "saan", "saab", "tuleb", "enne", "ametile",
  "kehtib", "kehtivad", "on", "tohib", "voib", "lubatud", "teha", "ja", "ning",
]);
const PROTECTED_FOREST_PLACES = new Set([
  "kaitsealal", "looduskaitsealal", "hoiualal", "kaitsevoondis", "sihtkaitsevoondis", "piiranguvoondis",
]);

// Only an independently complete, public protected-forest question survives
// the removal of a fully reviewed owner preamble. No parcel or name has a slot.
export function volunteeredNoticeProtectedQuestionCandidate(query) {
  const context = personalPreamble(query);
  if (!context || !volunteeredNoticeFilingCandidate(`${context} Kuidas sellest riigile teatada?`)) return null;
  const question = query.slice(context.length).trim();
  const text = question.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (!/^[a-z\s,?]+$/u.test(text) || !/\?$/u.test(text) || (text.match(/\?/gu) || []).length !== 1) return null;
  const words = text.match(/[a-z]+/gu) || [];
  const mentionsFelling = words.some((word) => /^(?:metsaraie|raie|raiuda|raiudes|raiumisel)/u.test(word));
  const asksFiling = words.some((word) => ["esitan", "esitame", "esitada", "esitama"].includes(word))
    && (words.some((word) => ["metsateatis", "metsateatise", "metsateatist", "teatis", "teatise", "teatist"].includes(word))
      || (mentionsFelling && words.some((word) => ["mida", "mis", "milline", "millise", "millist", "milliseid", "millised"].includes(word))));
  const asksRestrictions = mentionsFelling
    && words.some((word) => ["piirangud", "piiranguid", "nouded", "noudeid", "reeglid", "reegleid", "tingimused", "tingimusi", "tohib", "voib", "lubatud"].includes(word));
  if (words.some((word) => !PROTECTED_FOREST_QUESTION_WORDS.has(word))
    || !words.some((word) => PROTECTED_FOREST_PLACES.has(word))
    || (!asksFiling && !asksRestrictions)) return null;
  return question;
}

// Remove only grammatical self-reference and the planned cutting action.
// Every other word stays for the central private-person classifier, and the
// public report question has already been fully consumed by the grammar above.
export function volunteeredNoticePrivacyResidual(query) {
  const questionAt = filingQuestionStart(query);
  if (questionAt <= 0) return null;
  return withoutReviewedOwnerContext(query.slice(0, questionAt))
    .replace(/(?<!\p{L})maha\s+(?:v[õo]tta|raiuda|raiuma|langetada|langetama)(?!\p{L})/giu, " ")
    .replace(/(?<!\p{L})(?:ma|mina|me|meie|mul|mulle|olen|oleme|kuulub|oman|ostsin|ostsime|soetasin|soetasime|sain|saime|p[äa]risin|p[äa]risime|plaanin|plaanime|planeerin|kavatsen|kavatseme|soovin|soovime|tahan|tahaksin|sooviksin|m[õo]tlen|m[õo]tleme|raiuda|raiun|raiuma|raiumist|langetada|langetama)(?!\p{L})/giu, " ");
}


export function noticeFilingCandidate(query) {
  const volunteered = volunteeredNoticeFilingCandidate(query);
  if (volunteered) return volunteered;
  if (typeof query !== "string" || query.length > 180) return null;
  const text = query.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (/[^a-z\s.,!?]/u.test(text) || (text.match(/\?/gu) || []).length > 1) return null;
  const words = text.match(/[a-z]+/gu) || [];
  if (words.filter((word) => word === "kuidas" || word === "kuhu").length !== 1) return null;
  if (!words.some((word) => OWNER_WORD.test(word))
    && !(words.some((word) => ["ma", "mina"].includes(word)) && words.some((word) => ["oma", "minu", "mu", "enda"].includes(word)))) return null;
  if (!words.some((word) => ["oma", "minu", "mu", "enda", "meie"].includes(word) || PLANNED_WORD.test(word))) return null;
  if (!words.some((word) => FELLING_WORD.test(word)) || !words.some((word) => REPORT_WORD.test(word))) return null;
  if (words.some((word) => !FILING_FRAME_WORDS.has(word)
    && !OWNER_WORD.test(word) && !FELLING_WORD.test(word) && !REPORT_WORD.test(word) && !PLANNED_WORD.test(word))) return null;
  return "Kuidas esitada metsateatist?";
}
