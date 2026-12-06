import { definesLawTerm } from "./law-texts.mjs";
import { answersForestRegisterAccess } from "./forest_access.mjs";
import { analyzeQueryIntent, isNoticeFeeQuestion, isNoticeReviewDurationQuestion, supportsIntentConcept } from "./query_intent.mjs";
import { hasReviewedAnswerForms, matchesReviewedAnswerForm, matchesStrictReviewedAnswerForm } from "./question_wording.mjs";
import { forestEvidenceIntent, GENERIC_QUERY_CONTEXT_TERMS, queryRootVariants, queryTerms as expandedQueryTerms } from "./search_query_terms.mjs";
import { noticeFilingCandidate } from "./notice_query.mjs";
import { answersAskedDuration, splitTextPassages } from "./search_evidence.mjs";
import { numberOccurrences } from "./numeric_occurrences.mjs";
import { leadingDefinitionAcronym, parentheticalAcronymDefinition } from "./source_term_alias.mjs";
import { atomicTokensShareInflection } from "./llm_claim_grounding.mjs";
const ADMIN_CONTEXT_ROOTS = new Set([
  "tallinn", "tartu", "parnu", "parnumaa", "narva", "viljandi", "rakvere", "voru",
  "kuressaare", "haapsalu", "johvi", "harjumaa", "saaremaa", "kohtla", "ida", "virumaa",
]);
const QUESTION_FRAME_TERMS = new Set(["millal", "puhul"]);
const ASKER_FRAME_TERMS = new Set(["mul", "minu", "mu", "meil", "sul", "oma", "paar", "tahan", "tahaks", "soovin", "maha", "votta"]);
const ANSWER_STOP_WORDS = new Set(["vaja"]);
const NOTICE_TOPIC_CONTEXT_TERMS = new Set(["mets"]);
// Use and action roots frame a notice question without adding legal conditions.
const NOTICE_ANSWER_FRAME_TERMS = new Set([
  "ei", "erand", "erandi", "hind", "kogus", "kohustus", "kohustuslik", "maha", "maksab",
  "maksma", "mitu", "noue", "nouav", "pea", "peab", "pead", "peame", "pean", "peate",
  "puit", "puu", "puud", "riigiloiv", "suurus", "tasu", "teha", "tegema", "tuleb",
  "tuleks", "tulevad", "vaja", "vajadus", "vajalik", "votta", "euro", "esitamine",
  "tegem",
  "metsateatis", "summa", "tingimus",
]);
// These words describe who is asking for filing instructions, not a further
// legal condition on the procedure.
const NOTICE_PROCEDURE_ASKER_TERMS = new Set(["ma", "mina", "olen", "metsaomanik", "teen", "saan", "saaksin"]);
// A firewood subtype is covered by a cited rule about wood only when the answer names wood.
const NOTICE_ANSWER_EQUIVALENTS = new Map([["kuttepuu", ["puit"]]]);
const YEAR_COMPLEMENT_PATTERN = /^aasta(?:l|st|ks|ni|sse|le|ga|ta|te|tel)?$/u;
const NOTICE_LOCATION_ROOTS = new Set([...ADMIN_CONTEXT_ROOTS, "eesti"]);
const NON_ANSWER_TEXT_PATTERN = /^(?:esileht|avaleht)\b|\b(?:esileht\s+uudised|loe\s+edasi|laadi\s+alla|jaga\s+lehte|blogi\s+\d{2}\.\d{2}\.\d{4})\b/iu;
const CASE_ENDING_REMAINDER = /^[aeiou]?(?:d|de|des|dega|deks|dele|del|delt|dest|desse|ga|s|st|sse|le|l|lt|ks|ni|na|ta|t|te|tes|tele|id|ide|sid)?$/u;
const STATED_TIME_PATTERN = /\d|\b(?:jaanuar|veebruar|marts|aprill|mai|juuni|juuli|august|september|oktoober|november|detsember|kevad|suvi|suve|sugis|talv|alates|kuni|enne|parast|hiljemalt|jooksul|ajavahemik)\w*/u;
const ASKED_AREA_KINDS = ["hoiuala", "pusielupai", "sihtkaitsevoond", "piiranguvoond", "loodusreservaa", "rahvuspar", "talvituspai", "vaariselupai"];

function normalize(value = "") {
  return String(value || "")
    .toLocaleLowerCase("et")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/%/gu, " protsent ")
    .replace(/[^a-z0-9äöõüšž]+/gi, " ")
    .trim();
}

function queryTerms(query) {
  return analyzeQueryIntent(query).terms.map(normalize);
}

function answerRootMatches(token, root, strict = false) {
  if (hasReviewedAnswerForms(root)) {
    return strict
      ? matchesStrictReviewedAnswerForm(token, root)
      : matchesReviewedAnswerForm(token, root);
  }
  const stems = new Set(queryRootVariants(root).map(normalize).filter(Boolean));
  if (root.endsWith("mine") && root.length > 6) stems.add(root.slice(0, -4));
  return [...stems].some((stem) => token === stem || token.startsWith(stem));
}

