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

const REPORT_QUESTION_WORDS = new Set([
  "kuidas", "kuhu", "kus", "voi", "ja", "ning", "ma", "mina", "me", "meie", "oma",
  "selle", "sellest", "seda", "pean", "peaksin", "peame", "peaksime", "saan", "saame",
  "saab", "tuleb", "voin", "voime", "voiksin", "riigile", "riiki", "ametile",
  "keskkonnaametile", "metsateatis", "metsateatise", "metsateatist", "teatis", "teatise",
  "teatist", "teada", "anda", "andma", "annan", "esitan", "esitada", "esitama", "palun",
]);

export function volunteeredNoticeFilingCandidate(query) {
  if (typeof query !== "string" || query.length > 180) return null;
  for (const match of query.matchAll(/\p{L}+/gu)) {
    if (!/^\p{Lu}/u.test(match[0]) || match.index === 0) continue;
    const before = query.slice(0, match.index);
    if (!/[.!?;]\s*$/u.test(before) && !/^Keskkonnaamet\p{L}*$/u.test(match[0])) return null;
  }
  const text = query.toLocaleLowerCase("et").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (/[^a-z\s.,!?;]/u.test(text) || (text.match(/\?/gu) || []).length > 1) return null;
  const questionAt = text.search(/\b(?:kuidas|kuhu|kus)\b/u);
  if (questionAt <= 0) return null;
  const context = text.slice(0, questionAt);
  if (/[?!]/u.test(context)) return null;
  const contextWords = context.match(/[a-z]+/gu) || [];
  const questionWords = text.slice(questionAt).match(/[a-z]+/gu) || [];
  if (!contextWords.some((word) => /^mets[a-z]*$/u.test(word))
    || !contextWords.some((word) => /^(?:plaanin|plaanime|planeerin|kavatsen|kavatseme|soovin|soovime|tahan|tahaksin|sooviksin|motlen|motleme)$/u.test(word))) return null;
  // The cutting may refer to a portion of the forest rather than named trees.
  const mentionedCutting = contextWords.some((word) => /^(?:raie|raiet|raietoid)$/u.test(word));
  const plannedCutting = contextWords.some((word) => /^(?:raiuda|raiun|raiuma|raiumist|langetada|langetama)$/u.test(word))
    || (mentionedCutting && contextWords.includes("teha"))
    || (contextWords.includes("maha") && contextWords.includes("votta"));
  if (contextWords.some((word) => /^(?:naabr|voora|teise|kellegi|tema|sobra|sober|kahjust|ebaseadus|loppetatud|lopetatud)/u.test(word))
    || hasEarlyNamedPersonSensitiveAssociation(query) || hasEarlyBoundedNamedPrivateAssetAssociation(query)) return null;
  if (!plannedCutting || questionWords.some((word) => !REPORT_QUESTION_WORDS.has(word) && !REPORT_WORD.test(word))) return null;
  const asksReporting = questionWords.some((word) => REPORT_WORD.test(word))
    || (questionWords.includes("teada") && questionWords.some((word) => ["anda", "andma", "annan"].includes(word)))
    || (questionWords.some((word) => ["esitan", "esitada", "esitama"].includes(word))
      && questionWords.some((word) => ["metsateatis", "metsateatise", "metsateatist", "teatis", "teatise", "teatist"].includes(word)));
  return asksReporting ? "Kuidas esitada metsateatist?" : null;
}

// Remove only grammatical self-reference and the planned cutting action.
// Every other word stays for the central private-person classifier, and the
// public report question has already been fully consumed by the grammar above.
export function volunteeredNoticePrivacyResidual(query) {
  const questionAt = query.search(/\b(?:kuidas|kuhu|kus)\b/iu);
  if (questionAt <= 0) return null;
  return query.slice(0, questionAt)
    .replace(/(?<!\p{L})maha\s+(?:v[õo]tta|raiuda|raiuma|langetada|langetama)(?!\p{L})/giu, " ")
    .replace(/(?<!\p{L})(?:ma|mina|me|meie|mul|mulle|olen|oleme|kuulub|ostsin|ostsime|soetasin|soetasime|sain|plaanin|plaanime|planeerin|kavatsen|kavatseme|soovin|soovime|tahan|tahaksin|sooviksin|m[õo]tlen|m[õo]tleme|raiuda|raiun|raiuma|raiumist|langetada|langetama)(?!\p{L})/giu, " ");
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
