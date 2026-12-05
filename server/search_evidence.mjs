import {
  ADMIN_CONTEXT_ROOTS,
  AMBIGUOUS_ROOTS,
  GENERIC_QUERY_CONTEXT_TERMS,
  STOP_WORDS,
  compileNormalizedRootMatcher,
  forestEvidenceIntent,
  isTopicDataOverviewQuery,
  normalize,
  queryTerms,
  rootIsDomain,
  textHasActionRoot,
  textHasQueryRoot,
} from "./search_query_terms.mjs";
import { comparisonSubjects } from "./comparison_query.mjs";
import { answersNoticeQualifiers } from "./answer_coverage.mjs";
import { analyzeQueryIntent, isNoticeReviewDurationQuestion } from "./query_intent.mjs";
import { sourceResourceKey } from "./source-identity.mjs";
import { projectSourceCopy, sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { currentLawActivityDescription } from "./law-texts.mjs";
import { forestrySourcePreference } from "./forestry-source-policy.mjs";
import {
  classifyForestryGeographyScope,
  isReviewedEstonianCountyIdentity,
  isReviewedEstonianMunicipalityIdentity,
} from "./municipalities.mjs";

const AGENCY_SOURCE_PREFERENCE = 0.5;
const AGENCY_COMPARABLE_SCORE_SHARE = 0.8;

export function normalizedScoreFields(document, tags = document.tags || []) {
  return {
    title: normalize(document.title),
    tags: normalize(tags.join(" ")),
    summary: normalize(document.summary),
    excerpt: normalize(document.excerpt),
    content: normalize(document.content),
    organization: normalize(document.organization),
    answer: normalize(document.answer),
  };
}

export function prepareDocumentScoring(query, {
  bridgeRoots = null, normalizedQuery = normalize(query), rootMatcher = compileNormalizedRootMatcher,
} = {}) {
  const words = bridgeRoots instanceof Set ? [...bridgeRoots] : queryTerms(query);
  if (!words.length) return () => 0;
  const matchers = [...new Set(words)].filter((word) => word.length >= 2).map(rootMatcher);
  const phrase = normalizedQuery.length >= 5 ? normalizedQuery : "";
  const namedForestRegisterOverview = words.includes("metsaregister")
    && !words.some((word) => [
      "smi", "kataster", "kinnistu", "metsateatis", "raie", "juurdekasv", "vordlus",
      "wms", "wfs", "geojson", "ruumikiht",
    ].includes(word));

  return (document, fields = normalizedScoreFields(document)) => {
    let score = 0;
    if (phrase) {
      if (fields.title.includes(phrase)) score += 18;
      if (fields.tags.includes(phrase)) score += 12;
      if (fields.summary.includes(phrase)) score += 6;
      if (fields.excerpt.includes(phrase)) score += 5;
      if (fields.content.includes(phrase)) score += 3;
      if (fields.answer.includes(phrase)) score += 5;
    }

    for (const matches of matchers) {
      if (matches(fields.title)) score += 7;
      if (matches(fields.tags)) score += 5;
      if (matches(fields.summary)) score += 2;
      if (matches(fields.excerpt)) score += 2;
      if (matches(fields.content)) score += 1;
      if (matches(fields.organization)) score += 1;
      if (matches(fields.answer)) score += 3;
    }

    if (namedForestRegisterOverview) {
      if (document.id === "metsaregister") score += 40;
      else if (document.id === "forest-register-workflow") score += 30;
      else if (document.id === "official-geoserver") score += 24;
    }
    return score;
  };
}

export function scoreDocument(document, query, { bridgeRoots = null } = {}) {
  return prepareDocumentScoring(query, { bridgeRoots })(document);
}

export function documentRoots(document) {
  return new Set(queryTerms([
    document.title,
    ...(document.tags || []),
    document.summary,
    document.excerpt,
    document.content,
    document.answer,
    document.organization,
  ].filter(Boolean).join(" ")));
}

function evidencePassages(document) {
  return [
    document.summary,
    document.excerpt,
    document.answer,
    document.content,
  ]
    .filter(Boolean)
    .flatMap(splitTextPassages);
}

function passageMatchesTerms(passage, terms) {
  const passageRoots = new Set(queryTerms(passage));
  return terms.filter((term) => passageRoots.has(term) || textHasQueryRoot(passage, term));
}

const EVIDENCE_DISCLAIMER_PATTERN = /\bei\s+(?:(?:saa|pruugi)\s+)?(?:toenda|kinnita|kirjelda|naita|asenda)\b/u;

export function passageContainsEvidenceDisclaimer(passage) {
  return EVIDENCE_DISCLAIMER_PATTERN.test(normalize(passage));
}

export function passageDisclaimsEvidence(passage) {
  return normalizedPassageDisclaimsEvidence(normalize(passage));
}

export function normalizedPassageDisclaimsEvidence(text) {
  const disclaimerIndex = text.search(EVIDENCE_DISCLAIMER_PATTERN);
  if (disclaimerIndex < 0) return false;
  const affirmativePrefix = text.slice(0, disclaimerIndex);
  return !/\b(?:on|oli|olid|kehtib|kehtivad|tahendab|moodustab|moodustas|tuleb|saab|annab|kasutab|koondab|kirjeldab|naitab|valis|avaldati|ulatub|kasvas|kahanes)\b/u
    .test(affirmativePrefix);
}

const NATIONAL_REPORT_PATHS = new Set([
  "/et/teemad/vesi/pohjavesi",
  "/sites/default/files/Teemad/VESI/põhjavesi/2025_põhjaveebilansi aastaaruanne.pdf",
  "/sites/default/files/Teemad/VESI/põhjavesi/2025 Põhjaveekogumite ja nitraaditundliku ala seirearuanne.pdf",
  "/sites/default/files/Teemad/Mets/Puidubilanss 2023.pdf",
]);

function documentCanDirectlyAnswerQuery(query, document) {
  // These report excerpts contain national totals, not territorial splits.
  // Place names may be harmless context for a directory route, but must not
  // turn Estonia's total into a local or another country's measurement.
  let nationalReport = false;
  try {
    const url = new URL(document?.url);
    nationalReport = /(^|\.)keskkonnaportaal\.ee$/u.test(url.hostname)
      && NATIONAL_REPORT_PATHS.has(decodeURIComponent(url.pathname).replace(/\/$/u, ""));
  } catch { /* Invalid URLs cannot establish a national source identity. */ }
  if (nationalReport) {
    const namesLocalArea = queryTerms(query).some((term) => ADMIN_CONTEXT_ROOTS.has(term)
      || isReviewedEstonianCountyIdentity(term) || isReviewedEstonianMunicipalityIdentity(term));
    if (namesLocalArea || classifyForestryGeographyScope(query).kind === "foreign-or-other-region") return false;
  }
  // Typed CSV evidence is allowed to answer only through its validator and
  // deterministic composer. If that contract rejects an incomplete temporal
  // intent or impossible observation, the generic lexical fallback must not
  // re-promote the same document from its prose fields.
  if (document?.id === "municipal-waste-recycling") return false;
  if (document?.id !== "municipal-waste-recycling-page") return true;
  const text = normalize(query);
  const asksForTarget = /\b(?:sihttase|eesmark)\w*/u.test(text);
  const asksWhetherTargetWasMet = /\b(?:saavut|tait|joud|tegelik|moodet|tulemus)\w*/u.test(text)
    || /\bon\s+(?:\d{4}\s+)?(?:sihttasem|eesmarg)\w*/u.test(text);
  return asksForTarget && !asksWhetherTargetWasMet;
}

// Words that carry no environment subject of their own. A ranked set that
// matches only these filler words is not "related" to the question, so the
// answer must not claim to have found related official results for it.

const DOCUMENT_SEARCH_TEXT_CACHE = new WeakMap();
function documentSearchText(document) {
  if (!document || typeof document !== "object") return "";
  const cached = DOCUMENT_SEARCH_TEXT_CACHE.get(document);
  if (cached !== undefined) return cached;
  const text = normalize([
    document.title,
    ...(document.tags || []),
    document.summary,
    document.excerpt,
    document.content,
    document.answer,
    document.organization,
  ].filter(Boolean).join(" "));
  DOCUMENT_SEARCH_TEXT_CACHE.set(document, text);
  return text;
}

// A capitalized word after the sentence-opening token is an explicit subject:
// a place, register, organisation or species the answer must actually mention.
// This keeps broad qualitative answers from replying to "Emajões" with a
// national water report or to "RMK" with generic forest statistics.
export function explicitSubjectTerms(query) {
  const tokens = String(query || "").split(/\s+/u).filter(Boolean);
  const firstWord = normalize(tokens[0] || "").replace(/[^\p{L}\p{N}]+/gu, "");
  const startsWithQuestionWord = /^(?:kuidas|missug\w*|milline|mille|millis\w*|mis|mida|kes|keda|kelle\w*|kuhu|kus|kust|kui|kas|millal|miks|mitu|mitme\w*|kuivord)$/u.test(firstWord);
  const words = tokens.slice(startsWithQuestionWord ? 1 : 0);
  return [...new Set(words
    .filter((word) => /^\p{Lu}/u.test(word) && word.replace(/[^\p{L}\p{N}]+/gu, "").length >= 3)
    .map((word) => normalize(word).replace(/[^\p{L}\p{N}]+/gu, ""))
    .filter((word) => word && !STOP_WORDS.has(word)))];
}

export function textHasExplicitSubject(text, subject) {
  if (textHasQueryRoot(text, subject)) return true;
  // Inflected proper names ("Emajões") lose their case ending before the
  // document word ("Emajõe"). Try one short stem for named subjects only.
  if (subject.length >= 5) {
    for (const suffix of ["s", "d", "e", "a", "u", "i", "t", "l", "n"]) {
      if (!subject.endsWith(suffix)) continue;
      const stem = subject.slice(0, -1);
      if (stem.length >= 5 && textHasQueryRoot(text, stem)) return true;
    }
  }
  return false;
}

// A fact-check answer must rest on the source's own correction of a disputed
// statement, not on a title, tag or a generic amount. Numbered allegation
// lists ("1. … valeandmeid. Nende andmed on korrektsed …") and unnumbered
// allegation/correction prose both qualify, but only when both sides occur in
// body passages and share the question's subject.
const FACT_CHECK_CLAIM_START = /^\d{1,2}[.)]\s*\p{Lu}/u;
const FACT_CHECK_NUMBERED_MARKER = /^\d{1,2}[.)]$/u;
const FACT_CHECK_CORRECTION_MARKER = /\b(?:vale|valeks|ei\s+vasta\s+toele|tegelikult|tegelikkuses|lukkab\s+umber|lukatakse\s+umber|on\s+vale|ei\s+ole\b|ei\s+oleks\b|korrektsed|korrektne|oige\s+on|ei\s+tohi\s+uletada|alahindamine|erinevused\s+tulenevad|klapivad)\b/u;
const FACT_CHECK_ALLEGATION_MARKER = /\b(?:valevait\w*|valeandm\w*|valeinfo\w*|vaidetakse|hinnangul|ulerai\w*|otsas|ei\s+ole)\b/u;
const FACT_CHECK_INTENT_TERMS = new Set([
  "levinud", "valevaited", "valevait", "valeandmed", "valeandm", "valeinfo",
  "muut", "muudi", "muuti", "umber", "lukkab", "lukatakse", "kaivad", "tosi",
]);