function textHasQueryRoot(value, root, strict = false) {
  const words = normalize(value).split(/\s+/u).filter(Boolean);
  return words.some((word) => answerRootMatches(word, root, strict));
}
function isNoticeAnswerFrameTerm(term) {
  return NOTICE_ANSWER_FRAME_TERMS.has(term)
    || queryRootVariants(term).some((variant) => NOTICE_ANSWER_FRAME_TERMS.has(normalize(variant)));
}
function noticeAnswerTermCovered(text, term) {
  if (textHasQueryRoot(text, term)) return true;
  return queryRootVariants(term).some((variant) => (
    NOTICE_ANSWER_EQUIVALENTS.get(normalize(variant))
      ?.some((answerRoot) => textHasQueryRoot(text, answerRoot)) || false
  ));
}

// Prefix matching also erases requested fees and concepts such as sustainability.
const REVIEW_DURATION_FRAME_TERMS = new Set([
  "kaua", "kesta", "kestab", "kestavad", "kestma", "kestis", "kestnud", "kestus", "kestuse", "kestust",
  "menetlus", "menetluse", "menetlust", "menetluses", "menetluseks", "menetlusega",
  "menetlusel", "menetlusele", "menetlusest", "menetlemine", "menetlemise", "menetlemist",
  "menetletakse", "menetleda", "menetlema", "labivaatamine", "labivaatamise",
  "labivaatamist", "labivaatamisel", "labivaatamiseks",
  "selle",
]);

function isReviewDurationFrameTerm(term) {
  return REVIEW_DURATION_FRAME_TERMS.has(term);
}

function hasReviewDurationEvidence(text) {
  return String(text || "").split(/[.;!?]/u).some((part) => {
    const sentence = normalize(part);
    return /\b\d{1,3}\s+(?:too)?paev[a-z]*\b/u.test(sentence)
      && (/\b(?:menetl[a-z]*|labivaat[a-z]*)\b/u.test(sentence)
        || (/\bvaat[a-z]*\b/u.test(sentence) && /\blabi\b/u.test(sentence)));
  });
}

export function asksNoticeFilingProcedure(query) {
  const intent = analyzeQueryIntent(query);
  if (intent.topic !== "forest_notice" || intent.intent !== "procedure"
    || !intent.terms.includes("esitamine")) return false;
  if (!isNoticeReviewDurationQuestion(query)) return true;
  const text = normalize(query);
  // An already filed notice can be mentioned in a timing-only question.
  // Require an active filing action and a request for instructions before
  // treating it as a second question.
  return /\besita(?:da|ma|n|d|b|me|te|vad|ge|mine|mise|mist|misel|miseks)\b/u.test(text)
    && /\b(?:kuidas|kuhu|sammud?|juhis|juhend)\b/u.test(text);
}

function hasNoticeFilingInstructions(text) {
  const words = normalize(text);
  return /\bmetsaregistr[a-z]*\b/u.test(words)
    && /\bmetsateatis[a-z]*\b/u.test(words)
    && /\b(?:ava|avage|avada|logi|sisene|vali|valige|valida|taida|taitke)\b/u.test(words);
}

function isNoticeProcedureAskerTerm(term, intent) {
  return intent.topic === "forest_notice" && intent.intent === "procedure"
    && intent.terms.includes("esitamine") && NOTICE_PROCEDURE_ASKER_TERMS.has(term);
}

export function answersNoticeQualifiers(query, text) {
  const intent = analyzeQueryIntent(query);
  if (intent.topic !== "forest_notice") return true;
  const reviewDuration = isNoticeReviewDurationQuestion(query);
  if (reviewDuration && isNoticeFeeQuestion(query) && !/\b(?:riigiloiv|tasu|euro)[a-z]*\b/u.test(normalize(text))) return false;
  if (reviewDuration && !hasReviewDurationEvidence(text)) return false;
  if (reviewDuration && asksNoticeFilingProcedure(query) && !hasNoticeFilingInstructions(text)) return false;
  const hasYear = /\b\d{4}\b/u.test(normalize(query));
  const required = intent.terms.map(normalize).filter((term) => !GENERIC_QUERY_CONTEXT_TERMS.has(term)
    && !NOTICE_TOPIC_CONTEXT_TERMS.has(term)
    && !QUESTION_FRAME_TERMS.has(term)
    && !ASKER_FRAME_TERMS.has(term)
    && !ANSWER_STOP_WORDS.has(term)
    && !isNoticeProcedureAskerTerm(term, intent)
    && !isNoticeAnswerFrameTerm(term)
    && !(reviewDuration && isReviewDurationFrameTerm(term))
    && !(hasYear && YEAR_COMPLEMENT_PATTERN.test(term))
    && !(isNoticeFeeQuestion(query) && term === "esitamine"));
  if (!required.every((term) => noticeAnswerTermCovered(text, term))) return false;
  return [...NOTICE_LOCATION_ROOTS]
    .filter((root) => textHasQueryRoot(query, root))
    .every((root) => textHasQueryRoot(text, root));
}

