// An owner may ask how to report planned felling without knowing the form's
// name. Only a simple filing request can use this candidate: unknown words,
// extra questions, other people's work and reports of damage stay untouched.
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

export function noticeFilingCandidate(query) {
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