function factCheckSubjectTerms(terms) {
  return terms.filter((term) => term.length >= 4 && !FACT_CHECK_INTENT_TERMS.has(term));
}

function documentCarriesFactCheckPair(document, terms) {
  const passages = evidencePassages(document).map((passage) => String(passage || "").trim()).filter(Boolean);
  if (!passages.length) return false;
  const subjects = factCheckSubjectTerms(terms);
  const hasSubject = (value) => subjects.length === 0
    || subjects.some((subject) => textHasQueryRoot(value, subject));
  const marker = passages.findIndex((passage) => FACT_CHECK_CLAIM_START.test(passage)
    || FACT_CHECK_NUMBERED_MARKER.test(passage));
  if (marker >= 0) {
    const body = passages.slice(marker + 1);
    return body.some((passage) => FACT_CHECK_ALLEGATION_MARKER.test(normalize(passage)) && hasSubject(passage))
      && body.some((passage) => FACT_CHECK_CORRECTION_MARKER.test(normalize(passage)) && hasSubject(passage));
  }
  return passages.some((passage) => FACT_CHECK_ALLEGATION_MARKER.test(normalize(passage)) && hasSubject(passage))
    && passages.some((passage) => FACT_CHECK_CORRECTION_MARKER.test(normalize(passage)) && hasSubject(passage));
}