// A reviewed catalogue page can carry one sentence about filing a forest
// notice beside the data the question actually asks for. Identify that
// boilerplate so it cannot be published as the answer to an unrelated query.
export function isForestNoticeFilingPassage(text) {
  const value = normalize(text);
  return /\b(?:metsateatis|metsateate)\w*\s+(?:(?:saab|tuleb|peab|voib)\s+)?esita\w*/u.test(value)
    || /\btaida\s+metsateatise\s+vorm\b/u.test(value);
}

// A model answer can quote a visible notice sentence that is irrelevant to
// the user's actual question. Only a question that asks about the notice may
// keep that wording, even when the cited passage itself is admissible.
export function noticeAnswerWithoutNoticeIntent(query, text) {
  const asked = normalize(query);
  if (/\b(?:metsateatis|raieteatis)\w*/u.test(asked)) return false;
  if (noticeFilingCandidate(query)) return false;
  if (/\b(?:luba|lubaa|lubaks)\b/u.test(asked)) return false;
  if (analyzeQueryIntent(query).topic === "forest_notice") return false;
  return isForestNoticeFilingPassage(text);
}

// Keep the grounded answer when one cited sentence is unrelated forest-notice
// boilerplate. The whole answer used to be blanked in that case, which turned
// a ready model answer into "Vastust ei leitud" for a question that never
// asked about filing a notice. Only the offending sentences leave; every
// remaining claim keeps its original citation and is checked again by the
// caller before publication.
export function withoutUnrelatedNoticePassages(query, draft) {
  const answer = draft?.answer;
  if (!answer || (!answer.intro && !(answer.parts || []).length)) return draft;
  if (!noticeAnswerWithoutNoticeIntent(query, [
    answer.intro,
    ...(answer.parts || []).map((part) => part?.text),
  ].filter(Boolean).join(" "))) return draft;
  const keepSentences = (text) => String(text || "")
    .split(/(?<=[.!?])\s+/u)
    .filter((sentence) => !isForestNoticeFilingPassage(sentence))
    .join(" ")
    .trim();
  const keptIntro = keepSentences(answer.intro);
  const keptParts = (answer.parts || [])
    .map((part) => ({ ...part, text: keepSentences(part?.text) }))
    .filter((part) => part.text);
  const unchanged = keptIntro === String(answer.intro || "").trim()
    && keptParts.length === (answer.parts || []).length
    && keptParts.every((part, index) => part.text === String(answer.parts[index]?.text || "").trim());
  if (unchanged) return draft;
  let intro = keptIntro;
  let introCitations = answer.introCitations;
  let parts = keptParts;
  if (!intro && parts.length) {
    const promoted = parts.shift();
    intro = promoted.text;
    introCitations = promoted.citations || introCitations;
  }
  if (!intro) return draft;
  return { ...draft, answer: { ...answer, intro, introCitations, parts } };
}

function shortenedQueryWords(query, terms) {
  return normalize(query).split(/\s+/u).filter((word) => word.length >= 7
    && terms.some((term) => {
      if (term.length < 3 || word.length - term.length < 3) return false;
      const at = word.indexOf(term);
      if (at < 0) return false;
      return at > 0 || !CASE_ENDING_REMAINDER.test(word.slice(term.length));
    }));
}

export function isNonAnswerText(value) {
  const text = String(value || "").replace(/\s+/gu, " ").trim();
  if (text.length < 25 || NON_ANSWER_TEXT_PATTERN.test(text)) return true;
  if (/^loomulikult\b/iu.test(text)) return true;
  if (/^hiljutised uudised\b|\bvaata k[oõ]iki\b/iu.test(text)) return true;
  if (/^(?:\p{L}+\s+)?\d{4}\s+autor\b|^autor\s*:/iu.test(text)) return true;
  if (/\b[a-z]{2,}__[a-z_]+/u.test(text)) return true;
  if ((text.match(/\.(?:pdf|xlsx?|docx?|zip|csv)\b/giu) || []).length >= 2) return true;
  const [first, second] = text.split(" ").map((word) => normalize(word));
  return Boolean(first && second && first.length >= 4 && second.startsWith(first));
}

export function statesAskedTime(query, text) {
  if (!/\bmillal\b/u.test(normalize(query))) return true;
  // "Millal loetakse mets küpseks?" asks for the classification criterion,
  // not a calendar date. The reviewed intent separately checks its evidence.
  if (forestEvidenceIntent(query)?.kind === "forest-felling-maturity") return true;
  return STATED_TIME_PATTERN.test(normalize(text));
}

export function answersAskedHectares(query, text) {
  if (!/\b(?:hektar\w*|ha)\b/u.test(normalize(query))) return true;
  return /\b(?:hektar\w*|ha)\b/u.test(normalize(text));
}

export function namesAskedAreaKind(query, text) {
  const asked = normalize(query);
  const answer = normalize(text);
  return ASKED_AREA_KINDS.every((area) => !asked.includes(area) || answer.includes(area));
}

