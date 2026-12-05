import { createHash } from "node:crypto";
import { specialistSubjectVariants } from "./topic-keywords.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { comparisonSubjectCoverage } from "./comparison_query.mjs";
import { containsAnswerDirective, evidencePackMatchesSources } from "./evidence-pack.mjs";
import { sourceEvidenceBinding } from "./source-identity.mjs";
import { guidanceEvidenceAppliesToQuery, visibleSourceAppliesToClaim } from "./source_applicability.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, SOURCE_EVIDENCE_COPY_CHARS } from "./source-registry.mjs";
import { answersAskedConcept, answersAskedHectares, extractAnswersQuery } from "./answer_coverage.mjs";
import { claimTokens, safeSemanticInference, sameAuthorizationScope, tokensShareStem } from "./llm_claim_grounding.mjs";
import { relationshipClaimHasPassageWitness } from "./proposition-grounding.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { assertAnswerAddressesQuery } from "./llm_answer_validation.mjs";
import { allowsGeneralModelReading, allowsGeneralReading, openAnswerRelationMatches, openSourcePermission } from "./open_question_alignment.mjs";
import { condenseRedundantSentences } from "./search_public_response.mjs";
import { NO_ANSWER_EYEBROW, NO_ANSWER_INTRO } from "./search_response.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import {
  forestEvidenceIntent,
  normalize,
  queryTerms,
  rootIsDomain,
  textHasActionRoot,
  textHasQueryRoot,
} from "./search_query_terms.mjs";
import {
  assessEvidence,
  currentLawComparisonDescriptions,
  hasCompleteSentenceEnding,
  passageDisclaimsEvidence,
  splitTextPassages,
  splitTextSentences,
} from "./search_evidence.mjs";

// These are question wording equivalents, not replacement source text. They
// apply to any subject and only when the selected passage states the relation.
function extractComparisonQuery(query, passage) {
  let comparable = String(query || "");
  const text = normalize(passage);
  // An information source is not evidence of the subject's origin.
  if (/\ballika\w*/u.test(text)
    && !/\b(?:lisa)?(?:info|teab|teave|andme|veebi|leht|portaal|juhend|artikkel|aruanne|register)\w*/u.test(text)) {
    comparable = comparable.replace(/\b(?:päritolu|paritolu)\b/giu, "allikas");
  }
  if (/\bteavita\w*/u.test(text)) {
    comparable = comparable.replace(/\bteata(?:da|mine|mist)\b/giu, "teavitada");
  }
  // Only an actual construction of the named object can imply "new".
  // Rebuilding or describing an existing object cannot supply that qualifier.
  const newObject = /\buue\s+([\p{L}]+)/u.exec(normalize(comparable))?.[1];
  if (newObject
    && queryTerms(comparable).includes("ehitamine")
    && textHasQueryRoot(passage, newObject)
    && /\b(?:raja|ehita|ehitus|pustita)\w*/u.test(text)
    && !/\b(?:olemasolev|vana|varem|renoveer|rekonstrueer)\w*/u.test(text)) {
    comparable = comparable.replace(/\buue\s+/giu, "");
  }
  return comparable;
}

export function reviewedExtractAddressesQuery(query, passage, source) {
  if (!passage || !source || passageDisclaimsEvidence(passage)) return false;
  const candidate = {
    ...source,
    summary: passage,
    content: passage,
    excerpt: "",
    answer: "",
  };
  // Test the selected passage itself, not other words in the reviewed page.
  return assessEvidence(extractComparisonQuery(query, passage), [candidate]).strong === true;
}

function passageQueryCoverage(query, passage) {
  const roots = queryTerms(extractComparisonQuery(query, passage));
  if (!roots.length) return 0;
  return roots.filter((root) => textHasQueryRoot(passage, root)).length / roots.length;
}

function passageDirectness(query, passage) {
  const roots = queryTerms(query);
  const text = normalize(passage);
  const cleanQuery = normalize(query);
  const years = cleanQuery.match(/\b(?:19|20)\d{2}\b/gu) || [];
  // Describing what a page covers is navigation, not an explanation of the
  // subject. Prefer its actual factual passage even with fewer exact words.
  const pageDescription = /\b(?:juhend|leht|artikkel|ulevaade|andmestik)\w*\s+(?:selgita|kirjelda|tutvusta|sisalda|kasitle)\w*/u.test(text);
  const unrelatedEvent = /\b(?:seminar|konverents|koolitus|registreeru)\w*/u.test(text)
    && !/\b(?:seminar|konverents|koolitus|uritus)\w*/u.test(cleanQuery);
  const yearScore = (years.length ? (years.every((year) => text.includes(year)) ? 20 : -20) : 0)
    - (pageDescription || unrelatedEvent ? 24 : 0);
  if (/\b(?:ohtlik|kahjulik|terviserisk|tervisemoju|risk)\w*/u.test(cleanQuery)) {
    const consequence = /\b(?:haigestu|kopsuvah|vahki|vahk|kahjusta|murgi|surma|suremu|hingamis|tervisehaire)\w*/u.test(text);
    return yearScore + (consequence ? 20 : 0);
  }
  if (/\b(?:paritolu|parineb|tekib|tekkimise|pohjustab)\b/u.test(cleanQuery)) {
    const origin = /\b(?:allikas|allikaks|parineb|tekib|tekivad|pohjustab|pohjustavad)\b/u.test(text);
    return yearScore + (origin ? 20 : 0);
  }
  if (roots.includes("keskkonnamoju")) {
    const subjectRoots = roots.filter((root) => !["keskkonnamoju", "ida", "virumaa"].includes(root));
    const hasSubject = subjectRoots.some((root) => textHasQueryRoot(text, root));
    const hasImpact = textHasQueryRoot(text, "keskkonnamoju");
    const concreteImpact = /\b(?:pohjave|pinnave|joogive|mura|lohket|tolm|hairing|leevend|enneta|taaskasut|aherain|eluslood|maastik|kahju)\w*/u.test(text);
    const procedureOnly = /\b(?:nousolek|komisjon|vallavalits|ministeerium|avalik rahvakoosolek)\w*/u.test(text)
      && !concreteImpact;
    return yearScore
      + (hasSubject && hasImpact ? 20 : 0)
      + (concreteImpact ? 12 : 0)
      - (procedureOnly ? 18 : 0);
  }
  if (roots.some((root) => ["muutus", "kasv"].includes(root))
    && roots.some((root) => ["noor", "vanus"].includes(root))) {
    const hasForestAge = text.includes("mets") && /\b(?:noor|vanus|vana)\w*/u.test(text);
    const hasDirection = /\b(?:suuren|vahen|lang|kahan|pusi)\w*/u.test(text);
    return yearScore + (hasForestAge && hasDirection ? 20 : 0);
  }
  // Guidance questions need an instruction, not a description of the page.
  const guidanceQuestion = /\b(?:kuidas|mida\s+teha|mida\s+peab|kuhu|kus\s+saab|millised\s+on\s+nouded|kuidas\s+valtida|kuidas\s+taotleda)\b/u.test(normalize(query))
    && !/\b(?:kui\s+palju|kui\s+suur|pindala|osakaal|muutunud|muutus|trend|aastatel|arv|kogus|protsent)\b/u.test(normalize(query));
  if (guidanceQuestion) {
    const adviceText = /\b(?:tuleb|peab|soovita\w*|valdi\w*|valtida|eemalda\w*|kuivata\w*|tuuluta\w*|puhasta\w*|kontrolli\w*|taotle\w*|esita\w*|hoia\w*|vaheta\w*|paranda\w*|koguge|vii\b|viia\b|registreeri\w*)\b/u.test(text);
    // An imperative sentence is only an answer when it is about the question's
    // own action. Otherwise a disposal sentence on a sorting page could answer
    // "how do I sort bio-waste" merely because it contains "viia".
    const terms = queryTerms(extractComparisonQuery(query, passage));
    const actions = terms.filter((term) => term.length >= 5 && /(?:da|ma|mine|takse|tud|nud)$/u.test(term) && !term.endsWith("maa"));
    const advice = adviceText && (actions.length === 0 || actions.some((term) => textHasActionRoot(passage, term)));
    const meta = /\b(?:kasitleb|sisaldab|annab\s+ulevaate|on\s+puhendatud|tutvustab|leiad|naed)\b/u.test(text);
    const chrome = /\b(?:avakuva|infosusteem|menuu|otsing|avaandmed|juhatus)\b/u.test(text);
    return yearScore + (advice ? 14 : 0) - (meta ? 16 : 0) - (chrome ? 10 : 0);
  }
  return yearScore;
}