const PRECISE_QUANTITY_PATTERN = /\b(?:kui\s+palju|mitu|arv|kogus|maht|pindala|protsent|osakaal|tase|hind|temperatuur|heide|heitkogus|saastekogus)\b/u;
const DURATION_QUERY = /\bkui\s+(?:kaua|pikalt)\b/u;
const DURATION_FRAME_WORDS = new Set(["kaua", "pikalt", "kestab", "kestavad", "kulub", "kuluvad", "parast", "enne"]);
const PROCESS_FORM_ENDING = /(?:[aiu]b|mine|takse)$/u;
const COUNTED_DURATION = /\b(?:\d+|uks|uhe|kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuus|kuue|seitse|seitsme|kaheksa|uheksa|kumme|kumne|sada|saja|tuhat|tuhande|pool|poole)\s+(?:sekund\w*|minut\w*|tund\w*|tunn\w*|(?:too)?paev\w*|nadal\w*|kuu(?:d|s|ks|ga|ni)?|aasta(?:t|ga|ks|ni|kumn\w*|kumm\w*|sad\w*)?)\b/u;
const NO_FIXED_DURATION = /\b(?:(?:ei ole|pole|puudub)\s+(?:uht\s+kindlat|uhtset|kindlat|fikseeritud|universaalset|tapset)\s+(?:aega|kestust|ajavahemikku)|(?:uht\s+kindlat|uhtset|kindlat|fikseeritud|universaalset|tapset)\s+(?:aega|kestust|ajavahemikku)\s+(?:ei ole|pole|puudub))\b/u;
const DURATION_WORD = /\b(?:\w{0,30}kestus\w*|\w{0,30}aeg(?:a|ade|adel)?)\b/u;
const UNSPECIFIED_TIME_FACTOR = /^(?:asjast|sellest|millest|nendest|mitmest|paljudest|muust|koigest|tegurist|teguritest|oludest|tingimustest)$/u;

export function asksForDuration(query) {
  return DURATION_QUERY.test(normalize(query));
}