export function statesAskedAge(query, text) {
  if (!/\bkui\s+vana\w*\b/u.test(normalize(query))) return true;
  return /\bvanus\w*|\b\d+\s*(?:aastat\b|-?aastane\w*)/u.test(normalize(text));
}

export function extractAnswersQuery(query, extract) {
  if (isNonAnswerText(extract)) return false;
  const text = normalize(extract);
  // "Miks" is a question word, not a fact the source must repeat. A bare
  // restatement of the effect still is not an explanation of its cause.
  if (/\bmiks\b/u.test(normalize(query))
    && !/\b(?:sest|kuna|tingit\w*|pohjust\w*|tulen\w*)\b/u.test(text)) return false;
  const intent = analyzeQueryIntent(query);
  const reviewDuration = isNoticeReviewDurationQuestion(query);
  if (reviewDuration && !answersNoticeQualifiers(query, extract)) return false;
  const terms = intent.terms.map(normalize)
    .filter((term) => !ADMIN_CONTEXT_ROOTS.has(term)
      && !GENERIC_QUERY_CONTEXT_TERMS.has(term)
      && !ANSWER_STOP_WORDS.has(term)
      && !(intent.topic === "forest_notice" && NOTICE_TOPIC_CONTEXT_TERMS.has(term))
      && !(reviewDuration && (term === "metsateatis" || isReviewDurationFrameTerm(term)))
      && !(reviewDuration && isNoticeAnswerFrameTerm(term))
      && !isNoticeProcedureAskerTerm(term, intent)
      && !(intent.topic === "forest_notice" && isNoticeFeeQuestion(query) && term === "esitamine"));
  const required = terms.filter((term) => term !== "miks" && !QUESTION_FRAME_TERMS.has(term) && !ASKER_FRAME_TERMS.has(term));
  if (terms.length && !required.length && !reviewDuration) return false;
  if (!required.every((term) => textHasQueryRoot(extract, term))) return false;
  if (!statesAskedTime(query, extract)) return false;
  if (!statesAskedAge(query, extract)) return false;
  return shortenedQueryWords(query, terms)
    .every((word) => text.includes(word.slice(0, Math.max(6, word.length - 3))));
}
export function rawLawLeadAnswersQuery(query, text) {
  if (!/^\(?\d+\p{L}?\)\s/u.test(String(text || "").trim())) return true;
  return extractAnswersQuery(query, text);
}

const AMOUNT_QUESTION = /^palju\b|\b(?:kui\s+(?:suur|lai|korge|pikk|palju|vana)\w*|mitu|mitme)\b/u;
const STATED_AMOUNT = /\d|\b(?:uks|uhe|kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuus|kuue|seitse|seitsme|kaheksa|uheksa|kumme|kumne|sada|saja|tuhat|tuhande|pool|poole)\b/u;

// An explicit per-hectare forest stock or growth request needs that same
// measure and its per-area unit in one numeric passage. A nearby hectare area
// or a different measure's per-hectare figure cannot supply the denominator.
function matchesForestPerAreaMeasure(query, text) {
  const question = normalize(String(query || "").normalize("NFKC"));
  if (!/\bhektar\w*\s+kohta\b|\bm3\s+ha\b|\btm\s+ha\b|\bhektaritagavara\w*|\bhektarivaru\w*/u.test(question)) return true;
  const subject = /\b\w*netojuurdekasv\w*/u.test(question)
    ? /\b\w*netojuurdekasv\w*/u
    : /\b\w*juurdekasv\w*/u.test(question)
      ? /\b\w*juurdekasv\w*/u
      : /\b\w*(?:tagavara|metsavaru|puiduvaru|hektarivaru)\w*/u.test(question)
        ? /\b\w*(?:tagavara|metsavaru|puiduvaru|hektarivaru)\w*/u
        : null;
  if (!subject) return true;
  return splitTextPassages(String(text || ""))
    .flatMap((passage) => passage.split(/;\s+|\s+(?:ja|ning|kuid|aga)\s+/iu))
    .some((passage) => {
      const candidate = normalize(passage.normalize("NFKC"));
      if (!subject.test(candidate)) return false;
      return /\b\d+(?:[ ,.]\d+)?\s*(?:miljon\w*\s+|tuhat\s+)?(?:m3|tm|tihumeetr\w*|kuupmeetr\w*)\s+(?:hektar\w*\s+kohta|ha\b)/u.test(candidate)
        || (/\bhektari(?:tagavara|varu)\w*/u.test(candidate)
          && /\b\d+(?:[ ,.]\d+)?\s*(?:m3|tm|tihumeetr\w*|kuupmeetr\w*)\b/u.test(candidate));
    });
}