// Only this simple active question form proves the actor without interpreting
// an object or a quoted section title as the subject of the action.
function objectQuestionWords(query) {
  const words = normalize(query).split(" ");
  if (words[0] !== "mida" || words.length < 3 || words.length > 8) return null;
  const verb = words[1];
  return verb.endsWith("b") || verb.endsWith("vad") ? words : null;
}

function exactObjectQuestionActor(query, sentence) {
  const words = objectQuestionWords(query);
  if (!words) return false;
  const verb = words[1];
  const subject = words.slice(2);
  const statement = normalize(sentence).split(" ");
  return statement.length > subject.length + 1
    && subject.every((word, index) => statement[index] === word)
    && statement[subject.length] === verb;
}

const QUOTED_OR_GROUPED = /[\p{Pi}\p{Pf}\p{Ps}\p{Pe}"'`]/u;

// Mask delimited text only for checking the source's main assertion. The
// original text, including every qualification, is the only publishable text.
const GROUP_DELIMITERS = new Map([
  ["(", { ends: ")", quoted: false }],
  ["[", { ends: "]", quoted: false }],
  ["{", { ends: "}", quoted: false }],
  ["„", { ends: "“”", quoted: true }],
  ["“", { ends: "”", quoted: true }],
  ["‚", { ends: "‘’", quoted: true }],
  ["‘", { ends: "’", quoted: true }],
  ["«", { ends: "»", quoted: true }],
  ["‹", { ends: "›", quoted: true }],
  ['"', { ends: '"', quoted: true }],
  ["'", { ends: "'", quoted: true }],
  ["`", { ends: "`", quoted: true }],
]);

function withoutDelimitedText(value) {
  const result = [];
  const groups = [];
  for (const character of String(value || "").normalize("NFKC")) {
    const active = groups.at(-1);
    if (active) {
      if (active.ends.includes(character)) groups.pop();
      else if (!active.quoted && GROUP_DELIMITERS.has(character)) groups.push(GROUP_DELIMITERS.get(character));
      else if (!active.quoted && QUOTED_OR_GROUPED.test(character)) return null;
      result.push(" ");
    } else if (GROUP_DELIMITERS.has(character)) {
      groups.push(GROUP_DELIMITERS.get(character));
      result.push(" ");
    } else if (QUOTED_OR_GROUPED.test(character)) {
      return null;
    } else {
      result.push(character);
    }
  }
  return groups.length ? null : result.join("").replace(/\s+/gu, " ").trim();
}

function unprovenGroupedPlannedExtract(query, document, plan, text) {
  if (!QUOTED_OR_GROUPED.test(text) || !cardAnswersQueryWords(query, text)
    || !plan?.strong || plan.requiresStrictScopeEvidence || plan.requiredOnly
    || plan.requiredRoles?.length || plan.missingEvidenceRequirements?.length
    || !objectQuestionWords(query) || !allowsGeneralReading(query) || !allowsGeneralModelReading(query)) return false;
  const source = withoutDelimitedText(document?.content);
  const selected = withoutDelimitedText(text);
  if (!source || !selected) return true;
  const sourceSentences = new Set(splitTextSentences(source));
  return !splitTextSentences(selected).some((sentence) => hasCompleteSentenceEnding(sentence)
    && sourceSentences.has(sentence) && exactObjectQuestionActor(query, sentence)
    && cardAnswersQueryWords(query, sentence) && answersAskedConcept(query, sentence)
    && openAnswerRelationMatches(query, sentence));
}

// An alternate may replace a nonresponsive extract only when the entire
// permitted source body fits. This keeps every qualification and every
// planned passage, in source order, rather than guessing a context window.
function alternatePlannedWindow(query, document, plan, plannedText) {
  if (!plannedText || cardAnswersQueryWords(query, plannedText)
    || !plan?.strong || plan.directDocumentId !== document?.id
    || plan.supportingDocumentIds?.length !== 1 || plan.supportingDocumentIds[0] !== document.id
    || plan.requiresStrictScopeEvidence || plan.requiredOnly || plan.requiredRoles?.length
    || plan.missingEvidenceRequirements?.length || splitIndependentQuestions(query)
    || !allowsGeneralReading(query) || !allowsGeneralModelReading(query)
    || !guidanceEvidenceAppliesToQuery(document, query)) return "";
  const permission = openSourcePermission(document);
  if (!permission) return "";
  const original = String(document.content || "");
  // Without a full quotation parse, an apparent assertion can be an example
  // whose opening delimiter is in a previous sentence. Leave that to the
  // ordinary reader instead of treating it as a deterministic extract.
  if (QUOTED_OR_GROUPED.test(original)) return "";
  // Publisher-backed records must still carry the complete body whose digest
  // was observed, not a projected prefix with a later qualification missing.
  if (permission.binding && (!document._contentHash
    || createHash("sha256").update(original).digest("hex") !== document._contentHash)) return "";
  const copy = projectSourceCopy(document, {
    purpose: "evidence", strict: true, limit: SOURCE_EVIDENCE_BODY_CHARS,
  });
  if (!copy.permitted || !copy.fields.content) return "";
  const compact = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const body = compact(copy.fields.content);
  const limit = Math.min(permission.limit ?? SOURCE_EVIDENCE_COPY_CHARS, SOURCE_EVIDENCE_COPY_CHARS, 680);
  if (body !== compact(original) || body.length > limit || QUOTED_OR_GROUPED.test(body) || containsAnswerDirective(body)
    || sanitizeLlmEvidenceText(body, { preserveText: true }).replace(/\s+/gu, " ").trim() !== body
    || !visibleSourceAppliesToClaim(document, body)
    || !openAnswerRelationMatches(query, body)) return "";
  const sentences = splitTextSentences(body);
  if (!sentences.length || sentences.some((sentence) => !hasCompleteSentenceEnding(sentence))) return "";
  const planned = plan.passagesByDocument?.[document.id];
  if (!Array.isArray(planned) || !planned.length || !Array.isArray(plan.passages) || !plan.passages.length) return "";
  for (const passages of [planned, plan.passages]) {
    let position = 0;
    for (const passage of passages) {
      const text = compact(passage);
      const found = text ? body.indexOf(text, position) : -1;
      if (found < 0) return "";
      position = found + text.length;
    }
  }
  if ((plan.evidenceGroups || []).some((group) => !group.some((term) => normalize(body).includes(normalize(term))))) return "";
  for (const anchor of sentences) {
    if (anchor.length < 35 || anchor.includes("?") || passageDisclaimsEvidence(anchor)
      || containsAnswerDirective(anchor)
      || normalize(anchor).split(" ").some((word) => ["ei", "pole", "mitte", "ega"].includes(word))
      || !exactObjectQuestionActor(query, anchor)
      || !cardAnswersQueryWords(query, anchor) || !answersAskedConcept(query, anchor)
      || !openAnswerRelationMatches(query, anchor)) continue;
    try {
      assertAnswerAddressesQuery(anchor, query);
      return body;
    } catch {
      // Another sentence can still answer the question.
    }
  }
  return "";
}


// A question that asks how to protect a forest wants the measure, not the
// symptom list. The same source usually holds both, so the passage order has
// to follow the question instead of the page layout.
const PREVENTION_QUESTION = /(?:kuidas|mismoodi|mis\s+aitab|mida\s+(?:teha|ette\s+võtta))[^?]{0,80}(?:kaitsta|kaitse|ära\s+hoida|hoida\s+ära|ennetada|ennetus|vältida|tõrjuda|tõrje)/iu;
const PREVENTION_TOPIC = /(?:ära\s+hoida|ennetus(?:meetm)?|tõrje(?:meetm)?|kaitsevahend|kaitse\s+meetm)/iu;
const PREVENTION_MEASURE = /(?:püünispuu|feromoon|ennetuslik|ennetada|ära\s+hoida|hoida\s+ära|kahjustus\w*\s+vähenda|vähenda\w*\s+kahjustu|tõrj\w*|eemalda\w*|raiu\w*|korista\w*|paigaldatakse|välja\s+vedada|langetatud\s+püünis)/iu;

const ASKS_RECOGNITION = /(?:ära\s+tunda|kuidas\s+teda\s+tunda|tunnus\w*|märk\w*|mismoodi\s+tunda)/iu;

function asksPrevention(query = "") {
  const text = String(query || "");
  if (ASKS_RECOGNITION.test(text)) return false;
  return PREVENTION_QUESTION.test(text) || PREVENTION_TOPIC.test(text);
}

function statesPrevention(text = "") {
  return PREVENTION_MEASURE.test(String(text || ""));
}

// A heading or a blog lead is written as a question. It names the topic
// without answering it, so it must never become the evidence the reader sees.
// The same goes for the blog's own lead-in sentence about an earlier post: it
// talks about the article, not about the forest.
const META_DISCOURSE_LEAD = /^(?:kui\s+)?(?:meie\s+)?(?:eelmine|varasem|eelmises|varasemas|viimane|viimases)\s+(?:blogi)?postitus/iu;
const ARTICLE_META_LEAD = /^(?:selles|käesolevas|tänases|selle|käesoleva)\s+(?:artiklis|postituses|sissekandes|blogipostituses|loos)\b|\bblogipostitus\b/iu;

function nonAnswerPassage(value = "") {
  const text = String(value || "").trim();
  if (!text) return true;
  if (/\?\s*[”"'’)\]]*$/u.test(text)) return true;
  return META_DISCOURSE_LEAD.test(text) || ARTICLE_META_LEAD.test(text);
}

export function directEvidenceExtract(query, document, plannedEvidence = null, { requireSubject = false } = {}) {
  const subjects = queryTerms(query).filter((root) => specialistSubjectVariants(root));
  // The generic extract must answer the same subject the broad evidence gate
  // accepted. Without this, an advice-heavy sentence about a different object
  // on the same page ("vana külmik") could become the answer to "biojäätmed".
  const terms = queryTerms(query);
  const genericContext = new Set(["andmed", "keskkond", "seire"]);
  const actionTerms = terms.filter((term) => term.length >= 5 && /(?:da|ma|mine|takse|tud|nud)$/u.test(term)
    && !term.endsWith("maa")
    && !genericContext.has(term));
  const stateTerms = terms.filter((term) => /^(?:haig|vigast|surnud|hukkunud)/u.test(term));
  const itemTerms = terms.filter((term) => ["arvuti", "kulmkapp", "kulmik", "telefon", "patarei", "moobel", "diivan", "ravim", "rehv"].includes(term));
  const organizationTerms = terms.filter((term) => ["keskkonnaamet", "keskkonnaagentuur", "kliimaministeerium", "rmk"].includes(term));
  const preventionQuestion = asksPrevention(query);
  const primarySubject = [...terms]
    .filter((term) => !genericContext.has(term))
    .sort((left, right) => (Number(rootIsDomain(right)) - Number(rootIsDomain(left))) || right.length - left.length)[0] || null;
  // A how-to page names its subject in the title and answers with measures
  // that do not repeat the name. Only the title may carry the subject then.
  const measureFromSubjectPage = (value) => Boolean(preventionQuestion && primarySubject
    && textHasQueryRoot(String(document?.title || ""), primarySubject) && statesPrevention(value));
  const passageAnswersSubject = (passage) => (!primarySubject || textHasQueryRoot(passage, primarySubject))
    && actionTerms.every((term) => textHasActionRoot(passage, term))
    && stateTerms.every((term) => textHasQueryRoot(passage, term))
    && itemTerms.every((term) => textHasQueryRoot(passage, term))
    && organizationTerms.every((term) => textHasQueryRoot(passage, term));
  const stablePublicationText = (value) => {
    const published = /^\d{2}\.\d{2}\.\d{4}$/u.test(String(document?.published || "").trim())
      ? String(document.published).trim()
      : "";
    return String(value || "")
      .replace(/\btäna\s+avaldatud\b/giu, published ? `${published} avaldatud` : "avaldatud")
      .replace(/\bm\s*3\b/giu, "m³");
  };
  const plannedPassages = plannedEvidence?.directDocumentId === document?.id
    ? plannedEvidence?.passages || []
    : [];
  const plannedExtract = plannedPassages
    .map(sanitizeLlmEvidenceText)
    .map(stablePublicationText)
    .map((value) => plannedEvidence?.kind === "forest-area"
      ? value.replace(/,\s*millel\s+kasv\w*[\s\S]*$/iu, ".")
      : value)
    .map((value) => value.replace(/\s+/gu, " ").trim())
    .map((value) => plannedEvidence?.kind === "forest-area" && !hasCompleteSentenceEnding(value)
      ? `${value}.` : value)
    .filter((value) => value.length >= 20 && hasCompleteSentenceEnding(value))
    .filter((value) => !nonAnswerPassage(value))
    .reduce((extract, passage) => {
      const joined = [extract, passage].filter(Boolean).join(" ");
      return joined.length <= 520 ? joined : extract;
    }, "");
  const condensedPlannedExtract = condenseRedundantSentences(plannedExtract);
  if (condensedPlannedExtract && hasCompleteSentenceEnding(condensedPlannedExtract)
    && subjects.every((root) => textHasQueryRoot(condensedPlannedExtract, root))) {
    if (unprovenGroupedPlannedExtract(query, document, plannedEvidence, condensedPlannedExtract)) return "";
    return alternatePlannedWindow(query, document, plannedEvidence, condensedPlannedExtract) || condensedPlannedExtract;
  }
  const preferred = new Set(plannedPassages.map((value) => normalize(value)));
  const passages = [document?.summary, document?.content]
    .filter(Boolean)
    .flatMap(splitTextPassages)
    .map(sanitizeLlmEvidenceText)
    .map(stablePublicationText)
    .map((value) => value.replace(/\s+/gu, " ").trim())
    // A how-to page names its subject in the title and answers with measures
    // that do not repeat the name. The title carries the subject there.
    .filter((value) => subjects.every((root) => textHasQueryRoot(value, root))
      || measureFromSubjectPage(value))
    .filter((value) => !requireSubject || passageAnswersSubject(value) || measureFromSubjectPage(value))
    // Semicolon windows can start mid-sentence. Do not attach a dependent
    // lowercase clause to a different lead sentence and change its subject.
    .filter((value) => !requireSubject || /^[„“"'([]*[\p{Lu}\d]/u.test(value))
    .filter((value) => value.length >= 35 && value.length <= 520 && hasCompleteSentenceEnding(value))
    // A question heading or a blog's own lead-in names the topic without
    // answering it. Never ship it as the excerpt, even when it is the only
    // passage that matches every word of the question.
    .filter((value) => !nonAnswerPassage(value));
  // The source's own data year is stated for every sentence on it, so a
  // sentence is not preferred just because it happens to repeat that year.
  const dataYear = /^(?:19|20)\d{2}$/u.test(String(document?.dataYear || "")) ? String(document.dataYear) : "";
  const scoringQuery = dataYear ? query.replace(new RegExp(`\\b${dataYear}\\b`, "gu"), " ").trim() || query : query;
  const rankedPassages = passages
    .map((passage, index) => ({
      passage: passage.replace(/^[„“”"']+|[„“”"']+$/gu, "").trim(),
      score: passageQueryCoverage(scoringQuery, passage) * 20
        + passageDirectness(scoringQuery, passage)
        + (preferred.has(normalize(passage)) ? 80 : 0)
        + (preventionQuestion && statesPrevention(passage) ? 120 : 0)
        - index * 0.001,
    }))
    .sort((left, right) => right.score - left.score);
  const lead = rankedPassages[0]?.passage || "";
  if (!requireSubject || !lead) return lead;
  // Each retained sentence already passed the same subject/action boundary.
  // Lead with the direct answer, then retain bounded factual context from
  // that source; navigation and page descriptions must not fill the space.
  const selected = distinctPassages(rankedPassages
    .map(({ passage }) => passage)
    // A sentence about what the page or map does not prove is navigation
    // meta, not the answer ("Piirkonna kaart ega üldjuhend ei tõenda …").
    .filter((passage) => !passageDisclaimsEvidence(passage))
    .filter((passage) => (passageQueryCoverage(scoringQuery, passage) > 0
      && passageDirectness(scoringQuery, passage) >= 0) || measureFromSubjectPage(passage)));
  let extract = "";
  let retained = 0;
  for (const passage of selected) {
    const candidate = [extract, passage].filter(Boolean).join(" ");
    if (candidate.length > 900) continue;
    extract = candidate;
    if (++retained === 3) break;
  }
  return condenseRedundantSentences(extract);
}


export function sourceCitation(source) {
  const citation = Number(source?.citation);
  return Number.isInteger(citation) && citation > 0 ? citation : 0;
}

function uniqueCitations(sources = []) {
  return [...new Set(sources.map(sourceCitation).filter(Boolean))];
}

function safeSourcePassages(source = {}) {
  return [source.evidenceExcerpt, source.summary, source.answer, source.content]
    .filter(Boolean)
    .flatMap((value) => splitTextPassages(sanitizeLlmEvidenceText(value)))
    .map((value) => value.replace(/\s+/gu, " ").trim())
    .filter((value) => value.length >= 20)
    .map((value) => hasCompleteSentenceEnding(value) ? value : `${value}.`);
}

function forestAreaMeasurementPassage(source) {
  return safeSourcePassages(source).find((passage) => {
    const text = normalize(passage);
    const measuredText = passage.normalize("NFKC").toLocaleLowerCase("et");
    const hasYear = /\b(?:19|20)\d{2}\b/u.test(text);
    const hasArea = /\bmetsamaa\w*[\s\S]{0,80}\bpindala\w*/u.test(text)
      || /\bmetsamaa\s+oli\b/u.test(text);
    const hasMeasuredArea = /\b\d+(?:[.,]\d+)?\s*(?:(?:miljon\w*|tuhat)\s+)?(?:ha\b|hektar\w*)/u.test(measuredText);
    return hasYear && hasArea && hasMeasuredArea;
  }) || "";
}

function stableForestStockPassage(source) {
  const passages = safeSourcePassages(source);
  const stable = passages.find((passage) => {
    const text = normalize(passage);
    return /\b(?:kasvava\s+metsa\s+tagavara|metsa\s+(?:kogu)?tagavara|metsatagavara|metsavaru)\w*/u.test(text)
      && /\b(?:stabiil\w*|pusi\w*|muutumat\w*)/u.test(text)
      && !/\bei\s+(?:ole|pusi)\s+stabiil\w*/u.test(text);
  });
  if (!stable) return "";
  const measured = passages.find((passage) => {
    const text = normalize(passage);
    const measuredText = passage.normalize("NFKC").toLocaleLowerCase("et");
    const hasYear = /\b(?:19|20)\d{2}\b/u.test(text);
    const hasStock = /\b(?:kasvava\s+metsa\s+tagavara|metsa\s+(?:kogu)?tagavara|metsatagavara|metsavaru)\w*/u.test(text)
      || (/\bmetsamaa\s+pindala\b/u.test(text) && /\bkasvas\b[\s\S]{0,80}\bpuitu\b/u.test(text));
    const hasMeasuredVolume = /\b\d+(?:[.,]\d+)?\s*(?:miljon\w*\s+)?(?:tm\b|tihumeet\w*|m[³3]\b|kuupmeet\w*)/u.test(measuredText);
    return hasYear && hasStock && hasMeasuredVolume;
  });
  return measured ? (measured === stable ? measured : `${measured} ${stable}`) : "";
}


// This is a constrained degraded-mode answer, not a hidden knowledge-base
// answer. It is composed only when the visible official result set contains a
// strong direct comparison plus independent SMI-method and registry-role
// evidence. Luna can still replace it after its normal grounding checks.
export function composeForestDataSourcesFallback(query, plannedEvidence, sources = [], previousAnswer = {}) {
  if (plannedEvidence?.kind !== "forest-data-sources" || !plannedEvidence?.strong) return null;
  const visibleOfficial = sources.filter((source) => source?.sourceTier === "official" && sourceCitation(source));
  const roles = plannedEvidence.evidenceRoles;
  const comparison = visibleOfficial.find((source) => source.id === roles?.comparison);
  const smiMethod = visibleOfficial.find((source) => source.id === roles?.method);
  const registry = visibleOfficial.find((source) => source.id === roles?.registry);
  if (!comparison || !smiMethod || !registry) return null;

  const comparisonCitations = uniqueCitations([comparison]);
  const smiCitations = uniqueCitations([smiMethod]);
  // The comparison source contains the intact subject/object sentence for the
  // summarized registry role; the registry catalogue independently identifies
  // the live datasets. Cite both instead of assembling the claim from separate
  // passages under a single catalogue citation.
  const registryCitations = uniqueCitations([comparison, registry]);
  const introCitations = uniqueCitations([comparison, smiMethod, registry]);
  return {
    eyebrow: "Allikapõhine kokkuvõte",
    title: String(previousAnswer.title || query).trim().slice(0, 180),
    intro: "Metsandusandmeid kogutakse mitmel viisil. Statistiline metsainventuur (SMI) on valikuuring, mille raames mõõdetakse üleriigiliselt proovitükke. Saadud andmete ja statistiliste meetodite alusel koostatakse metsaressursi üldistatud hinnangud kogu Eesti kohta. Riigi ja teiste metsomanike poolt tellitud kinnistute metsainventeerimiseandmed on registreeritud metsaressursi arvestuse riiklikus registris (Metsaregister). Metsaregistrisse koondatakse lisaks andmed metsateatiste, metsakaitseekspertiiside ja metsauuendusekspertiiside kohta.",
    introCitations,
    parts: [
      {
        title: "Metsaandmed",
        text: "Eestis kogutakse metsandusandmeid mitmel viisil, tagamaks andmete täpsus, ajas võrreldavus, kvaliteet ja usaldusväärsus.",
        citations: comparisonCitations,
      },
      {
        title: "SMI roll",
        text: "Statistiline metsainventuur (SMI) on valikuuring, mille raames mõõdetakse üleriigiliselt proovitükke. Saadud andmete ja statistiliste meetodite alusel koostatakse metsaressursi üldistatud hinnangud kogu Eesti kohta.",
        citations: smiCitations,
      },
      {
        title: "Metsaregistri roll",
        text: "Riigi ja teiste metsomanike poolt tellitud kinnistute metsainventeerimiseandmed on registreeritud metsaressursi arvestuse riiklikus registris (Metsaregister). Register sisaldab metsainventeerimise, metsateatiste, metsauuenduse, metsakaitseekspertiiside ja välitööde andmeid.",
        citations: registryCitations,
      },
    ],
    note: String(previousAnswer.note || "").trim().slice(0, 700),
  };
}

// A broad "will forest run out" question needs a short synthesis, not a
// literal hit for the word "otsa". This degraded answer is unlocked only by
// visible official evidence with three roles: present stock direction,
// current forest-area measurement and the multi-indicator condition context.
export function composeForestDepletionFallback(query, plannedEvidence, sources = [], previousAnswer = {}) {
  if (plannedEvidence?.kind !== "forest-depletion" || !plannedEvidence?.strong) return null;
  const visibleOfficial = sources.filter((source) => source?.sourceTier === "official" && sourceCitation(source));
  const byId = new Map(visibleOfficial.map((source) => [source.id, source]));
  const status = byId.get(plannedEvidence.evidenceRoles?.status);
  const area = byId.get(plannedEvidence.evidenceRoles?.area);
  const context = byId.get(plannedEvidence.evidenceRoles?.context);
  if (!status || !area || !context || new Set([status.id, area.id, context.id]).size < 2) return null;

  const areaPassage = forestAreaMeasurementPassage(area);
  const stockPassage = stableForestStockPassage(status);
  const contextPassage = (plannedEvidence.passagesByDocument?.[context.id] || []).join(" ");
  if (!areaPassage || !stockPassage || !contextPassage) return null;
  const measurementPassages = distinctPassages([areaPassage, stockPassage].flatMap(splitTextPassages));
  const measurementText = measurementPassages.join(" ");
  const contextCitations = uniqueCitations([context]);
  return {
    eyebrow: "Allikapõhine kokkuvõte",
    title: String(previousAnswer.title || query).trim().slice(0, 180),
    intro: `Praegused ametlikud näitajad ei viita sellele, et Eesti mets oleks otsa saamas. ${measurementText} Need mõõtmised kirjeldavad konkreetset andmeaastat, mitte kindlat tulevikuprognoosi. Ökoloogiline seisund näitab looduslikkust, mis ei pruugi tähendada puistu kõrget majanduslikku väärtust.`,
    introCitations: uniqueCitations([status, area, context]),
    parts: [
      {
        title: "Praegune seis",
        text: "Metsamaa pindala ja puidu tagavara on eri mõõdikud. Need kirjeldavad mõõdetud hetkeseisu ega anna üksinda kindlat prognoosi metsa tuleviku või ökoloogilise seisundi kohta.",
        citations: uniqueCitations([area, status, context]),
      },
      {
        title: "Seisundi tervikpilt",
        text: contextPassage,
        citations: contextCitations,
      },
    ],
    note: String(previousAnswer.note || "").trim().slice(0, 700),
  };
}

function distinctPassages(passages = []) {
  const distinct = [];
  const seen = new Set();
  for (const passage of passages) {
    const key = normalize(passage);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    distinct.push(passage);
  }
  return distinct;
}

export function composeSourceClaimPairs(query, plannedEvidence, sources = []) {
  if (plannedEvidence?.kind !== "forest-fact-check" || !plannedEvidence.strong) return null;
  const source = sources.find((candidate) => candidate.id === plannedEvidence.directDocumentId);
  const citation = sourceCitation(source);
  const witness = plannedEvidence.roleWitnesses?.claims;
  if (!source || source.sourceTier !== "official" || !citation || witness?.documentId !== source.id) return null;
  const admitted = new Set(witness.passages || []);
  const pairs = (plannedEvidence.claimPairs || []).flatMap((pair) => {
    if (!admitted.has(pair.claim) || !pair.corrections?.length
      || pair.corrections.some((passage) => !admitted.has(passage))) return [];
    const claim = sanitizeLlmEvidenceText(pair.claim).replace(/^\d+\.\s*/u, "").trim();
    const corrections = pair.corrections.map((passage) => sanitizeLlmEvidenceText(passage).trim());
    if (corrections.some((passage) => !passage || !hasCompleteSentenceEnding(passage))) return [];
    const text = corrections.join(" ");
    // Dropping a trailing correction can turn its preceding context into an
    // uncorrected allegation. Admit the complete bounded pair or omit it.
    if (`„${claim}” ${text}`.length > 900) return [];
    return [{ title: `Väide: „${claim}”`, claim, text, citations: [citation] }];
  }).slice(0, 4);
  if (!pairs.length) return null;
  const published = String(source.published || "").trim();
  return {
    eyebrow: "Allika väited ja selgitused",
    title: query,
    // Keep the first allegation visibly labeled and separate from its response:
    // merging opposed propositions into one paragraph loses their attribution.
    intro: pairs[0].title,
    introCitations: pairs[0].citations,
    parts: pairs.map(({ title, text, citations }, index) => ({
      title: index === 0 ? "Allika selgitus" : title,
      text,
      citations,
    })),
    note: [
      published ? `Allikas avaldati ${published}.` : "",
      "Need on allika avaldamisaegsed selgitused, mitte väidete praeguse levimuse või tänase metsaseisu hinnang.",
    ].filter(Boolean).join(" "),
  };
}

// Generic forestry intents use only passages that were selected from the
// same visible official result set. This keeps a useful deterministic answer
// when Luna is unavailable without importing the legacy prewritten forestry
// corpus or turning manually assigned tags into factual evidence.


// Keep the query matcher and answer matcher on the same comparator vocabulary.
// "Levinu" alone also matches "levinud", which is not comparative.
const COMPARISON_WORD_PATTERN = String.raw`(?:(?:koige|enim|vahim|suurim|vaikseim|parim|halvim|rohkem|vahem|suurem|vaiksem|korgem|madalam|parem|halvem|levinu(?:im|m))\w*|enam(?:gi)?)`;
const COMPARISON_ROOT_PATTERN = new RegExp(`^(?:${COMPARISON_WORD_PATTERN})$`, "u");
const STATED_COMPARISON_PATTERN = new RegExp(
  `\\b${COMPARISON_WORD_PATTERN}\\b|\\p{L}{3,}(?:mad|maid|imad|eimad)\\b`,
  "u",
);

// In a negated clause "enam" can mean "no longer", rather than "more".
// Keep it comparative when the same clause explicitly says "kui" or
// "võrreldes", as in "ei ole enam kui 20 puud".
function statesComparison(value) {
  const text = String(value || "");
  if (!/\benam(?:gi)?\b/iu.test(text)) return STATED_COMPARISON_PATTERN.test(normalize(text));
  return text.split(/[,;:.!?]/u).some((part) => {
    const clause = normalize(part);
    const comparisonText = clause.replace(/\benam(?:gi)?\b/gu, (word, offset) => {
      const before = clause.slice(0, offset);
      const after = clause.slice(offset + word.length);
      const negated = /\b(?:ei(?:\s+[a-z0-9]+){0,3}|pole(?:gi)?|polnud|mitte)\s*$/u.test(before)
        || /^\s*(?:ei|pole(?:gi)?|polnud|mitte)\b/u.test(after);
      const explicitComparison = /\bkui\b/u.test(after) || /\b(?:vorreldes|vordlus|suhtes|versus|vs)\b/u.test(clause);
      return negated && !explicitComparison ? "" : word;
    });
    return STATED_COMPARISON_PATTERN.test(comparisonText);
  });
}

function comparisonCoverage(query, text, evidenceKind = "") {
  const normalizedText = normalize(text);
  if (evidenceKind === "structured-source-fact-check") {
    return { comparisonPresent: false, valid: true };
  }
  const normalizedQuery = normalize(query);
  // A conceptual claim about one growth figure is not a request to compare
  // observations. Require the actual limitation, and never apply this contract
  // to a dated or explicitly comparative harvest question.
  if (evidenceKind === "forest-harvest-balance"
    && !/\b(?:19|20)\d{2}\b|\brai\w*\b|\bkui\b/u.test(normalizedQuery)
    && /\bjuurdekasv\w*\b/u.test(normalizedQuery)
    && /\b(?:toesta\w*|automaats\w*)\b/u.test(normalizedQuery)
    && /\b(?:kestlik\w*|jatkusuutlik\w*)\b/u.test(normalizedQuery)
    && /\b(?:ei saa|ei ole voimalik)\b[^.]{0,120}\bjareld\w*\b[^.]{0,100}\b(?:kestlik\w*|jatkusuutlik\w*)\b/u.test(normalizedText)) {
    return { comparisonPresent: false, valid: true };
  }
  if (evidenceKind === "structured-forest-balance" || evidenceKind === "structured-forest-balance-net") {
    const askedYears = normalizedQuery.match(/\b(?:19|20)\d{2}\b/gu) || [];
    const hasHarvest = /\brai\w*\b/u.test(normalizedText);
    const statesNet = /\bnetojuurdekasv\w*\b/u.test(normalizedText);
    const statesGross = /\bkogu\s*juurdekasv\w*\b/u.test(normalizedText);
    const explainsComparisonScope = /\b(?:suhe|vordl\w*|vorrel\w*|korvut\w*|ei ole uks uhele sama)\b/u.test(normalizedText)
      || /\bei ole\b[^.]{0,160}\bkorraga avaldatud\b/u.test(normalizedText);
    const yearsCovered = askedYears.every((year) => normalizedText.includes(year));
    return {
      comparisonPresent: true,
      valid: hasHarvest && statesNet && (evidenceKind === "structured-forest-balance-net" || statesGross)
        && explainsComparisonScope && yearsCovered,
    };
  }
  if (evidenceKind === "harvest-over-time") {
    const askedYears = normalize(query).match(/\b(?:19|20)\d{2}\b/gu) || [];
    const answerYears = [...new Set(normalizedText.match(/\b(?:19|20)\d{2}\b/gu) || [])];
    const yearsCovered = askedYears.length
      ? askedYears.every((year) => answerYears.includes(year))
      : answerYears.length >= 2;
    const statesHarvestComparison = /\brai\w*\b/u.test(normalizedText)
      && statesComparison(text);
    return { comparisonPresent: true, valid: yearsCovered && statesHarvestComparison };
  }
  if (evidenceKind === "sample-size-and-precision") {
    const namesSample = /\b(?:valim\w*|proovitukk\w*|vaatlus\w*)\b/u.test(normalizedText);
    const statesUncertainty = /\b(?:statistil\w*\s+vig\w*|veahinnang\w*|usaldus(?:piir|vahemik)\w*|maaramat\w*)\b/u.test(normalizedText);
    return { comparisonPresent: true, valid: namesSample && statesUncertainty };
  }

  const sentences = splitTextPassages(text);
  const comparisons = sentences.filter((sentence) => statesComparison(sentence));
  const terms = [...new Set([
    ...analyzeQueryIntent(query).terms,
    ...queryTerms(query).filter((term) => textHasQueryRoot(query, term)),
  ])];
  const asksComparison = statesComparison(query)
    || terms.some((term) => !/^enam(?:gi)?$/u.test(normalize(term)) && COMPARISON_ROOT_PATTERN.test(normalize(term)));
  // A comparison word in the text ("Seetõttu võib … kõige ülevaatlikumaks")
  // answers only a question that asks to compare; otherwise the card must
  // still carry the question's own words.
  if (!asksComparison) return { comparisonPresent: false, valid: true };
  if (!comparisons.length) return { comparisonPresent: false, valid: false };
  const valid = comparisons.some((sentence) => terms.every((term) => (
    textHasQueryRoot(sentence, term)
    || COMPARISON_ROOT_PATTERN.test(normalize(term))
    || extractAnswersQuery(term, sentence)
    || (/\bhektar/u.test(normalize(term)) && answersAskedHectares(query, sentence))
  )));
  return { comparisonPresent: true, valid };
}

export function comparisonAnswersQuery(query, text, evidenceKind = "") {
  return comparisonCoverage(query, text, evidenceKind).valid;
}

export function cardAnswersQueryWords(query, text, evidenceKind = "") {
  const comparison = comparisonCoverage(query, text, evidenceKind);
  if (!comparison.valid) return false;
  if (comparison.comparisonPresent) return true;
  return extractAnswersQuery(query, text);
}



// The first sentence of a fallback card that does not answer the question.
// Kept as text, not a flag: a later step may replace the card with a good one,
// and only the off-target text itself is withheld.
function offTargetLead(draft) {
  const lead = normalize(splitTextPassages(draft?.evidence?.offTargetIntro || "")[0] || "");
  return lead.length >= 40 ? lead : "";
}

export function repeatsOffTargetLead(draft, text) {
  const lead = offTargetLead(draft);
  return Boolean(lead) && normalize(text || "").includes(lead);
}

// The model is told to keep the card's lead. A lead already known not to answer
// would only be repeated and then withdrawn, so the model starts without it and
// must write its own cited lead, which is reviewed like any other.
export function modelStartingDraft(draft) {
  const copy = structuredClone(draft);
  if (copy.answer?.eyebrow !== NO_ANSWER_EYEBROW && !repeatsOffTargetLead(draft, draft?.answer?.intro)) return copy;
  copy.answer = { ...copy.answer, intro: "", introCitations: [] };
  return copy;
}

export function withoutOffTargetFallback(draft) {
  if (!repeatsOffTargetLead(draft, draft?.answer?.intro)) return draft;
  // The blanked card shows no excerpt and no parts, so a note that scoped or
  // qualified the withdrawn excerpt would describe text the reader cannot see.
  return {
    ...draft,
    answer: {
      ...draft.answer,
      eyebrow: NO_ANSWER_EYEBROW,
      intro: NO_ANSWER_INTRO,
      introCitations: [],
      parts: [],
      note: "",
    },
  };
}

export function composeOfficialForestryEvidenceFallback(query, plannedEvidence, sources = [], previousAnswer = {}) {
  if (!plannedEvidence?.strong
    || !plannedEvidence?.passagesByDocument
    || ["forest-area", "forest-depletion", "forest-data-sources", "forest-fact-check"].includes(plannedEvidence.kind)) return null;
  const byId = new Map((sources || []).map((source) => [source.id, source]));
  let unprovenGroupedAnswer = false;
  const bundles = (plannedEvidence.supportingDocumentIds || []).flatMap((documentId) => {
    const source = byId.get(documentId);
    const citation = sourceCitation(source);
    if (!source || source.sourceTier !== "official" || !citation) return [];
    const selectedPassages = (plannedEvidence.passagesByDocument[documentId] || [])
      .map(sanitizeLlmEvidenceText)
      .map((value) => value.replace(/\s+/gu, " ").trim())
      .filter((value) => value.length >= 25)
      .map((value) => {
        const complete = hasCompleteSentenceEnding(value) ? value : `${value}.`;
        return `${complete.charAt(0).toLocaleUpperCase("et")}${complete.slice(1)}`;
      });
    // Keep the planned passages unless one intact, permitted source window
    // independently answers the ordinary question and preserves its context.
    const unique = distinctPassages(selectedPassages);
    const directAnswerIntents = new Set([
      "forest-stock-overview",
      "forest-increment-overview",
      "protected-forest-overview",
    ]);
    const ordered = directAnswerIntents.has(plannedEvidence.kind)
      ? [...unique].sort((left, right) => passageQueryCoverage(query, right) - passageQueryCoverage(query, left))
      : asksPrevention(query)
        ? [...unique].sort((left, right) => Number(statesPrevention(right)) - Number(statesPrevention(left)))
        : unique;
    const text = condenseRedundantSentences(ordered.reduce((result, passage) => {
      const joined = [result, passage].filter(Boolean).join(" ");
      return joined.length <= 680 ? joined : result;
    }, ""));
    if (unprovenGroupedPlannedExtract(query, source, plannedEvidence, text)) {
      unprovenGroupedAnswer = true;
      return [];
    }
    const alternate = alternatePlannedWindow(query, source, plannedEvidence, text);
    return text ? [{ source, citation, text: alternate || text }] : [];
  });
  if (unprovenGroupedAnswer || !bundles.length) return null;
  const [lead, ...supporting] = bundles;
  if (plannedEvidence.kind === "why-forest-numbers-differ") {
    const sentences = splitTextPassages(lead.text).filter((sentence) => sentence.length >= 25);
    if (sentences.length >= 3) {
      const parts = [];
      if (supporting[0]) {
        parts.push({
          title: "Mõõtmismeetod ja katvus",
          text: supporting[0].text,
          citations: [supporting[0].citation],
        });
      }
      parts.push({
        title: "Aeg, definitsioon ja arvutusviis",
        text: sentences.slice(2).join(" "),
        citations: [lead.citation],
      });
      return {
        eyebrow: "Allikapõhine kokkuvõte",
        title: String(previousAnswer.title || query).trim().slice(0, 180),
        intro: sentences.slice(0, 2).join(" "),
        introCitations: [lead.citation],
        parts: parts.slice(0, 3),
        note: String(previousAnswer.note || "").trim().slice(0, 700),
      };
    }
  }
  return {
    eyebrow: "Allikapõhine kokkuvõte",
    title: String(previousAnswer.title || query).trim().slice(0, 180),
    intro: lead.text,
    introCitations: [lead.citation],
    parts: supporting.slice(0, 3).map((bundle) => ({
      title: String(bundle.source.title || "Täiendav ametlik selgitus").trim().slice(0, 140),
      text: bundle.text,
      citations: [bundle.citation],
    })),
    note: noticeAnswerNote(plannedEvidence.kind)
      || (plannedEvidence.kind === "clearcut-value-judgement"
        ? "Need väljavõtted kirjeldavad metsamajandamise mõju ja selle tingimusi; need ei tõenda üldist väärtushinnangut iga lageraie kohta."
        : String(previousAnswer.note || "").trim().slice(0, 700)),
  };
}

// The notice guidance lists the two ordinary cases in everyday practice. It
// is not the whole of the law, and this excerpt is not freshly verified law
// text, so the card must not imply that its list is exhaustive or that it
// states extra statutory exceptions such as the national defence case.
const NOTICE_ANSWER_KINDS = new Set(["forest-notice", "forest-notice-exception", "forest-notice-exception-fee"]);

function noticeAnswerNote(kind) {
  if (!NOTICE_ANSWER_KINDS.has(kind)) return "";
  return "See on Keskkonnaameti üldjuhise väljavõte, mitte seaduse terviktekst: seadusest võivad tuleneda ka muud erandid ja lisanõuded, mida see väljavõte ei loetle.";
}

// A model answer replaces the deterministic answer object, so the same scope
// caveat has to be re-applied on the accepted card. The answer's own plan kind
// is not carried on every composer, so the query's notice intent decides when
// it is missing. It is a statement about the extract's coverage, not a claim
// about the law, and it never replaces a note the answer already carries.
export function withNoticeScopeCaveat(note, query, kind) {
  const effectiveKind = NOTICE_ANSWER_KINDS.has(kind)
    ? kind
    : /metsateat|raieteat/iu.test(String(query || "")) ? forestEvidenceIntent(query)?.kind : "";
  const caveat = noticeAnswerNote(effectiveKind);
  if (!caveat) return note;
  const current = String(note || "").trim();
  if (current.includes("üldjuhise väljavõte")) return current;
  return [current, caveat].filter(Boolean).join(" ").slice(0, 700);
}

// Bare generic forest overview (nt "mets"): mitme ametliku allika süntees
// loobumise asemel. Koostatud ainult nähtavast ametlikust tulemusehulgast
// täpsete väljavõtetega, et väited säilitaksid nähtava tunnistaja.
export function composeGenericForestOverviewFallback(query, plannedEvidence, sources = [], previousAnswer = {}) {
  if (plannedEvidence?.kind !== "forest-overview" || !plannedEvidence.strong) return null;
  const roles = plannedEvidence.roleWitnesses;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const roleClaim = (role) => {
    const witness = roles?.[role];
    const source = byId.get(witness?.documentId);
    if (!source || !sourceCitation(source)) return null;
    const text = witness.passages.map(sanitizeLlmEvidenceText)
      .map((passage) => passage.replace(/\s+/gu, " ").trim())
      .filter(Boolean)
      .map((passage) => hasCompleteSentenceEnding(passage) ? passage : `${passage}.`)
      .join(" ");
    return text ? { text, citations: [sourceCitation(source)] } : null;
  };
  const measurement = roleClaim(plannedEvidence.numericSourceRole);
  const method = roleClaim("method");
  const condition = roleClaim("condition");
  const registry = roleClaim("registry");
  if (!measurement || !method || !condition || !registry) return null;
  return {
    eyebrow: "Allikapõhine kokkuvõte",
    title: "Eesti metsa ei kirjelda üksainus number",
    intro: measurement.text,
    introCitations: measurement.citations,
    parts: [
      { title: "Kuidas mõõdetakse", ...method },
      { title: "Seisundi tervikpilt", ...condition },
      { title: "Andmete erinevus", ...registry },
    ],
    note: String(previousAnswer.note || "").trim().slice(0, 700),
  };
}

export function answerEvidenceDocuments(documents = [], plannedEvidence, forestBalance) {
  if (forestBalance || !plannedEvidence?.strong) return documents;
  const ids = [...new Set([
    plannedEvidence.directDocumentId,
    ...(plannedEvidence.supportingDocumentIds || []),
  ].filter(Boolean))];
  const byId = new Map((documents || []).map((document) => [document.id, document]));
  const selected = ids.map((id) => byId.get(id)).filter(Boolean);
  const chosen = selected.length ? selected : documents;
  return chosen;
}


function answerCitationNumbers(answer = {}) {
  return new Set([
    ...(answer.introCitations || []),
    ...(answer.parts || []).flatMap((part) => part.citations || []),
  ].map(Number).filter(Number.isFinite));
}

function visiblePartClaim(part = {}) {
  const partText = String(part.text || "").trim();
  return {
    text: [part._presentationHeading === true ? "" : part.title, partText].filter(Boolean).join(" ").trim(),
    relationshipText: partText,
    citations: (part.citations || []).map(Number).filter(Number.isFinite),
  };
}


function answerClaims(answer = {}) {
  return [
    {
      text: String(answer.intro || "").trim(),
      relationshipText: String(answer.intro || "").trim(),
      citations: (answer.introCitations || []).map(Number).filter(Number.isFinite),
    },
    ...(answer.parts || []).map(visiblePartClaim),
  ].filter((claim) => claim.text);
}

function canonicalClaimNumbers(value) {
  return [...String(value || "").normalize("NFKC").matchAll(/(?<![\p{L}\p{N}])(\d+(?:[.,]\d+)?)(?:\s*%)?(?![\p{L}\p{N}])/gu)]
    .map((match) => match[1].replace(",", ".").replace(/^0+(?=\d)/u, ""));
}

function claimWitnessCoverage(claim, witness) {
  const roots = [...new Set(claimTokens(claim))];
  const witnessTokens = claimTokens(witness);
  const matchedRoots = roots.filter((root) => witnessTokens.some((token) => tokensShareStem(root, token)));
  const expectedNumbers = canonicalClaimNumbers(claim);
  const witnessedNumbers = new Set(canonicalClaimNumbers(witness));
  const matchedNumbers = expectedNumbers.filter((number) => witnessedNumbers.has(number));
  return {
    roots,
    matchedRoots,
    expectedNumbers,
    matchedNumbers,
  };
}

export function claimHasVisibleWitness(claim, witness, relationshipClaim = claim, query = "", minimumRootCoverage = 0.4) {

  const passages = (Array.isArray(witness) ? witness : [witness])
    .flatMap(splitTextPassages)
    .filter(Boolean);
  const joinedWitness = passages.join(" ");
  const coverage = claimWitnessCoverage(claim, joinedWitness);
  if (coverage.matchedNumbers.length !== coverage.expectedNumbers.length) return false;
  if (safeSemanticInference(relationshipClaim, joinedWitness, query)) return true;
  const relationshipWitness = relationshipClaimHasPassageWitness(relationshipClaim, passages, sameAuthorizationScope);
  if (relationshipWitness === false) return false;
  if (!coverage.roots.length) return true;
  const requiredRoots = coverage.roots.length <= 2
    ? coverage.roots.length
    : Math.max(2, Math.ceil(coverage.roots.length * minimumRootCoverage));
  return coverage.matchedRoots.length >= requiredRoots;
}

function rebindSupportedCitations(citations, supports, propositionUnits = []) {
  let retained = [...new Set((citations || []).map(Number).filter((citation) => (
    Number.isInteger(citation) && citation > 0
  )))].slice(0, 10);
  if (!retained.length || !supports(retained)) return [];
  for (const citation of [...retained]) {
    if (supports([citation])) continue;
    const without = retained.filter((candidate) => candidate !== citation);
    // Dropping a citation is optional. Require near-complete factual concept
    // coverage without it; generic shared topic words cannot replace its
    // definition (for example subtraction of natural mortality).
    if (!without.length || !supports(without, undefined, 0.8)) continue;
    const uniquelySupportsProposition = propositionUnits.some((unit) => (
      supports([citation], unit) && !supports(without, unit)
    ));
    if (!uniquelySupportsProposition) retained = without;
  }
  return retained.length && supports(retained) ? retained : [];
}

function applicableWitnesses(citations, sourcesByCitation, claim) {
  return citations
    .map((citation) => sourcesByCitation.get(citation))
    .filter((source) => source?.evidenceExcerpt && visibleSourceAppliesToClaim(source, claim))
    .map((source) => source.evidenceExcerpt);
}

function visibleClaimCitations(claim, sourcesByCitation, query) {
  const supportCache = new Map();
  const supports = (citations, proposition = claim, minimumRootCoverage = 0.4) => {
    const cacheKey = `${citations.join(",")}:${proposition.text}:${proposition.relationshipText}:${minimumRootCoverage}`;
    if (supportCache.has(cacheKey)) return supportCache.get(cacheKey);
    const witnesses = citations.map((citation) => sourcesByCitation.get(citation)?.evidenceExcerpt).filter(Boolean);
    const supported = witnesses.length > 0
      && claimHasVisibleWitness(proposition.text, witnesses, proposition.relationshipText, query, minimumRootCoverage)
      && (proposition !== claim || propositionUnits.every((unit) => (
        claimHasVisibleWitness(unit.text, witnesses, unit.relationshipText, query, minimumRootCoverage)
      )));
    supportCache.set(cacheKey, supported);
    return supported;
  };
  const propositionUnits = splitTextPassages(claim.propositionText || claim.relationshipText || claim.text)
    .filter((text) => text.trim() && !/^(?:jah|ei|yes|no)[.!?]$/iu.test(text.trim()))
    .map((text) => ({ text, relationshipText: text }));
  const applicable = claim.citations.filter((citation) => (
    visibleSourceAppliesToClaim(sourcesByCitation.get(citation), claim.text)
  ));
  return rebindSupportedCitations(applicable, supports, propositionUnits);
}

export function rebindAnswerCitationsToVisibleWitnesses(draft = {}) {
  const sourcesByCitation = new Map((draft.sources || []).map((source) => [Number(source.citation), source]));
  const introText = String(draft.answer?.intro || "").trim();
  const introCitations = visibleClaimCitations({
    text: introText,
    relationshipText: introText,
    propositionText: introText,
    citations: (draft.answer?.introCitations || []).map(Number).filter(Number.isFinite),
  }, sourcesByCitation, draft.query);
  const parts = (draft.answer?.parts || []).map((part) => {
    const claim = visiblePartClaim(part);
    const citations = visibleClaimCitations({
      ...claim,
      propositionText: claim.relationshipText,
    }, sourcesByCitation, draft.query);
    return { ...part, citations };
  });
  return {
    ...draft,
    answer: {
      ...draft.answer,
      introCitations,
      parts,
    },
  };
}


export function answerClaimsHaveVisibleWitnesses(draft = {}) {
  const sourcesByCitation = new Map((draft.sources || []).map((source) => [Number(source.citation), source]));
  return answerClaims(draft.answer).every((claim) => {
    const witnesses = applicableWitnesses(claim.citations, sourcesByCitation, claim.text);
    return witnesses.length > 0
      && claimHasVisibleWitness(claim.text, witnesses, claim.relationshipText, draft.query);
  });
}

function claimHasVisibleWitnessInDraft(draft, claim) {
  if (!claim?.text || !claim.citations?.length) return false;
  const wanted = new Set(claim.citations.map(Number));
  const witnesses = (draft.sources || [])
    .filter((source) => wanted.has(Number(source.citation))
      && visibleSourceAppliesToClaim(source, claim.text))
    .map((source) => source.evidenceExcerpt || "")
    .filter(Boolean);
  return witnesses.length > 0
    && claimHasVisibleWitness(claim.text, witnesses, claim.relationshipText || claim.text, draft.query);
}

export function currentLawComparisonEvidencePlan(draft) {
  const now = Date.now();
  const sources = draft?.sources || [];
  const descriptions = currentLawComparisonDescriptions(draft?.query, sources, { now });
  if (!descriptions) return null;
  const compact = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const roleWitnesses = {};
  for (const [index, description] of descriptions.entries()) {
    const source = sources.find((item) => item.id === description.sourceId && item.url === description.sourceUrl);
    if (!source) return null;
    const copy = projectSourceCopy(source, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS });
    if (!copy.permitted || !copy.fields.content) return null;
    const windows = splitTextPassages(sanitizeLlmEvidenceText(copy.fields.content)).map(compact);
    const needed = splitTextPassages(sanitizeLlmEvidenceText(description.minimumText)).map(compact);
    const passages = needed.map((span) => windows.find((window) => window.includes(span)));
    if (!needed.length || passages.some((passage) => !passage)) return null;
    const role = `comparison-activity-${index + 1}`;
    roleWitnesses[role] = {
      documentId: source.id,
      ...sourceEvidenceBinding(source),
      passages: [...new Set(passages)],
    };
  }
  return { requiredRoles: Object.keys(roleWitnesses), roleWitnesses, requiredOnly: true };
}

function plainFellingContrast(entries, query) {
  if (entries.length !== 2) return null;
  const clearcut = entries.find((entry) => entry.sourceId === "law-metsaseadus-para29");
  const shelterwood = entries.find((entry) => entry.sourceId === "law-metsaseadus-para30");
  if (!clearcut || !shelterwood) return null;
  // Shorten the admitted activity and exceptions, not the law's permission
  // rules. Do not speak for other turberaie variants using one example.
  const clearcutLead = /^Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest arvates kõik puud, välja arvatud:/iu;
  const shelterwoodKinds = /^Turberaie jaguneb aegjärkseks, häil- ja veerraieks\./iu.exec(shelterwood.text)?.[0];
  if (!clearcutLead.test(clearcut.text) || !shelterwoodKinds
    || !/Aegjärkse raie korral raiutakse [^.]+ kahe või enama raiejärguna\./iu.test(shelterwood.text)
    || !/\bseemnepuud\p{L}*/iu.test(clearcut.text)
    || !/\belujõuline järelkasv\b/iu.test(clearcut.text)
    || !/\bsäilikpuud\b/iu.test(clearcut.text)) return null;

  const cut = "Lageraie korral raiutakse raielangilt ühe aasta jooksul raie algusest kõik puud, välja arvatud seaduses nimetatud erandid.";
  const stages = "Turberaie üks liik on aegjärkne raie, mille puhul raiutakse puid kahe või enama raiejärguna.";
  const exceptions = "Muu hulgas jäävad alles seaduses nimetatud seemnepuud, elujõuline järelkasv ja säilikpuud.";
  if (!claimHasVisibleWitness(cut, clearcut.text, cut, query)
    || !claimHasVisibleWitness(stages, shelterwood.text, stages, query)
    || !claimHasVisibleWitness(exceptions, clearcut.text, exceptions, query)) return null;
  return {
    intro: `${cut} ${stages}`,
    introCitations: [clearcut.citation, shelterwood.citation],
    parts: [
      { title: "", text: exceptions, citations: [clearcut.citation] },
      { title: "", text: shelterwoodKinds, citations: [shelterwood.citation] },
    ],
  };
}

function currentLawComparisonAnswer(draft, evidencePack) {
  const descriptions = currentLawComparisonDescriptions(draft.query, draft.sources);
  if (!descriptions || !evidencePackMatchesSources(evidencePack, draft.sources)) return null;
  const compact = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const entries = descriptions.map((description) => {
    const source = draft.sources.find((item) => item.id === description.sourceId && item.url === description.sourceUrl);
    const citation = sourceCitation(source);
    const packed = evidencePack.entries.find((entry) => entry.citation === citation);
    const content = compact(packed?.content);
    if (!citation || !content) return null;
    const text = [description.text, description.minimumText].filter(Boolean).find((candidate) =>
      splitTextPassages(candidate).every((passage) => content.includes(compact(passage))));
    if (!text) return null;
    return { citation, text, sourceId: source.id };
  });
  if (entries.some((entry) => !entry)) return null;
  const contrast = plainFellingContrast(entries, draft.query);
  return {
    eyebrow: "Allikapõhine vastus",
    title: draft.answer?.title || draft.query,
    ...(contrast || {
      intro: entries[0].text,
      introCitations: [entries[0].citation],
      parts: entries.slice(1).map((entry) => ({
        title: "",
        text: entry.text,
        citations: [entry.citation],
      })),
    }),
    note: "",
  };
}

export function finalizeVisibleAnswerWitnesses(draft, query, evidencePack) {
  const legalAnswer = currentLawComparisonAnswer(draft, evidencePack);
  const proposed = legalAnswer ? {
    ...draft,
    answer: legalAnswer,
    clarification: null,
    evidence: { ...draft.evidence, answerable: true, intentTemplate: true },
  } : draft;
  if (legalAnswer) delete proposed.evidence.offTargetIntro;
  const attached = rebindAnswerCitationsToVisibleWitnesses(
    attachEvidenceExcerpts(proposed, query, evidencePack),
  );
  const passages = [attached.answer?.intro, ...(attached.answer?.parts || []).map((part) => part.text)]
    .filter(Boolean).flatMap(splitTextPassages);
  const compared = comparisonSubjectCoverage(attached.query, passages);
  if (compared.subjects.length && compared.missing.length && attached.answer?.eyebrow !== NO_ANSWER_EYEBROW) {
    // The model may still use the complete evidence pack, but a copied lead
    // about only one practice is not a full comparison.
    return {
      ...attached,
      clarification: null,
      answer: { ...attached.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
    };
  }
  if (answerClaimsHaveVisibleWitnesses(attached)) return attached;

  const introClaim = {
    text: String(attached.answer?.intro || "").trim(),
    relationshipText: String(attached.answer?.intro || "").trim(),
    citations: (attached.answer?.introCitations || []).map(Number).filter(Number.isFinite),
  };
  if (!claimHasVisibleWitnessInDraft(attached, introClaim)) {
    return {
      ...attached,
      clarification: null,
      answer: {
        ...attached.answer,
        eyebrow: NO_ANSWER_EYEBROW,
        intro: NO_ANSWER_INTRO,
        introCitations: [],
        parts: [],
        note: "",
      },
      evidence: {
        ...attached.evidence,
        // A missing lead cannot stand in for a planned measurement or its
        // method. A complete synthesis pack is different: no one extract
        // needs to answer the whole question before the model can use it.
        answerable: introClaim.citations.length === 0 && (
          !attached.evidence?.quality?.answerIntent
          || (attached.evidence.answerIntent === "multi-source-synthesis" && evidencePack?.complete === true)
        ),
      },
    };
  }

  const parts = (attached.answer?.parts || []).filter((part) => (
    claimHasVisibleWitnessInDraft(attached, visiblePartClaim(part))
  ));
  const reduced = {
    ...attached,
    answer: {
      ...attached.answer,
      parts,
    },
  };
  const retained = [reduced.answer?.intro, ...(reduced.answer?.parts || []).map((part) => part.text)]
    .filter(Boolean).flatMap(splitTextPassages);
  const coverage = comparisonSubjectCoverage(reduced.query, retained);
  if (coverage.subjects.length && coverage.missing.length) {
    return {
      ...reduced,
      clarification: null,
      answer: { ...reduced.answer, eyebrow: NO_ANSWER_EYEBROW, intro: NO_ANSWER_INTRO, introCitations: [], parts: [], note: "" },
    };
  }
  return attachEvidenceExcerpts(reduced, query, evidencePack);
}

export function attachEvidenceExcerpts(draft, _query, evidencePack) {
  const usedCitations = answerCitationNumbers(draft?.answer);
  return {
    ...draft,
    sources: (draft.sources || []).map((source) => {
      if (!usedCitations.has(Number(source.citation))) return source;
      const packed = evidencePack?.entries.find((entry) => entry.citation === Number(source.citation));
      const { evidenceExcerpt: _previousExcerpt, ...snapshot } = source;
      // The immutable pack has already reserved complete required witnesses
      // within its per-source and whole-pack bounds. Public proof must expose
      // those same bytes, not select or clip a second evidence window.
      return packed?.content ? { ...snapshot, evidenceExcerpt: packed.content } : snapshot;
    }),
  };
}