export function answersAskedDuration(query, text) {
  if (!asksForDuration(query)) return true;
  if (isNoticeReviewDurationQuestion(query)) return answersNoticeQualifiers(query, text);
  const roots = queryTerms(query).filter((root) => !DURATION_FRAME_WORDS.has(root));
  const process = roots.find((root) => PROCESS_FORM_ENDING.test(root)) || roots[0];
  if (!process) return false;
  const stem = process.replace(/(?:mine|takse|b)$/u, "");
  return splitTextPassages(text).some((passage) => passage.split(/[,;]\s+|\s+(?:aga|kuid|ja|ning)\s+/iu).some((clause) => {
    // A year of observation is a date, not the length of the process.
    const clean = normalize(clause).replace(/\b(?:19|20)\d{2}\s+aasta\b/gu, "");
    if (!textHasQueryRoot(clean, process)
      && (stem === process || stem.length < 4 || !textHasQueryRoot(clean, stem))) return false;
    if (COUNTED_DURATION.test(clean) || NO_FIXED_DURATION.test(clean)) return true;
    const dependence = /\bsoltub\b/u.exec(clean);
    if (!dependence || !DURATION_WORD.test(clean.slice(0, dependence.index))) return false;
    const factors = clean.slice(dependence.index + dependence[0].length).match(/\b[a-z]+\b/gu) || [];
    return factors.some((factor) => factor.endsWith("st") && !UNSPECIFIED_TIME_FACTOR.test(factor));
  }));
}

// A quantity or year question needs a passage that states the number; a
// qualitative question may be synthesised from several relevant sources.
export function asksForPreciseQuantity(query = "") {
  const text = normalize(query);
  const years = text.replace(/\bnatura\s+2000\b/gu, " ").match(/\b(?:19|20)\d{2}\b/gu) || [];
  return years.length > 0 || DURATION_QUERY.test(text) || PRECISE_QUANTITY_PATTERN.test(text);
}

// A broad synthesis must not be written from near duplicate pages of one
// publisher when other official publishers are available. Organisation names
// and registrable hosts are merged when they point at the same document, so a
// publisher cannot escape the cap by varying either field.
const MULTI_PART_TLD_SECOND_LABELS = new Set(["ac", "co", "com", "edu", "gov", "net", "org"]);

function registrableHost(value) {
  let hostname;
  try {
    hostname = new URL(String(value || "")).hostname.toLowerCase();
  } catch {
    return null;
  }
  const labels = hostname.replace(/^\./u, "").replace(/\.$/u, "").split(".").filter(Boolean);
  if (labels.length < 2) return labels[0] || null;
  const start = labels.length >= 3 && MULTI_PART_TLD_SECOND_LABELS.has(labels[labels.length - 2])
    ? labels.length - 3
    : labels.length - 2;
  return labels.slice(start).join(".");
}

function synthesisPublisherGroups(documents) {
  const parent = documents.map((_document, index) => index);
  const find = (index) => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const seen = new Map();
  const link = (key, index) => {
    const previous = seen.get(key);
    if (previous === undefined) {
      seen.set(key, index);
      return;
    }
    const left = find(previous);
    const right = find(index);
    if (left !== right) parent[Math.max(left, right)] = Math.min(left, right);
  };
  documents.forEach((document, index) => {
    const organization = normalize(String(document.organization || ""));
    if (organization) link(`organization:${organization}`, index);
    const host = registrableHost(document.url);
    if (host) link(`host:${host}`, index);
  });
  const groups = [];
  const roots = new Map();
  documents.forEach((document, index) => {
    const root = find(index);
    let group = roots.get(root);
    if (!group) {
      group = [];
      roots.set(root, group);
      groups.push(group);
    }
    group.push(document);
  });
  return groups;
}

function diverseSynthesisDocuments(documents, maximum) {
  const groups = synthesisPublisherGroups(documents);
  // With more than one publisher, half the slots rounded up is the cap. That
  // keeps the leading document of each publisher and still fills the pack in
  // ranked order inside each publisher.
  const perPublisher = groups.length > 1 ? Math.max(1, Math.ceil(maximum / 2)) : maximum;
  const selected = [];
  for (let rank = 0; selected.length < maximum; rank += 1) {
    let added = false;
    for (const group of groups) {
      if (rank >= group.length || rank >= perPublisher) continue;
      selected.push(group[rank]);
      added = true;
      if (selected.length >= maximum) break;
    }
    if (!added) break;
  }
  return selected;
}

// Legal descriptions answer a plain comparison of the named practices, not a
// separate question about effects, permissions, quantities or timing.
export function currentLawComparisonDescriptions(query, documents = [], { now = Date.now() } = {}) {
  const firstQuestion = String(query || "").split(/[?!.]/u)[0];
  const subjects = comparisonSubjects(firstQuestion);
  if (subjects.length < 2) return null;
  const intent = analyzeQueryIntent(firstQuestion);
  if (!["general", "definition"].includes(intent.intent)
    || asksForPreciseQuantity(firstQuestion) || asksForImpact(firstQuestion)) return null;
  const subjectRoots = new Set(subjects.flatMap((subject) => queryTerms(subject)));
  if (queryTerms(firstQuestion).some((root) => !subjectRoots.has(root)
    && root !== "mets" && !/^(?:vahe|erine|poolest|vordl)/u.test(root))) return null;
  const descriptions = subjects.map((subject) => currentLawActivityDescription(subject, documents, { now }));
  return descriptions.every(Boolean) ? descriptions : null;
}