// Explicit linear units define a measurable dimension. Keep the requested
// object and a number in that unit together in one clause, instead of letting
// an unrelated count or a different object's length stand in for the answer.
function matchesExplicitLinearMeasure(query, text) {
  const words = normalize(String(query || "").normalize("NFKC")).split(/\s+/u);
  const unitIndex = words.findIndex((word) => /^(?:kilomeetr\w*|km|meetr\w*|m)$/u.test(word));
  if (unitIndex < 0) return true;
  const unit = /^(?:kilomeetr|km)/u.test(words[unitIndex])
    ? /^(?:kilomeetr\w*|km)\b/u
    : /^(?:meetr\w*|m)\b/u;
  const frame = /^(?:kui|pikk\w*|lai\w*|suur\w*|mis|mitu|on|oli|olid|eesti\w*|aasta\w*|kohta|pikkus|laius|moodeti|\d+)$/u;
  const subjectWords = (tokens) => tokens.filter((word) => word.length >= 4 && !frame.test(word));
  const subject = subjectWords(words.slice(0, unitIndex)).at(-1)
    || subjectWords(words.slice(unitIndex + 1)).at(-1);
  if (!subject) return false;
  const requestedYears = [...new Set(String(query || "").match(/\b(?:19|20)\d{2}\b/gu) || [])];
  return splitTextPassages(String(text || ""))
    .flatMap((passage) => passage.split(/;\s+|\s+(?:ja|ning|kuid|aga)\s+/iu))
    .some((passage) => {
      const candidate = passage.normalize("NFKC").toLocaleLowerCase("et");
      if (!queryRootVariants(subject).some((variant) => normalize(candidate).includes(normalize(variant)))) return false;
      const citedYears = candidate.match(/\b(?:19|20)\d{2}\b/gu) || [];
      if (requestedYears.some((year) => !citedYears.includes(year))) return false;
      return numberOccurrences(candidate).some((occurrence) => (
        unit.test(candidate.slice(occurrence.end).trimStart())
      ));
    });
}

// For counted forest events and records, a number of hectares, cubic metres,
// percent or years in the same passage is not an event or record count.
function matchesForestEventCount(query, text) {
  const question = normalize(query);
  if (!/\b(?:mitu|mitme)\b/u.test(question)) return true;
  const subject = /\b(?:metsatulekahj|metsapoleng)\w*/u.test(question)
    ? /\b(?:metsatulekahj|metsapoleng)\w*/u
    : /\b(?:metsateati|raieteati)\w*/u.test(question)
      ? /\b(?:metsateati|raieteati)\w*/u
      : /\bmetsaeraldis\w*/u.test(question) ? /\bmetsaeraldis\w*/u : null;
  if (!subject) return true;
  return splitTextPassages(String(text || ""))
    .flatMap((passage) => passage.split(/;\s+|\s+(?:ja|ning|kuid|aga)\s+/iu))
    .some((passage) => {
      const candidate = normalize(passage.normalize("NFKC"));
      if (!subject.test(candidate)) return false;
      const counts = candidate
        .replace(/\b(?:19|20)\d{2}\b/gu, " ")
        .replace(/\b\d+(?:[ ,.]\d+)?\s*(?:(?:tuhat|miljon\w*)\s+)?(?:ha|hektar\w*|protsent\w*|m3|tm|tihumeetr\w*|kuupmeetr\w*|aasta\w*|paev\w*)\b/gu, " ");
      return STATED_AMOUNT.test(counts);
    });
}

// "Kui palju, mitu" is answered by an amount; a source sentence without one
// ("RMK ei ole ühtki vääriselupaika raiunud") does not answer it.
export function givesAskedAmount(query, text) {
  // A year or a year range ("1999–2025 aegridu") is not the amount.
  const withoutYears = normalize(text).replace(/\b(?:19|20)\d{2}\b/gu, " ");
  // "… ei ole avaldatud; andme puudumine ei tähenda nullväärtust" is an honest
  // answer without an amount.
  if (/\bei ole\b[^.]{0,120}\bavaldatud\b/u.test(normalize(text))) return true;
  return (!AMOUNT_QUESTION.test(normalize(query)) || STATED_AMOUNT.test(withoutYears))
    && answersAskedDuration(query, text)
    && matchesForestPerAreaMeasure(query, text)
    && matchesForestEventCount(query, text)
    && matchesExplicitLinearMeasure(query, text);
}

// "Üle 100 aasta vana" asks about stand age; county forest cover does not answer it.
export function namesAskedAgeClass(query, text) {
  return !/\b\d+\s+aasta\w*\s+van\w*/u.test(normalize(query)) || /\bvan(?:a|u|us|ad|em|im)\w*/u.test(normalize(text));
}

// A clear-cut question is not answered by a passage that never names clear-cutting.
export function namesAskedClearcut(query, text) {
  return !/\blageraie\w*/u.test(normalize(query)) || /lageraie|\blan(?:k|gi?|ge)\w*|raiesmik/u.test(normalize(text));
}

export function answersPermissionQuestion(query, text) {
  if (!/\b(?:lubatud|lubatav\w*|keelatud)\b/u.test(normalize(query))) return true;
  return /\b(?:luba\w*|tohi\w*|keela\w*|nou[dt]\w*|piirang\w*|voib|voi[bm]\w*|peab|seadus\w*|maarus\w*|kuni)\b/u.test(normalize(text));
}