// A purpose comparison must not silently answer a separate question about
// timing, quantities, impacts, or another subject in the same clause.
export function plainPurposeComparisonSubjects(query) {
  const subjects = comparisonSubjects(query);
  if (subjects.length !== 2 || !subjects.every((subject) => /raie/u.test(subject))) return [];
  const intent = analyzeQueryIntent(query);
  if (!["general", "definition"].includes(intent.intent) || /\d/u.test(query)
    || asksForDuration(query) || asksForPreciseQuantity(query) || asksForImpact(query)) return [];
  const subjectRoots = new Set(subjects.flatMap((subject) => queryTerms(subject)));
  if (queryTerms(query).some((root) => !subjectRoots.has(root)
    && !["mets", "mille"].includes(root) && !/^(?:vahe|erine|poolest|vordl)/u.test(root))) return [];
  return subjects;
}

function comparisonSynthesisDocuments(subjects, documents, maximum) {
  const candidates = [];
  for (const document of documents || []) {
    if (document?.sourceTier !== "official" || document._lawSection
      || document._focusedLawTerm || document._focusedLawTopic
      || /riigiteataja\.ee/iu.test(String(document.url || ""))
      || !sourceCanSupportPublicCitation(document).eligible) continue;
    const copy = projectSourceCopy(document, { purpose: "evidence" });
    if (!copy.permitted) continue;
    const passages = splitTextPassages(copy.fields.content || "")
      .filter((passage) => passage.length >= 24
        && hasCompleteSentenceEnding(passage)
        && !passageDisclaimsEvidence(passage));
    const covered = subjects.filter((subject) => passages.some((passage) => textHasQueryRoot(passage, subject)));
    if (covered.length) candidates.push({ document, covered, key: sourceResourceKey(document.url) || document.id });
  }
  const selected = [];
  const seen = new Set();
  for (const subject of subjects) {
    if (selected.some((candidate) => candidate.covered.includes(subject))) continue;
    const next = candidates.find((candidate) => candidate.covered.includes(subject) && !seen.has(candidate.key));
    if (!next || selected.length >= maximum) return null;
    selected.push(next);
    seen.add(next.key);
  }
  return selected.map((candidate) => candidate.document);
}

// Google-style overview: several official documents that each carry a real
// passage about the question are enough for a cited synthesis, even when no
// single passage answers it alone. The model still writes every sentence
// against this same evidence, and the claim validator still rejects anything
// the cited passages do not support.
export function multiSourceSynthesisDocuments(query, documents = [], { minimum = 3, maximum = 8 } = {}) {
  if (asksForPreciseQuantity(query)) return null;
  const comparedSubjects = comparisonSubjects(query);
  if (comparedSubjects.length) {
    const ordinary = comparisonSynthesisDocuments(comparedSubjects, documents, maximum);
    if (ordinary) return ordinary;
    const legal = currentLawComparisonDescriptions(query, documents);
    if (!legal || legal.length > maximum) return null;
    return legal.map(({ sourceId, sourceUrl }) =>
      documents.find((document) => document.id === sourceId && document.url === sourceUrl));
  }
  const eligible = (documents || []).filter((document) => document
    && document.sourceTier === "official"
    && document.evidencePolicy !== "route-only"
    && document._answerEvidenceEligible !== false
    // A statute answers the rule it states, not an open impact question.
    // Law sections stay on the focused rule route and never become the
    // evidence pack of a general synthesis.
    && !document._lawSection
    && !document._focusedLawTerm
    && !document._focusedLawTopic
    && !/riigiteataja\.ee/iu.test(String(document.url || ""))
    && String(document.content || "").trim().length >= 200);
  if (eligible.length < minimum) return null;
  if (!rankedSetCoversSubject(query, eligible)) return null;
  return diverseSynthesisDocuments(eligible, maximum);
}

export function asksForImpact(query = "") {
  return /\b(?:moju\w*|mojutab|mojutavad|seos\w*|tahtsus\w*|kasu\w*|kahju\w*|roll)\b/u.test(normalize(query));
}

export function assessEvidence(query, documents = []) {
  const asksDuration = DURATION_QUERY.test(normalize(query));
  const terms = queryTerms(query).filter((term) => !asksDuration || (term !== "kaua" && term !== "pikalt"));
  // Among documents that directly answer, Keskkonnaagentuur and its portal go
  // first. The broad path matches loosely, so it keeps relevance order.
  // Every check below still applies, and a far weaker match cannot jump ahead.
  const topCandidateScore = Number(documents?.[0]?.score || 0);
  const inSourceOrder = (matches, candidateList) => matches
    .map((match, index) => ({
      match,
      agency: forestrySourcePreference(candidateList[index]) >= AGENCY_SOURCE_PREFERENCE
        && Number(candidateList[index].score || 0) >= topCandidateScore * AGENCY_COMPARABLE_SCORE_SHARE,
    }))
    .sort((left, right) => Number(right.agency) - Number(left.agency))
    .map(({ match }) => match);
  const documentForMatch = (match, candidateList) => candidateList.find((document) => document.id === match.id);
  const factCheckIntent = forestEvidenceIntent(query)?.kind === "forest-fact-check";
  const factCheckDocument = (document) => !factCheckIntent || documentCarriesFactCheckPair(document, terms);
  const evidenceDomainTerms = terms.filter((term) => rootIsDomain(term)
    && !ADMIN_CONTEXT_ROOTS.has(term));
  const broadGenericIntent = !isTopicDataOverviewQuery(query, terms)
    && terms.filter((term) => !ADMIN_CONTEXT_ROOTS.has(term)).length === 1
    && evidenceDomainTerms.length === 1
    && AMBIGUOUS_ROOTS.has(evidenceDomainTerms[0]);
  const requiredDomainTerms = terms.filter((term) => rootIsDomain(term)
    && !["andmed", "keskkond", "seire"].includes(term));
  const candidates = (documents || []).slice(0, 8);
  const topScore = Number(candidates[0]?.score || 0);
  const matched = new Set();
  const perDocument = [];
  for (const document of candidates) {
    const roots = documentRoots(document);
    const documentMatches = terms.filter((term) => roots.has(term));
    perDocument.push({
      id: document.id,
      matchedTerms: documentMatches,
      coverage: terms.length ? documentMatches.length / terms.length : 0,
    });
    for (const term of terms) {
      if (roots.has(term)) matched.add(term);
    }
  }
  const coverage = terms.length ? matched.size / terms.length : 0;
  const mandateOrganization = /^mida\s+teeb\s+/u.test(normalize(query))
    && terms.length === 1
    && ["keskkonnaamet", "keskkonnaagentuur", "kliimaministeerium", "rmk"].includes(terms[0]);
  const mandatePassage = (value) => !mandateOrganization
    || (textHasQueryRoot(value, terms[0])
      && /\b(?:teeb|tegevus\w*|ulesanne\w*|ülesanne\w*|haldab|korraldab|vastutab|pakub)\b/u.test(normalize(value)));
  const years = normalize(query)
    .replace(/\bnatura\s+2000\b/gu, "natura")
    .match(/\b(?:19|20)\d{2}\b/gu) || [];
  const requiredMatches = Math.min(2, Math.max(1, terms.length));
  // A misconception question is answered by the source's own assertion and
  // correction pair, not by repeating its wording. This is intent-specific:
  // the ordinary term-coverage path below is untouched for every other query.
  const directDocument = broadGenericIntent ? null : factCheckIntent
    ? perDocument.find((_match, index) => documentCanDirectlyAnswerQuery(query, candidates[index])
      && documentCarriesFactCheckPair(candidates[index], terms))
    : inSourceOrder(perDocument, candidates).find((match) => {
      const document = documentForMatch(match, candidates);
      if (!documentCanDirectlyAnswerQuery(query, document)) return false;
      const passageTerms = terms.filter((term) => !ADMIN_CONTEXT_ROOTS.has(term));
      const requiredPassageMatches = passageTerms.length <= 3
        ? passageTerms.length
        : Math.ceil(passageTerms.length * 0.75);
      const directPassage = evidencePassages(document).some((passage) => {
        const passageText = normalize(passage);
        if (passageDisclaimsEvidence(passage) || (asksDuration && !answersAskedDuration(query, passage))) return false;
        const passageMatches = passageMatchesTerms(passage, terms);
        const requiredMatches = passageMatches.filter((term) => passageTerms.includes(term));
        // A reviewed source's own data year counts as stating that year: the
        // SMI page gives 2025 shares without repeating "2025" in each sentence.
        return years.every((year) => passageText.includes(year) || String(document.dataYear || "") === year)
          && mandatePassage(passage)
          && requiredDomainTerms.every((term) => passageMatches.includes(term))
          && requiredMatches.length >= requiredPassageMatches;
      });
      return match.matchedTerms.length >= requiredMatches
        && match.coverage >= 0.45
        && requiredDomainTerms.every((term) => match.matchedTerms.includes(term))
        && directPassage;
    });
  const yearsCovered = years.length === 0 || Boolean(directDocument);
  const strong = candidates.length > 0
    && topScore >= 10
    && Boolean(directDocument);

  // Qualitative, open questions ("miks …", "kuidas …", "mida teeb …") rarely
  // repeat every word of the source. When one actual passage carries the
  // question's primary subject and any explicitly named place/actor, a cited
  // synthesis is still safer and more useful than a blanket refusal. Numeric
  // or year-bound questions keep the strict path so a side fact cannot answer
  // a measurement the evidence does not contain.
  const normalizedQuery = normalize(query);
  const asksForMeasurement = asksForPreciseQuantity(query);
  const explicitSubjects = explicitSubjectTerms(query);
  const optionalContext = new Set(["kodus", "keskkond", "andmed", "seire", "eesti", "eestis", "riik"]);
  const broadDomainTerms = terms.filter((term) => rootIsDomain(term)
    && !optionalContext.has(term)
    && !GENERIC_QUERY_CONTEXT_TERMS.has(term)
    && !ADMIN_CONTEXT_ROOTS.has(term));
  const preferredSubject = [...terms]
    .filter((term) => !ADMIN_CONTEXT_ROOTS.has(term) && !GENERIC_QUERY_CONTEXT_TERMS.has(term))
    .sort((left, right) => (Number(rootIsDomain(right)) - Number(rootIsDomain(left))) || right.length - left.length)[0] || null;
  const actionTerms = terms.filter((term) => term.length >= 5 && /(?:da|ma|mine|takse|tud|nud)$/u.test(term)
    || ["touseb", "tousnud", "tous", "tarbib", "tarbimine", "muutub", "muutunud", "vaheneb", "suureneb", "kahaneb", "kasvab"]
      .includes(term))
    .filter((term) => !GENERIC_QUERY_CONTEXT_TERMS.has(term));
  const stateTerms = terms.filter((term) => /^(?:haig|vigast|surnud|hukkunud)/u.test(term));
  const itemTerms = terms.filter((term) => ["arvuti", "kulmkapp", "kulmik", "telefon", "patarei", "moobel", "diivan", "ravim", "rehv"].includes(term));
  const organizationTerms = terms.filter((term) => ["keskkonnaamet", "keskkonnaagentuur", "kliimaministeerium", "rmk"].includes(term));
  const locationQuestion = /\b(?:kus|kust|kuhu)\s+(?:asub|asuvad|paikneb|paiknevad|on)\b/u.test(normalizedQuery);
  const broadDocument = (strong || asksForMeasurement || broadGenericIntent || locationQuestion || !preferredSubject)
    ? null
    : perDocument.find((match, index) => {
      const document = candidates[index];
      if (document._answerEvidenceEligible === false || document.evidencePolicy === "route-only" || document.delivery === "structured-or-download") return false;
      if (!documentCanDirectlyAnswerQuery(query, document)) return false;
      if (!factCheckDocument(document)) return false;
      const primarySubject = [...match.matchedTerms]
        .filter((term) => !GENERIC_QUERY_CONTEXT_TERMS.has(term))
        .sort((left, right) => (Number(rootIsDomain(right)) - Number(rootIsDomain(left))) || right.length - left.length)[0] || null;
      if (!primarySubject) return false;
      const documentText = documentSearchText(document);
      if (!explicitSubjects.every((subject) => textHasExplicitSubject(documentText, subject))) return false;
      return evidencePassages(document).some((passage) => {
        if (passageDisclaimsEvidence(passage)) return false;
        const passageMatches = passageMatchesTerms(passage, terms);
        return passageMatches.includes(primarySubject)
          && mandatePassage(passage)
          && (explicitSubjects.length > 0
            ? explicitSubjects.every((subject) => textHasExplicitSubject(passage, subject))
            : broadDomainTerms.every((term) => passageMatches.includes(term)))
          && actionTerms.every((term) => textHasActionRoot(passage, term))
          && stateTerms.every((term) => textHasQueryRoot(passage, term))
          && itemTerms.every((term) => textHasQueryRoot(passage, term))
          && organizationTerms.every((term) => textHasQueryRoot(passage, term))
          && passageMatches.some((term) => !GENERIC_QUERY_CONTEXT_TERMS.has(term));
      });
    });
  // A law section near the top that names the question's own subject (säilikpuu,
  // juuremädanik) is read by the model even when the wording differs: law says
  // "uuendada" where a reader writes "istutada", and its quantities are rules,
  // not statistics. The model's own checks still decide whether it answers.
  // The subject is a noun: verb forms ("lennutada", "varastati") appear all
  // over the law and say nothing about which section answers.
  const lawSubject = [...terms]
    .filter((term) => !ADMIN_CONTEXT_ROOTS.has(term) && !GENERIC_QUERY_CONTEXT_TERMS.has(term))
    .filter((term) => !/(?:[aeiu]da|tati|takse|tud|nud)$/u.test(term))
    // "tohib" and "taotlema" become these roots; they name the question type, not its subject.
    .filter((term) => !["lubatavus", "piirang", "menetlus", "taotlemine"].includes(term))
    .filter((term) => term.length >= 7);
  // Any of the specific nouns will do, and an inflected form counts: the law
  // says "enne raiesmiku uuenemist" where a reader writes "uuenemata", and
  // "äravedu langilt" where the question also names "loometsas".
  const namesLawSubject = (passage) => lawSubject.some((term) => textHasQueryRoot(passage, term)
    || normalize(passage).includes(term.slice(0, Math.max(6, term.length - 3))));
  const lawDocument = strong || broadDocument || !lawSubject.length || years.length
    ? null
    : candidates.slice(0, 3).find((document) => document?._lawSection
      && documentCanDirectlyAnswerQuery(query, document)
      && evidencePassages(document).some((passage) => !passageDisclaimsEvidence(passage)
        && namesLawSubject(passage) && (!asksDuration || answersAskedDuration(query, passage))));
  const comparedSubjects = comparisonSubjects(query);
  // A generic shared root such as "raie" proves neither side of a
  // comparison. Qualitative comparisons use the multi-source path below;
  // numeric comparisons retain the strict direct-passage rule.
  const comparisonDirect = comparedSubjects.length && asksForPreciseQuantity(query) && strong
    && evidencePassages(documentForMatch(directDocument, candidates) || {}).some((passage) =>
      comparedSubjects.every((subject) => textHasQueryRoot(passage, subject)));
  const comparisonNeedsSynthesis = comparedSubjects.length && !comparisonDirect;
  const answerable = !comparisonNeedsSynthesis && (strong || Boolean(broadDocument) || Boolean(lawDocument));
  return {
    strong: !comparisonNeedsSynthesis && strong,
    answerable,
    broad: !comparisonNeedsSynthesis && Boolean(broadDocument || lawDocument),
    topScore,
    coverage,
    matchedTerms: [...matched],
    terms,
    yearsCovered,
    directDocumentId: comparisonNeedsSynthesis ? null : directDocument?.id || broadDocument?.id || lawDocument?.id || null,
    broadDocumentId: comparisonNeedsSynthesis ? null : broadDocument?.id || lawDocument?.id || null,
  };
}