const PROTECTED_AREA_WORD = /\b(?:kaitseal\w*|hoiual\w*|pusielupai\w*|sihtkaitsevoond\w*|piiranguvoond\w*|rahvuspar\w*|loodusreservaa\w*|kaitstav\w*\s+(?:al|loodusobjekt)\w*)\b/u;
const PERMISSION_FRAME = /\b(?:lubat\w*|lubama\w*|tohi\w*|voib|voivad|voin|voiks\w*|keelat\w*|piirat\w*)\b/u;
const PERMISSION_WITNESS = /\b(?:luba\w*|tohi\w*|keela\w*|piira\w*|nou[dt]\w*|peab|seadus\w*|maarus\w*|eeskir\w*|kaitsekorr\w*|tingimus\w*|kooskolast\w*)\b/u;
const POSSIBILITY_MODAL = /\b(?:voib|voivad|voiks\w*)\b/u;
const PROTECTED_ACTIVITY_CONTEXT = /^(?:kaitseal|hoiual|pusielupai|sihtkaitsevoond|piiranguvoond|rahvuspar|loodusreservaa|kaitstav|loodusobjekt|piirang|tingimus|eeldus|seadus|eeskiri|lubat|keelat|oigus|tegevus|tegem|kehtiv|piirkond|territoorium)/u;
const GENERIC_ACTIVITY_WORD = /^(?:mets|metsa|metsas|metsast|metsal|metsale|metsad|metsade|metsades|metsadele|metsi|metsis|metsist|ma|mina|minu|meie|oma|selle|selles|seal|alal|maa|teha|tegema|tee|ei|mitte|pole)$/u;
const ACTIVITY_ENDING = /(?:miseks|misel|misest|misele|misega|mine|mise|mist|mised|use|ust|us|da|ta|ma|t|i|u)$/u;

function activityTermCovered(term, answerWords) {
  const raw = normalize(term);
  const bases = new Set([raw, ...expandedQueryTerms(raw).map(normalize)]);
  if (raw.startsWith("metsa") && raw.length > 9) bases.add(raw.slice(5));
  for (const base of bases) {
    if (!base || GENERIC_ACTIVITY_WORD.test(base)) continue;
    if (hasReviewedAnswerForms(base)) {
      for (const word of answerWords) {
        if (matchesReviewedAnswerForm(word, base)) return true;
        // A reviewed action can be the second half of a compound, such as a
        // named type of cutting. It must match a whole reviewed suffix.
        for (let at = 3; word.length <= 64 && at <= word.length - 3; at += 1) {
          if (matchesReviewedAnswerForm(word.slice(at), base)) return true;
        }
      }
    }
    const root = base.replace(ACTIVITY_ENDING, "");
    const roots = [base, root, root.length >= 5 ? root.replace(/[aeiu]$/u, "") : ""]
      .filter((value) => value.length >= 4);
    for (const value of roots) {
      const compact = value.replace(/([bcdfghjklmnpqrstvwxyz])\1+/gu, "$1");
      if (answerWords.some((word) => word.includes(value)
        || word.replace(/([bcdfghjklmnpqrstvwxyz])\1+/gu, "$1").includes(compact))) return true;
    }
  }
  return false;
}

function isAdministrativeActivityContext(term) {
  for (const root of ADMIN_CONTEXT_ROOTS) {
    if (term === root || (root.length >= 4 && term.startsWith(root))) return true;
  }
  return false;
}

function answersProtectedActivity(query, text, intent) {
  const asked = normalize(query);
  if (intent.topic === "forest_notice" || !PROTECTED_AREA_WORD.test(asked) || !PERMISSION_FRAME.test(asked)) return true;
  const actions = intent.terms.map(normalize).filter((term) => term.length >= 4
    && !PROTECTED_ACTIVITY_CONTEXT.test(term) && !GENERIC_ACTIVITY_WORD.test(term)
    && !isAdministrativeActivityContext(term));
  if (!actions.length) return true;
  const clauses = splitTextPassages(text).flatMap((passage) => passage.split(/(?:,\s*)?\b(?:kuid|aga|ent)\b/u))
    .map(normalize).filter(Boolean);
  return actions.every((term) => clauses.some((clause) => {
    const words = clause.split(/\s+/u).filter(Boolean);
    if (!activityTermCovered(term, words)) return false;
    if (PERMISSION_WITNESS.test(clause)) return true;
    const modal = POSSIBILITY_MODAL.exec(clause);
    if (!modal) return false;
    const following = clause.slice(modal.index + modal[0].length).trim().split(/\s+/u).filter(Boolean);
    return activityTermCovered(term, following) || following.some((word) => /^(?:teha|teostada|korraldada)$/u.test(word));
  }));
}

const ASKED_CONCEPTS = [
  { asks: /toetus|taotlus|huvitis/u, answers: /toetus|toetami|taotl|rahasta|huvit|kompens|meetm/u },
  { asks: /puhapaev|laupaev|nadalavahetus|riigipuha/u, answers: /puhapaev|laupaev|nadalavahetus|riigipuha/u },
  { asks: /\beramets\w*|\beraomand\w*|\beramaa\w*/u, answers: /eramets|eraomand|erao|eramaa|metsaomanik|eramaad? kokku/u },
  { asks: /\briigimets\w*/u, answers: /riigimets|\brmk\b|riigimaa|riigi omand/u },
  // Living growing stock does not answer a question about dead wood.
  { asks: /\b(?:surnud|kuivanud|lamapuu\w*|tuuleheide\w*)\b/u, answers: /\b(?:surnud|surev\w*|kuiv\w*|lamapuu\w*|tuuleheit\w*)/u },
  { asks: /kaitsevoon\w*.*\b(?:joe|jogi|joge|jarve|veekogu\w*|kalda\w*)\b/u, answers: /veekogu|\bjo(?:e|gi|ge)\b|jarve|kalda|ranna/u },
];
function askedDefinitionTerm(query) {
  const intent = analyzeQueryIntent(query);
  const normalizedQuery = normalize(query);
  const meaningFrame = normalizedQuery.match(/^(.+?)\s+(?:mis|mida) see(?:\s+\p{L}+){0,2}\s+tahendab$/u)?.[1];
  const definitionFrame = intent.intent === "definition"
    ? normalizedQuery.match(/^mis on (.+)$/u)?.[1]
    : "";
  const subject = meaningFrame || definitionFrame;
  if (intent.intent === "definition" && intent.topic === "clearcut" && supportsIntentConcept(intent)) return "lageraie";
  if (!subject && intent.intent !== "definition") return "";
  const terms = intent.terms.map(normalize);
  if (!subject) return terms.length === 1 ? terms[0] : "";
  return terms.filter((term) => textHasQueryRoot(subject, term, true))
    .sort((left, right) => right.length - left.length)[0] || "";
}

export function citedDefinitionExpansion(query, text, citedBodies = []) {
  const defined = askedDefinitionTerm(query);
  if (!defined) return "";
  const excerpt = String(text || "").trim();
  const acronym = leadingDefinitionAcronym(excerpt);
  if (!acronym || textHasQueryRoot(excerpt, defined, true)) return "";
  const asked = normalize(query);
  const expansions = new Map();
  for (const body of citedBodies) {
    for (const passage of splitTextPassages(body)) {
      const alias = parentheticalAcronymDefinition(passage);
      if (alias?.acronym === acronym) expansions.set(normalize(alias.name), alias.name);
    }
  }
  if (expansions.size !== 1) return "";
  const [[name, expansion]] = expansions;
  return textHasQueryRoot(expansion, defined, true) && ` ${asked} `.includes(` ${name} `) ? expansion : "";
}

export function namesDefinitionTerm(query, text, citedBodies, { deterministicEvidence = false } = {}) {
  const defined = askedDefinitionTerm(query);
  if (!defined) return true;
  // An unreviewed definition term may inflect, but a search prefix can erase
  // its distinguishing ending and turn a neighboring subject into the answer.
  const namesSubject = deterministicEvidence && !hasReviewedAnswerForms(defined)
    ? normalize(text).split(" ").some((word) => atomicTokensShareInflection(word, defined))
    : textHasQueryRoot(text, defined, true);
  return namesSubject || Boolean(citedBodies?.length && citedDefinitionExpansion(query, text, citedBodies));
}

export function answersAskedConcept(query, text, citedDefinitionBodies) {
  if (!answersPermissionQuestion(query, text)) return false;
  if (!answersNoticeQualifiers(query, text)) return false;
  if (!statesAskedTime(query, text)
    || !statesAskedAge(query, text)
    || !answersAskedHectares(query, text)
    || !namesAskedAreaKind(query, text)
    || !namesDefinitionTerm(query, text, citedDefinitionBodies)) return false;
  const intent = analyzeQueryIntent(query);
  if (!answersProtectedActivity(query, text, intent)) return false;
  if (intent.intent === "definition" && intent.topic === "clearcut"
    && supportsIntentConcept(intent) && !definesLawTerm(query, text)) return false;
  if (!answersForestRegisterAccess(forestEvidenceIntent(query)?.kind, text)) return false;
  const normalizedQuery = normalize(query);
  const normalizedText = normalize(text);
  if (/^hiljutised uudised\b|\bvaata koiki\b/u.test(normalizedText) || /\b[a-z]{2,}__[a-z_]+/u.test(String(text))) return false;
  return ASKED_CONCEPTS.every(({ asks, answers }) => !asks.test(normalizedQuery) || answers.test(normalizedText));
}

export function continuationTermsCovered(question, text) {
  const continuationFrames = new Set([
    "aga", "ja", "kuid", "ning", "voi", "see", "seda", "selle", "sellel", "selles",
    "sellest", "seal", "sinna", "sealt", "need", "neid", "nende", "sama", "samuti",
    "ka", "siis", "nii", "kehtib",
  ]);
  const terms = analyzeQueryIntent(question).terms.map(normalize).filter((term) => (
    !QUESTION_FRAME_TERMS.has(term)
    && !ASKER_FRAME_TERMS.has(term)
    && !ANSWER_STOP_WORDS.has(term)
    && !GENERIC_QUERY_CONTEXT_TERMS.has(term)
    && !continuationFrames.has(term)
  ));
  if (!terms.length) return false;
  return terms.every((term) => {
    const stem = term.length >= 6 ? term.slice(0, Math.max(4, term.length - 2)) : term;
    return normalize(text).split(/\s+/u).some((word) => word === term || word.startsWith(stem));
  });
}