// "Leidsin küsimusega seotud ametlikke tulemusi" is a factual claim: the
// question's own subject has to be present in the ranked set, i.e. at least one
// specific content term must match. Filler words ("andmed") are excluded
// because incidental matches on them never make unrelated documents related.
export function rankedSetCoversSubject(query, documents = []) {
  const quality = assessEvidence(query, documents);
  if (!quality.terms.length) return (documents || []).length > 0;
  return quality.matchedTerms.some((term) => !GENERIC_QUERY_CONTEXT_TERMS.has(term)
    && !ADMIN_CONTEXT_ROOTS.has(term));
}

// Trimming each passage consumes surrounding whitespace. Keeping whitespace
// inside this pattern would rescan a long run at every starting position.
const PASSAGE_BOUNDARY_PATTERN = /(?:\n+|(?<=[.!?])\s+(?=[„“”"']*(?:\p{Lu}|\p{N}|\(\d+\p{No}*\)))|[…•])/gu;

export function splitTextSentences(value = "") {
  return String(value || "").split(PASSAGE_BOUNDARY_PATTERN).map((sentence) => sentence.trim()).filter(Boolean);
}

function appendPassage(passages, text, start, end) {
  const passage = text.slice(start, end).trim();
  if (passage) passages.push(passage);
}

export function splitTextPassages(value = "") {
  // A semicolon in a parenthetical alias is not a new claim (SMI; ingl NFI).
  // A law's numbered subsection "(2) …" starts a new sentence, so a "not" in
  // one subsection is never compared against a quote of the one before it.
  const text = String(value || "");
  if (!text) return [];
  if (!text.includes(";")) {
    return text.split(PASSAGE_BOUNDARY_PATTERN).map((passage) => passage.trim()).filter(Boolean);
  }

  const previousParenthesis = new Int32Array(text.length).fill(-1);
  const nextParenthesis = new Int32Array(text.length).fill(-1);
  let nearest = -1;
  for (let index = 0; index < text.length; index += 1) {
    previousParenthesis[index] = nearest;
    const code = text.charCodeAt(index);
    if (code === 40 || code === 41) nearest = code;
  }
  nearest = -1;
  for (let index = text.length - 1; index >= 0; index -= 1) {
    nextParenthesis[index] = nearest;
    const code = text.charCodeAt(index);
    if (code === 40 || code === 41) nearest = code;
  }

  const passages = [];
  let passageStart = 0;
  let semicolon = text.indexOf(";");
  PASSAGE_BOUNDARY_PATTERN.lastIndex = 0;
  let boundary = PASSAGE_BOUNDARY_PATTERN.exec(text);
  while (boundary || semicolon >= 0) {
    if (boundary && (semicolon < 0 || boundary.index < semicolon)) {
      appendPassage(passages, text, passageStart, boundary.index);
      passageStart = PASSAGE_BOUNDARY_PATTERN.lastIndex;
      boundary = PASSAGE_BOUNDARY_PATTERN.exec(text);
      continue;
    }

    if (previousParenthesis[semicolon] !== 40 || nextParenthesis[semicolon] !== 41) {
      appendPassage(passages, text, passageStart, semicolon);
      passageStart = semicolon + 1;
    }
    semicolon = text.indexOf(";", semicolon + 1);
  }
  appendPassage(passages, text, passageStart, text.length);
  return passages;
}
export function hasCompleteSentenceEnding(value = "") {
  return /[.!?](?:[”"'’)\]]*)$/u.test(String(value || "").trim());
}