// A card is accepted only when the question's leading subject appears in the
// answer text or the cited excerpts. The question's own longest content term
// stands in for its subject: a character-level neighbour ("metsandmed" against
// "metsaandide") is not an answer about the same subject, while a reviewed
// figure under a neighbouring form of the right subject still is.
const GENERIC_QUESTION_VERBS = new Set([
  "tuleb", "tulevad", "tuli", "tulid", "saab", "saavad", "sai", "said",
  "peab", "peavad", "voib", "voivad", "voiks", "voiksid", "on", "oli", "olid",
  "olen", "oleme", "teeb", "teevad", "annah", "annavad", "naitab", "naitavad",
  "tahendab", "tahendavad", "kehtib", "kehtivad", "kuulub", "kuuluvad",
  "loetakse", "leitakse", "kogutakse", "parineb", "parinevad", "soltub",
  "soltuvad", "puudutab", "puudutavad", "kehtib",
]);

export function answerEvidenceNamesQuestionSubject(query, text) {
  const question = String(query || "").trim();
  const evidence = String(text || "").trim();
  if (!question || !evidence) return false;
  const terms = analyzeQueryIntent(question).terms.map(normalize)
    .filter((term) => term.length > 2
      && !ADMIN_CONTEXT_ROOTS.has(term)
      && !GENERIC_QUERY_CONTEXT_TERMS.has(term)
      && !QUESTION_FRAME_TERMS.has(term)
      && !ANSWER_STOP_WORDS.has(term));
  if (!terms.length) return true;
  const subjects = terms.filter((term) => !GENERIC_QUESTION_VERBS.has(term));
  if (!subjects.length) return true;
  return subjects.some((term) => textHasQueryRoot(evidence, term));
}

export function citedEvidenceAnswersQuestion(question, answer, sources = []) {
  const query = String(question || "").trim();
  if (!query) return false;
  const meaningful = queryTerms(query).filter((term) => !ADMIN_CONTEXT_ROOTS.has(term)
    && !GENERIC_QUERY_CONTEXT_TERMS.has(term)
    && !QUESTION_FRAME_TERMS.has(term)
    && !ANSWER_STOP_WORDS.has(term));
  if (!meaningful.length) return false;
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return false;
  const citationNumbers = (values) => (Array.isArray(values) ? values : [])
    .filter((value) => typeof value === "number" && Number.isInteger(value) && value > 0);
  const parts = Array.isArray(answer.parts) ? answer.parts : [];
  const cited = new Set([
    ...citationNumbers(answer.introCitations),
    ...parts.flatMap((part) => (part && typeof part === "object" && !Array.isArray(part)
      ? citationNumbers(part.citations)
      : [])),
  ]);
  if (!cited.size) return false;
  return (Array.isArray(sources) ? sources : []).some((source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return false;
    if (typeof source.citation !== "number" || !cited.has(source.citation)) return false;
    const excerpt = typeof source.evidenceExcerpt === "string" ? source.evidenceExcerpt : "";
    if (!excerpt.trim()) return false;
    return extractAnswersQuery(query, excerpt) && answersAskedConcept(query, excerpt);
  });
}

const REPEATED_ANSWER_SHARE = 0.8;

export function repeatsEarlierAnswer(text, earlierAnswers = [], { title = "", question = "" } = {}) {
  const normalizedTitle = normalize(title);
  if (normalizedTitle && normalizedTitle !== normalize(question)
    && earlierAnswers.every((earlier) => !normalize(earlier).includes(normalizedTitle))) return false;
  const words = new Set(normalize(text).split(/\s+/u).filter((word) => word.length > 3));
  if (words.size < 5) return false;
  return earlierAnswers.some((earlier) => {
    const seen = new Set(normalize(earlier).split(/\s+/u));
    return [...words].filter((word) => seen.has(word)).length / words.size >= REPEATED_ANSWER_SHARE;
  });
}

const REPEATED_ANSWER_NOTE = "See vastus kordab eelmises vastuses antud teavet.";

export function withRepeatedAnswerNote(answer) {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return answer;
  const raw = answer.note;
  if (!(raw === undefined || raw === null || typeof raw === "string" || Array.isArray(raw))) return answer;
  const note = (Array.isArray(raw) ? raw.map((entry) => String(entry ?? "")).join(" ") : String(raw ?? "")).trim();
  if (note.includes(REPEATED_ANSWER_NOTE)) return answer;
  if (note && note.length + 1 + REPEATED_ANSWER_NOTE.length > 700) return answer;
  return { ...answer, note: note ? `${note} ${REPEATED_ANSWER_NOTE}` : REPEATED_ANSWER_NOTE };
}
