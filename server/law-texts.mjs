import { setTimeout as delay } from "node:timers/promises";
import { analyzeQueryIntent, namedDefinitionSubject, stripAnswerStyleHints, supportsIntentConcept } from "./query_intent.mjs";
import { REVIEWED_QUERY_WORD_FORMS } from "./query-word-forms.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, sourceCanSupportPublicCitation } from "./source-registry.mjs";

// Full text of the forest laws, read from Riigi Teataja's own data feed.
//
// There is no stored copy, because a stored law goes out of date. The feed names
// the version in force today (a newer version can be published but not yet in
// force, so "latest published" would be wrong). If that cannot be confirmed
// recently, the law text is withheld and the question gets an honest no-answer.

const API_BASE = "https://www.riigiteataja.ee/public-api/api/v1/akt";
const REQUEST_TIMEOUT_MS = 20_000;
const FEED_BYTE_LIMITS = { xml: 4_000_000, json: 1_000_000 };
const FEED_TOO_LARGE_MESSAGE = "law feed response exceeds byte limit";
const CHECK_INTERVAL_MS = 60 * 60 * 1_000;
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1_000;
const MAX_VERIFICATION_AGE_MS = 24 * 60 * 60 * 1_000;
const MINIMUM_SECTION_LENGTH = 40;

const INVENTORY_DEFINITION_SCOPE = "estonian-forest-inventory-definition";
const INVENTORY_SECTION_ANCHORS = new Set(["para4", "para7", "para9", "para10", "para11", "para12"]);

export const FOREST_LAWS = [
  { key: "metsaseadus", actId: "112052026020", title: "Metsaseadus", publicUrl: "https://www.riigiteataja.ee/akt/MS", minimumSections: 40 },
  { key: "metsa-majandamise-eeskiri", actId: "12771900", title: "Metsa majandamise eeskiri", publicUrl: "https://www.riigiteataja.ee/akt/12771900?leiaKehtiv", minimumSections: 10 },
  // Hoiuala, kaitseala, püsielupaik and shore rules in a forest come from here;
  // no other official source states them.
  { key: "looduskaitseseadus", actId: "109072026047", title: "Looduskaitseseadus", publicUrl: "https://www.riigiteataja.ee/akt/LKS", minimumSections: 60, tags: ["looduskaitse", "kaitseala", "hoiuala"] },
  { key: "metsa-korraldamise-juhend", actId: "131082018008", title: "Metsa korraldamise juhend", minimumSections: 20, evidenceScope: INVENTORY_DEFINITION_SCOPE },
];

const SUPERSCRIPT = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
const lawState = new Map();
let pendingForestLawRefresh;
let pendingForestActCheck;

function decodeXmlText(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, "$1")
    .replace(/<sup>([\s\S]*?)<\/sup>/giu, (_, digits) => [...digits.trim()].map((digit) => SUPERSCRIPT[digit] ?? digit).join(""))
    .replace(/<[^>]+>/gu, "")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, "\"")
    .replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .trim();
}

// Some limits are only in a table, so its cells must survive as readable text.
function tableAsText(value) {
  return String(value).replace(/<\/t[dh]>/giu, " | ").replace(/<\/tr>/giu, " ; ");
}

function firstTag(xml, tag) {
  return decodeXmlText(xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "u"))?.[1]);
}

// Amendment marks and technical notes are not part of the rule, and a repealed
// subsection exists only as an amendment mark, so removing them removes it too.
export function parseLawSections(xml) {
  const sections = [];
  for (const [block, anchor] of String(xml || "").matchAll(/<paragrahv id="([^"]+)"[^>]*>[\s\S]*?<\/paragrahv>/gu).map((match) => [match[0], match[1]])) {
    const body = block
      .replace(/<muutmismarge(?:\s[^>]*)?>[\s\S]*?<\/muutmismarge>/gu, "")
      .replace(/<normtehnmarkus(?:\s[^>]*)?>[\s\S]*?<\/normtehnmarkus>/gu, "");
    const number = firstTag(body, "kuvatavNr").replace(/\.$/u, "");
    const heading = firstTag(body, "paragrahvPealkiri");
    const tokens = [...body.replace(/<paragrahvPealkiri(?:\s[^>]*)?>[\s\S]*?<\/paragrahvPealkiri>/u, "").matchAll(/<(kuvatavNr|tavatekst|kuvatavTekst|HTMLKonteiner)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gu)]
      .slice(1)
      .map((match) => ({ isNumber: match[1] === "kuvatavNr", text: decodeXmlText(match[1] === "HTMLKonteiner" ? tableAsText(match[2]) : match[2]) }))
      .filter((token) => token.text);
    // A number with no text after it belongs to a repealed subsection.
    const text = tokens
      .filter((token, index) => !token.isNumber || (tokens[index + 1] && !tokens[index + 1].isNumber))
      .map((token) => token.text)
      .join(" ");
    if (!number || text.length < MINIMUM_SECTION_LENGTH) continue;
    sections.push({ anchor, number, heading, text });
  }
  return sections;
}

async function fetchFromFeed(fetchImpl, path, kind) {
  const byteLimit = FEED_BYTE_LIMITS[kind];
  const controller = new AbortController();
  const response = await fetchImpl(`${API_BASE}/${path}`, {
    headers: { Accept: kind === "xml" ? "application/xml" : "application/json", "User-Agent": "KeskkonnaportaaliPraktika/1.0" },
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), controller.signal]),
  });
  if (!response.ok) throw new Error(`law feed answered ${response.status}`);
  const declaredLength = Number(response.headers?.get("content-length"));
  if (Number.isSafeInteger(declaredLength) && declaredLength > byteLimit) {
    controller.abort();
    await response.body?.cancel?.().catch(() => {});
    throw new Error(FEED_TOO_LARGE_MESSAGE);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > byteLimit) {
        controller.abort();
        await reader.cancel().catch(() => {});
        throw new Error(FEED_TOO_LARGE_MESSAGE);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  const body = new TextDecoder().decode(Buffer.concat(chunks));
  return kind === "xml" ? body : JSON.parse(body);
}

function estonianDate(isoValue) {
  // The feed gives Estonian midnight in UTC, so read the date back in Estonia.
  return new Intl.DateTimeFormat("et-EE", { timeZone: "Europe/Tallinn", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(isoValue));
}

function publicationMark(xml) {
  const meta = xml.match(/<\/vastuvoetud>\s*<avaldamismarge(?:\s[^>]*)?>([\s\S]*?)<\/avaldamismarge>/u)?.[1] || "";
  const part = firstTag(meta, "RTosa");
  const date = firstTag(meta, "avaldamineKuupaev");
  const article = firstTag(meta, "RTartikkel");
  return part && date && article ? `${part}, ${date.slice(0, 10).split("-").reverse().join(".")}, ${article}` : "";
}

function versionIsInForce(parameters, now) {
  const starts = Date.parse(parameters?.kehtivuseAlgus);
  if (!Number.isFinite(starts) || starts > now) return false;
  const ends = parameters?.kehtivuseLopp ? Date.parse(parameters.kehtivuseLopp) : Infinity;
  return ends > now && parameters?.mitteJoustunud !== true && parameters?.kehtivKehtetus !== true;
}

function sectionDocument(law, section, version) {
  const heading = section.heading ? `${section.number}. ${section.heading}` : section.number;
  const validity = version.validUntil ? `kehtiv ${version.validFrom}–${version.validUntil}` : `kehtiv alates ${version.validFrom}`;
  return {
    id: `law-${law.key}-${section.anchor}`,
    title: `${law.title} ${heading}`,
    organization: "Riigi Teataja",
    type: "Kehtiv õigusakt",
    published: "jooksev",
    url: `${law.publicUrl}#${section.anchor}`,
    tags: [...(law.tags || ["mets"]), "seadus", law.title.toLocaleLowerCase("et")],
    summary: section.heading || law.title,
    content: section.text,
    locator: `${law.title} ${section.number}. Kehtiv redaktsioon: ${[version.mark, validity].filter(Boolean).join(", ")}. Kontrollitud Riigi Teatajast ${estonianDate(version.verifiedAt)}.`,
    _catalogueReviewedAt: version.verifiedAt,
    _lawSection: true,
    _lawVersionId: version.id,
  };
}

// Use the same verified statute and cache, but expose only its inventory
// provisions. A scoped inventory record is not a general legal answer.
function lawSectionDocuments(law, sections, version) {
  if (law.evidenceScope !== INVENTORY_DEFINITION_SCOPE) {
    return sections.map((section) => sectionDocument(law, section, version));
  }
  const documents = [];
  for (const section of sections) {
    if (!INVENTORY_SECTION_ANCHORS.has(section.anchor)) continue;
    const subsection = section.anchor === "para7";
    const text = subsection ? sectionSubsections(section.text).get("6") : section.text;
    if (!text) continue;
    const inventorySection = subsection
      ? { ...section, anchor: "para7lg6", number: "§ 7 lg 6", text }
      : section;
    documents.push({
      ...sectionDocument({ ...law, publicUrl: `https://www.riigiteataja.ee/et/akt/${version.id}` }, inventorySection, version),
      tags: ["mets", "metsainventuur", "metsa inventeerimine", "takseerimine", law.title.toLocaleLowerCase("et")],
      routeClasses: ["official_forestry_evidence"],
      evidenceScope: law.evidenceScope,
      freshness: {
        class: "current-inventory-regulation",
        basis: "reviewed-at",
        maxAgeMs: MAX_VERIFICATION_AGE_MS,
        requiresSourceTimestamp: true,
      },
    });
  }
  return documents;
}

// Throws rather than keep anything it could not confirm; the caller keeps the
// last good text only while its verification is still recent.
async function checkLaw(law, { fetchImpl, now }) {
  const act = await fetchFromFeed(fetchImpl, `${law.actId}?leiaKehtiv=true`, "json");
  const versions = await fetchFromFeed(fetchImpl, `${act.grupiId}/redaktsioonid`, "json");
  const inForceId = String(versions.kehtivRedaktsioon || "");
  if (!inForceId || inForceId !== String(act.kehtivId)) throw new Error("law feed does not agree on the version in force");
  if (act.aktiParameetrid?.pealkiri !== law.title) throw new Error("law feed returned another act");
  if (!versionIsInForce(act.aktiParameetrid, now)) throw new Error("law feed version is not in force today");
  const verifiedAt = new Date(now).toISOString();
  const known = lawState.get(law.key);
  if (known?.versionId === inForceId && known.verifiedAt !== null) {
    lawState.set(law.key, { ...known, verifiedAt, documents: known.documents.map((document) => ({ ...document, _catalogueReviewedAt: verifiedAt })) });
    return;
  }
  if (law.evidenceScope === INVENTORY_DEFINITION_SCOPE && known?.versionId !== inForceId) {
    // Both metadata lookups agree that the old edition is no longer current.
    // Keep that decision even if the body fails, but retry the new body later.
    lawState.set(law.key, { versionId: inForceId, verifiedAt: null, documents: [] });
  }
  const xml = await fetchFromFeed(fetchImpl, `${inForceId}/blob-xml`, "xml");
  const sections = parseLawSections(xml);
  if (sections.length < law.minimumSections) throw new Error("law text looks incomplete");
  const version = {
    id: inForceId,
    mark: publicationMark(xml),
    validFrom: estonianDate(act.aktiParameetrid.kehtivuseAlgus),
    validUntil: act.aktiParameetrid.kehtivuseLopp ? estonianDate(act.aktiParameetrid.kehtivuseLopp) : "",
    verifiedAt,
  };
  lawState.set(law.key, {
    versionId: inForceId,
    verifiedAt,
    validUntil: act.aktiParameetrid.kehtivuseLopp ? Date.parse(act.aktiParameetrid.kehtivuseLopp) : Infinity,
    documents: lawSectionDocuments(law, sections, version),
  });
}

export function refreshForestLaws(options = {}) {
  if (!pendingForestLawRefresh) {
    pendingForestLawRefresh = refreshForestLawChecks(options).finally(() => {
      pendingForestLawRefresh = undefined;
      pendingForestActCheck = undefined;
    });
  }
  return pendingForestLawRefresh;
}

async function refreshForestLawChecks({ fetchImpl = fetch, now = Date.now() } = {}) {
  const checks = FOREST_LAWS.map((law) => {
    const check = checkLaw(law, { fetchImpl, now });
    if (law.key === "metsaseadus") pendingForestActCheck = check;
    return check;
  });
  const outcomes = await Promise.allSettled(checks);
  outcomes.forEach((outcome, index) => {
    if (outcome.status === "rejected") {
      console.warn(JSON.stringify({ event: "forest-law-check-failed", law: FOREST_LAWS[index].key, message: String(outcome.reason?.message || "").slice(0, 120) }));
    }
  });
  return outcomes.every((outcome) => outcome.status === "fulfilled");
}

function usable(state, now) {
  return Boolean(state) && now - Date.parse(state.verifiedAt) <= MAX_VERIFICATION_AGE_MS && now < state.validUntil;
}

export function currentForestLawDocuments({ now = Date.now() } = {}) {
  return FOREST_LAWS.flatMap((law) => {
    const state = lawState.get(law.key);
    return usable(state, now) ? state.documents : [];
  });
}

// A law witness used outside the named legal shortcuts still has to be the
// exact section registered by today's in-force feed, not a cached heading.
export function currentForestLawSectionMatches(document, { now = Date.now() } = {}) {
  if (document?._lawSection !== true || !document._lawVersionId) return false;
  for (const state of lawState.values()) {
    if (state.versionId !== document._lawVersionId || !usable(state, now)) continue;
    if (state.documents.some((candidate) => candidate.id === document.id
      && candidate.url === document.url && candidate.content === document.content
      && candidate.evidenceScope === document.evidenceScope)) return true;
  }
  return false;
}

// Join the already-running check, not the network. The request keeps its
// own wait budget and can leave without canceling the shared startup work.
export function waitForPendingForestLaw(query, { timeoutMs, signal } = {}) {
  if (!pendingForestActCheck || signal?.aborted || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return false;
  const intent = analyzeQueryIntent(query);
  if (intent.intent !== "definition" || !["clearcut", "forest"].includes(intent.topic)
    || !supportsIntentConcept(intent) || isStatisticalContext(query)) return false;
  const anchor = intent.topic === "clearcut" ? "para29" : "para3";
  const ready = () => {
    const state = lawState.get("metsaseadus");
    return usable(state, Date.now()) && Boolean(lawSectionByAnchor(state.documents, anchor));
  };
  if (ready()) return false;
  const timer = new AbortController();
  const waitSignal = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal;
  return Promise.race([
    pendingForestActCheck.then(ready, () => false),
    delay(timeoutMs, false, { signal: waitSignal }).catch(() => false),
  ]).finally(() => timer.abort());
}

function plainWord(value) {
  return String(value || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("et");
}

const GENERIC_TERM_WORDS = new Set(["mets", "metsa", "metsad", "raie", "raied", "seadus", "eeskiri", "metsamaa", "puit", "puud"]);
const LAW_QUERY_CONTEXT_WORDS = new Set(["seaduse", "seaduses", "metsaseaduse", "jargi", "mottes", "oiguslik", "definitsiooni", "moiste"]);
const REVIEWED_FORMS_BY_ROOT = new Map(
  Object.entries(REVIEWED_QUERY_WORD_FORMS)
    .map(([root, forms]) => [plainWord(root), new Set(forms.map(plainWord))]),
);

function stemOf(word) {
  const normalized = plainWord(word);
  return normalized.length < 7 ? normalized : normalized.slice(0, -2);
}

function termPattern(word) {
  const normalized = plainWord(word);
  const forms = REVIEWED_FORMS_BY_ROOT.get(normalized);
  const alternatives = forms
    ? [...forms].sort((left, right) => right.length - left.length).map(escapePattern)
    : [`${escapePattern(stemOf(normalized))}\\p{L}*`];
  return `(?:${alternatives.join("|")})`;
}

function escapePattern(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function termMatches(words, text) {
  const tokens = plainWord(text).match(/\p{L}+/gu) || [];
  return words.every((word) => {
    const forms = REVIEWED_FORMS_BY_ROOT.get(plainWord(word));
    if (forms) return tokens.some((token) => forms.has(token));
    const stem = stemOf(word);
    return tokens.some((token) => token.startsWith(stem));
  });
}

function definitionPattern(words) {
  const orders = words.length === 2 ? [words, [...words].reverse()] : [words];
  const phrases = orders.map((order) => order.map(termPattern).join(" (?:on )?"));
  const phrase = `(?:${phrases.join("|")})`;
  const nonDefinition = "(?:lubatud|lubatav\\p{L}*|keelatud|keelatuks|lubatuks|esitat\\p{L}*|tehtud|toimunud|vajalik\\p{L}*|kohustuslik\\p{L}*|voimalik\\p{L}*)";
  const copula = `(?:^|[.;:] )${phrase} (?:on|tahendab|tahistab)\\s+(?!${nonDefinition}\\b)`;
  const classified = `\\bloetakse\\s+${phrase}(?!\\s+${nonDefinition}\\b)`;
  const clearcutActivity = words.length === 1 && plainWord(words[0]) === "lageraie"
    ? `(?:^|[.;:] )${termPattern("lageraie")} korral raiutakse\\b`
    : "";
  // A law also defines inside a numbered list ("4) trassiraie, mille hulka
  // kuulub …", "6) kujundusraie, mida tehakse …"), by naming the term in
  // brackets after what it is ("… kasutamise võimaldamiseks (harvendusraie)"),
  // or of a stand ("Puistu täius on …"). "7) kuuski, mille koor …" is a list
  // of trees, not a definition.
  const listed = `(?:^|[;:] |\\d\\) )${phrase}, (?:mille hulka|mida tehakse)\\b`;
  const bracketed = `\\(${phrase}\\)`;
  const ofStand = `(?:^|[.;:] )(?:puistu|metsa) ${phrase} on\\s+(?!${nonDefinition}\\b)`;
  return new RegExp(`${copula}|${classified}|${listed}|${bracketed}|${ofStand}${clearcutActivity ? `|${clearcutActivity}` : ""}`, "u");
}

function isStatisticalContext(query) {
  return /\b(?:smi|fao|fra|statistik\w*|statistil\w*)\b/iu.test(String(query || ""));
}

export function askedLawTerm(query) {
  const intent = analyzeQueryIntent(query);
  if (intent.hasDistinctDefinitionClauses) return null;
  const text = stripAnswerStyleHints(plainWord(query).replace(/[?!.,:;]+/gu, " ").replace(/\s+/gu, " "));
  if (["definition", "criteria"].includes(intent.intent)
    && ["forest", "clearcut"].includes(intent.topic)
    && !isStatisticalContext(query)) {
    if (intent.topic === "clearcut" && supportsIntentConcept(intent)) return ["lageraie"];
    const relevant = intent.terms
      .map(plainWord)
      .filter((word) => !LAW_QUERY_CONTEXT_WORDS.has(word));
    // "mis on täius metsas" asks about täius; "metsas" only says where.
    if (relevant.length && relevant.every((word) => ["mets", "metsamaa", "lageraie"].includes(word))) return relevant;
  }
  const asked = (intent.intent === "definition" && namedDefinitionSubject(text))
    || text.match(/^mis on (\p{L}+(?: \p{L}+)?)$/u)?.[1]
    || text.match(/^mida tahendab (\p{L}+(?: \p{L}+)?)$/u)?.[1]
    || text.match(/^(\p{L}+(?: \p{L}+)?) (?:(?:mis|mida) see tahendab|mida tahendab|mis (?:see )?on)$/u)?.[1]
    || text.match(/^(\p{L}+(?: \p{L}+)?) (?:moiste|tahendus|definitsioon)$/u)?.[1]
    || text.match(/^(\p{L}+)$/u)?.[1];
  if (!asked) return null;
  // "mis on täius metsas": the place word only says where the term is used.
  const words = asked.split(" ").filter((word, index, all) => !(index === all.length - 1 && all.length > 1 && /^metsa(?:s|st|des)?$/u.test(word)));
  if (words.every((word) => GENERIC_TERM_WORDS.has(word)) || !words.some((word) => word.length >= 5)) return null;
  return words;
}

function lawSectionByAnchor(documents, anchor) {
  return documents.find((document) => document?._lawSection
    && new RegExp(`#${anchor}(?:$|[?#])`, "u").test(String(document.url || ""))
    && /metsaseadus/iu.test(String(document.title || "")));
}

function sectionSubsections(value) {
  const content = String(value || "");
  const markers = [...content.matchAll(/\((\d+)\)\s*/gu)];
  return new Map(markers.map((marker, index) => [
    marker[1],
    content.slice(marker.index, markers[index + 1]?.index ?? content.length).trim(),
  ]));
}

function focusSection(document, content, words, includeDefinition) {
  if (!document || content.length < MINIMUM_SECTION_LENGTH || !termMatches(words, content)) return null;
  const definition = definitionPattern(words).test(plainWord(content.replace(/^\(\d+[^)]*\)\s*/u, "")))
    ? content.replace(/^\(\d+[^)]*\)\s*/u, "").trim()
    : "";
  return {
    ...document,
    content,
    _focusedLawTerm: words.join(" "),
    _lawDefinition: includeDefinition ? definition : "",
  };
}

function focusedClearcutSection(documents, subsectionNumber) {
  const section = lawSectionByAnchor(documents, "para29");
  if (!section) return null;
  const content = sectionSubsections(section.content).get(String(subsectionNumber)) || "";
  if (!termMatches(["lageraie"], content)) return null;
  if (subsectionNumber === 1
    && !definitionPattern(["lageraie"]).test(plainWord(content.replace(/^\(\d+[^)]*\)\s*/u, "")))) return null;
  return focusSection(section, content, ["lageraie"], subsectionNumber === 1);
}

const SHELTERWOOD_FORMS = /^turberaie(?:ks|l|le|lt|s|se|st|ga|ta|na|ni|t|te|d)?$/u;
const SHELTERWOOD_ACTIVITY = [
  /^Turberaie jaguneb [^.]+\./iu,
  /^Aegjärkse raie korral raiutakse [^.]+\./iu,
  /^Häilraie korral raiutakse [^.]+\./iu,
  /^Veerraie korral raiutakse [^.]+\./iu,
];

// Only clearcut's activity and exceptions in § 29(1), and the named
// shelterwood variants and their activities in § 30(1–4), answer this
// comparison. Permission rules in later subsections do not describe it.
export function currentLawActivityDescription(topic, visibleEvidenceDocuments, { now = Date.now() } = {}) {
  const form = plainWord(topic).trim();
  const clearcut = REVIEWED_FORMS_BY_ROOT.get("lageraie").has(form);
  if (!clearcut && !SHELTERWOOD_FORMS.test(form)) return null;

  const state = lawState.get("metsaseadus");
  if (!usable(state, now)) return null;
  const current = lawSectionByAnchor(state.documents, clearcut ? "para29" : "para30");
  if (!current) return null;
  const candidate = visibleEvidenceDocuments.find((document) => document.id === current.id
    && document.url === current.url && document._lawSection && document._lawVersionId === state.versionId
    && document.sourceTier === "official" && sourceCanSupportPublicCitation(document, { now }).eligible);
  if (!candidate) return null;

  const permitted = projectSourceCopy(candidate, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS });
  if (!permitted.permitted || !permitted.fields.content) return null;
  const paragraphs = sectionSubsections(current.content);
  const paragraph = (number) => (paragraphs.get(String(number)) || "").replace(/^\(\d+\)\s*/u, "");
  const spans = clearcut
    ? [/^Lageraie korral raiutakse [\s\S]+\.$/iu.exec(paragraph(1))?.[0]]
    : SHELTERWOOD_ACTIVITY.map((activity, index) => activity.exec(paragraph(index + 1))?.[0]);
  // Verify the exact text against the allowed visible copy, not just its ID
  // and nominal version. The feed supplies scope, never extra visible text.
  const visibleBody = permitted.fields.content.normalize("NFKC");
  const isVisible = (span) => span && visibleBody.includes(span.normalize("NFKC"));
  // The classification plus one explicitly named subtype can stand alone
  // when the later descriptions do not fit. Clearcut keeps its exceptions.
  const minimumSpans = clearcut ? spans : spans.slice(0, 2);
  if (!minimumSpans.every(isVisible)) return null;
  const minimumText = minimumSpans.join(" ");
  const text = spans.every(isVisible) ? spans.join(" ") : minimumText;
  return { text, minimumText, sourceId: candidate.id, sourceUrl: candidate.url };
}

function visibleFellingLawSection(documents, now, anchor = "para28") {
  const state = lawState.get("metsaseadus");
  if (!usable(state, now)) return null;
  const current = lawSectionByAnchor(state.documents, anchor);
  if (!current) return null;
  const candidate = documents.find((document) => document.id === current.id
    && document.url === current.url && document._lawSection && document._lawVersionId === state.versionId
    && document.sourceTier === "official" && sourceCanSupportPublicCitation(document, { now }).eligible);
  if (!candidate) return null;

  const permitted = projectSourceCopy(candidate, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS });
  if (!permitted.permitted || !permitted.fields.content) return null;
  const visibleBody = permitted.fields.content.normalize("NFKC");
  const paragraphs = sectionSubsections(current.content);
  return {
    paragraph: (number) => (paragraphs.get(String(number)) || "").replace(/^\(\d+\)\s*/u, ""),
    description(text, witnessSpans) {
      if (!witnessSpans.every((span) => span && visibleBody.includes(span.normalize("NFKC")))) return null;
      return { text, minimumText: text, witnessSpans, sourceId: candidate.id, sourceUrl: candidate.url };
    },
  };
}

function fellingPurposeDescription(type, section) {
  if (!section) return null;
  const renewal = type === "uuendusraie";
  const lighting = type === "valgustusraie";
  const purpose = section.paragraph(renewal ? 6 : 7);
  const witnessSpans = renewal
    ? [/^Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist\./iu.exec(purpose)?.[0]]
    : [
      /^Hooldusraiet tehakse(?=:)/iu.exec(purpose)?.[0],
      lighting
        ? /(?:^|[:;]\s*)1\)\s*([^;.]+\(valgustusraie\))(?=;|\.|$)/iu.exec(purpose)?.[1]
        : /(?:^|;\s*)2\)\s*([^;.]+\(harvendusraie\))(?=;|\.|$)/iu.exec(purpose)?.[1],
    ];
  const text = renewal ? witnessSpans[0] : `${witnessSpans.join(" ")}.`;
  return section.description(text, witnessSpans);
}

// The purpose is distinct from the classification and permission rules.
// The thinning point needs both the shared opening and the numbered item.
export function currentLawPurposeDescription(topic, visibleEvidenceDocuments = [], { now = Date.now() } = {}) {
  const form = plainWord(topic).trim();
  const prefix = form.startsWith("uuendus") ? "uuendus"
    : form.startsWith("valgustus") ? "valgustus" : form.startsWith("harvendus") ? "harvendus" : "";
  if (!prefix || !REVIEWED_FORMS_BY_ROOT.get("raie")?.has(form.slice(prefix.length))) return null;
  return fellingPurposeDescription(`${prefix}raie`, visibleFellingLawSection(visibleEvidenceDocuments, now));
}

const MAINTENANCE_FELLING_ITEM = /^2\) hooldusraie, mille hulka kuuluvad valgustusraie(?: kuni \d{1,3}-sentimeetrilise keskmise rinnasdiameetriga puistus)?, harvendusraie(?: \d{1,3}-sentimeetrilise ja suurema keskmise rinnasdiameetriga puistus)? (?:ja|ning) sanitaarraie\.?$/iu;

// The category in § 28(4) is affirmative evidence of inclusion. The
// coordinated word "lage-" is "lageraie", and the other subtype makes clear
// the two terms are not interchangeable. Never infer a category from a
// nearby term or infer equivalence from a shared purpose.
export function currentLawFellingTypeComparisonClaims(subjects, visibleEvidenceDocuments, { now = Date.now() } = {}) {
  const clearcut = subjects.includes("lageraie");
  const renewal = subjects.includes("uuendusraie");
  const lighting = subjects.includes("valgustusraie");
  const thinning = subjects.includes("harvendusraie");
  const section = visibleFellingLawSection(visibleEvidenceDocuments, now);
  const classification = section?.paragraph(4) || "";
  const claims = [];
  const add = (kind, description) => {
    if (description) claims.push({ kind, ...description });
  };
  const renewalKinds = /^Lubatud on järgmised raied:\s+1\)\s+(uuendusraie, mille hulka kuuluvad lage- ja turberaie)(?:;|\.|$)/iu.exec(classification)?.[1];
  const family = clearcut && section?.description(
    "Uuendusraie on lageraiest laiem mõiste: selle alla kuuluvad nii lageraie kui ka turberaie.",
    [renewalKinds],
  );
  add("renewal-family", family);
  if (clearcut && !family) add("clearcut-activity", currentLawActivityDescription("lageraie", visibleEvidenceDocuments, { now }));
  if (renewal || (family && thinning)) add("renewal-purpose", fellingPurposeDescription("uuendusraie", section));
  if (lighting && thinning) {
    const maintenanceItem = classification.split(";", 2)[1]?.trim() || "";
    const limits = /valgustusraie (kuni \d{1,3}-sentimeetrilise keskmise rinnasdiameetriga puistus), harvendusraie (\d{1,3}-sentimeetrilise ja suurema keskmise rinnasdiameetriga puistus)/iu.exec(maintenanceItem);
    if (MAINTENANCE_FELLING_ITEM.test(maintenanceItem) && limits) {
      add("maintenance-boundary", section.description(
        `Valgustusraie on hooldusraie ${limits[1]}; harvendusraie on hooldusraie ${limits[2]}.`,
        [maintenanceItem],
      ));
    }
  }
  if (lighting) {
    const maintenanceItem = classification.split(";", 2)[1]?.trim() || "";
    if (MAINTENANCE_FELLING_ITEM.test(maintenanceItem)) {
      add("lighting-family", section.description("Valgustusraie on hooldusraie.", [maintenanceItem]));
    }
    add("lighting-purpose", fellingPurposeDescription("valgustusraie", section));
  }
  if (thinning) {
    // Keep the entire numbered item, including its scope qualifiers, as the
    // witness. A mention in the neighboring items cannot prove membership.
    const maintenanceItem = classification.split(";", 2)[1]?.trim() || "";
    if (MAINTENANCE_FELLING_ITEM.test(maintenanceItem)) {
      add("thinning-family", section.description("Harvendusraie on hooldusraie.", [maintenanceItem]));
    }
    add("thinning-purpose", fellingPurposeDescription("harvendusraie", section));
  }
  return claims;
}

function regenerationConditionSpans(paragraph) {
  return {
    opening: /^Turberaie tegemisel(?=:)/iu.exec(paragraph)?.[0],
    interval: /^Turberaie tegemisel:\s*1\)\s*(peab raiejärkude vahe olema vähemalt viis aastat, mille hulka ei loeta raieaastaid)(?=;|\.|$)/iu.exec(paragraph)?.[1],
    condition: /(?:^|;\s*)2\)\s*(võib järgmise raiejärgu teha siis, kui raielangil on metsakasvukohatüübile sobiva liigi puid käesoleva paragrahvi lõike 7 alusel kehtestatud mõõtmetega ja koguses)(?=;|\.|$)/iu.exec(paragraph)?.[1],
  };
}

// § 30 gives a condition for another cut; it does not establish how fast or
// successfully the forest will regenerate. Each claim needs the complete
// relevant spans from the same current and publisher-permitted section.
export function currentLawRegenerationClaims(visibleEvidenceDocuments = [], { now = Date.now() } = {}) {
  const rule = visibleFellingLawSection(visibleEvidenceDocuments, now, "para30");
  if (!rule) return [];
  const { opening, interval, condition } = regenerationConditionSpans(rule.paragraph(6));
  const nextStage = rule.description(
    "Üks turberaie järgmise raiejärgu tingimus on, et raielangil peab olema kasvukohale sobivaid puid nõutud mõõtmetega ja koguses.",
    [opening, condition],
  );
  const timing = rule.description(
    "Turberaie raiejärkude vahele peab jääma vähemalt viis aastat, raieaastaid arvestamata.",
    [opening, interval],
  );
  if (!nextStage && !timing) return [];

  const renewal = visibleFellingLawSection(visibleEvidenceDocuments, now);
  const family = /^Lubatud on järgmised raied:\s+1\)\s+(uuendusraie, mille hulka kuuluvad lage- ja turberaie)(?:;|\.|$)/iu.exec(renewal?.paragraph(4) || "")?.[1];
  const purpose = /^Uuendusraiet tehakse, et võimaldada metsa uuendamist või uuenemist\./iu.exec(renewal?.paragraph(6) || "")?.[0];
  const renewalPurpose = renewal?.description(
    "Turberaie on uuendusraie, mille eesmärk on võimaldada metsa uuendamist või uuenemist.",
    [family, purpose],
  );
  return [
    ...(renewalPurpose && nextStage ? [{ kind: "regeneration-purpose", ...renewalPurpose }] : []),
    ...(timing ? [{ kind: "regeneration-interval", ...timing }] : []),
    ...(nextStage ? [{ kind: "regeneration-condition", ...nextStage }] : []),
  ];
}

// This only compares public excerpt bytes with the current law. The caller
// must separately require the publisher-permission proof for that citation.
export function currentLawRegenerationExcerptMatches(source, { now = Date.now(), requireCondition = true } = {}) {
  const state = lawState.get("metsaseadus");
  if (!usable(state, now)) return false;
  const current = lawSectionByAnchor(state.documents, "para30");
  if (!current || source?.id !== current.id || source.url !== current.url) return false;
  const paragraph = (sectionSubsections(current.content).get("6") || "").replace(/^\(\d+\)\s*/u, "");
  const { opening, condition, interval } = regenerationConditionSpans(paragraph);
  const excerpt = String(source.evidenceExcerpt || "").normalize("NFKC");
  const has = (span) => span && excerpt.includes(span.normalize("NFKC"));
  return Boolean(has(opening) && (has(condition) || (!requireCondition && has(interval))));
}

function focusedForestSection(documents, words, intent) {
  const section = lawSectionByAnchor(documents, "para3");
  if (!section) return null;
  const paragraphs = sectionSubsections(section.content);
  const landDefinition = intent === "definition" && words.length === 1 && words[0] === "metsamaa";
  const selected = intent === "criteria"
    ? ["1", "2", "3"].map((number) => paragraphs.get(number)).filter(Boolean)
    : [paragraphs.get(landDefinition ? "2" : "1")].filter(Boolean);
  if (selected.length < (intent === "criteria" ? 3 : 1)
    || !definitionPattern(words).test(plainWord(selected[0].replace(/^\(\d+[^)]*\)\s*/u, "")))) return null;
  return focusSection(section, selected.join(" "), words, intent === "definition");
}

function focusedAuthoritySection(documents, subjectTerms) {
  const words = subjectTerms.map((term) => String(term || "").trim()).filter(Boolean);
  if (!words.length) return null;
  const matches = new Map();
  for (const document of documents) {
    if (!document?._lawSection
      || document.organization !== "Riigi Teataja"
      || !/^Metsaseadus\b/u.test(String(document.title || ""))) continue;
    let url;
    try {
      url = new URL(document.url);
    } catch {
      continue;
    }
    if (url.protocol !== "https:"
      || !["riigiteataja.ee", "www.riigiteataja.ee"].includes(url.hostname)
      || url.pathname !== "/akt/MS"
      || !/^#para[\p{L}\p{N}]+$/u.test(url.hash)) continue;
    for (const rawStatement of String(document.content || "").split(/(?<=[.!?])\s+/u)) {
      const statement = rawStatement.trim();
      const normalized = plainWord(statement);
      if (!statement
        || !/\bkehtest(?:ab|avad)\b/u.test(normalized)
        || !termMatches(words, statement)) continue;
      matches.set(`${url.href}\n${normalized}`, { document, statement });
    }
  }
  if (matches.size !== 1) return null;
  const { document, statement } = matches.values().next().value;
  return focusSection(document, statement, words, false);
}

function capitalized(text) {
  return text ? text[0].toLocaleUpperCase("et") + text.slice(1) : text;
}

// A definition inside a list sentence is only the asked item, in the law's own
// words: "Kujundusraie, mida tehakse …" out of "Lubatud on järgmised raied: 1)
// uuendusraie, …; 6) kujundusraie, mida tehakse …", and "Hooldusraiet tehakse
// metsa väärtuse tõstmiseks, … (harvendusraie)." out of the hooldusraie list.
// Accent removal keeps each letter in place, so positions found in the plain
// text are the same in the original.
function definitionClause(sentence, words) {
  const plain = plainWord(sentence);
  if (plain.length !== sentence.length) return sentence;
  const phrase = `(?:${words.map(termPattern).join(" ")})`;
  const items = [...plain.matchAll(/(?:^|\s)\d+\)\s([^;]*)/gu)];
  for (const item of items) {
    const start = item.index + item[0].length - item[1].length;
    const text = sentence.slice(start, start + item[1].length).replace(/[.;]\s*$/u, "");
    if (new RegExp(`^${phrase}, (?:mille hulka|mida tehakse)\\b`, "u").test(item[1])) {
      return `${capitalized(text)}.`;
    }
    if (new RegExp(`\\(${phrase}\\)`, "u").test(item[1])) {
      const lead = sentence.slice(0, items[0].index).replace(/[:\s]+$/u, "");
      const upToTerm = text.replace(/\).*$/u, ")");
      return lead ? `${lead} ${upToTerm}.` : `${capitalized(upToTerm)}.`;
    }
  }
  return sentence;
}

export function focusedLawSection(query, documents = []) {
  const intent = analyzeQueryIntent(query);
  if (intent.authoritySubjectTerms.length) {
    return focusedAuthoritySection(documents, intent.authoritySubjectTerms);
  }
  const supportsSpecializedConcept = supportsIntentConcept(intent);
  if (intent.topic === "clearcut") {
    if (intent.intent === "conditions") {
      return supportsSpecializedConcept ? focusedClearcutSection(documents, 4) : null;
    }
    if (supportsSpecializedConcept
      && (intent.intent === "definition" || intent.intent === "criteria")) {
      return focusedClearcutSection(documents, 1);
    }
  }
  if (intent.topic === "forest" && !isStatisticalContext(query)
    && (intent.intent === "definition" || intent.intent === "criteria")) {
    const words = askedLawTerm(query);
    if (!words) return null;
    if (supportsSpecializedConcept && words.length === 1 && ["mets", "metsamaa"].includes(words[0])) {
      return focusedForestSection(documents, words, intent.intent);
    }
  }
  const words = askedLawTerm(query);
  if (!words) return null;
  const mentions = (text) => termMatches(words, text);
  const defines = (text) => definitionPattern(words).test(plainWord(text));
  const beginsWithAskedTerm = (text) => {
    const normalized = plainWord(text).replace(/^\(\d+[^)]*\)\s*/u, "");
    return words.some((word) => new RegExp(`^(?:${termPattern(word)})\\b`, "u").test(normalized));
  };
  const ranked = [];
  for (const document of documents) {
    if (!document?._lawSection || document.evidenceScope === INVENTORY_DEFINITION_SCOPE) continue;
    const sentences = String(document.content || "").split(/(?<=[.;:])\s+(?=\(?\d*[¹²³⁴⁵⁶⁷⁸⁹]*\)?\s*\p{Lu}|\(\d)/u);
    const matching = sentences.filter((sentence) => mentions(sentence));
    if (!matching.length) continue;
    const defining = matching.filter((sentence) => defines(sentence.replace(/^\(\d+[^)]*\)\s*/u, "")));
    const opening = matching.filter(beginsWithAskedTerm);
    const inHeading = mentions(document.summary);
    const score = (defining.length ? 4 : 0) + (inHeading ? 2 : 0) + (opening.length ? 1 : 0);
    if (!score) continue;
    const lead = [...new Set([...defining, ...opening, ...matching])].slice(0, 5);
    ranked.push({ document, score, content: lead.join(" "), definition: defining[0] });
  }
  const best = ranked.sort((left, right) => right.score - left.score)[0];
  if (!best || best.content.length < MINIMUM_SECTION_LENGTH) return null;
  return {
    ...best.document,
    content: best.content,
    _focusedLawTerm: words.join(" "),
    _lawDefinition: best.definition ? definitionClause(best.definition.replace(/^\(\d+[^)]*\)\s*/u, "").trim(), words) : "",
  };
}
const LAW_TOPIC_UNIT_WORDS = new Set(["ha", "hektar", "aasta", "protsent", "osakaal", "pindala", "ruutmeeter", "kuupmeeter", "tihumeeter"]);
const LAW_TOPIC_OWNER_WORDS = new Set(["eramets", "eraomanik", "eraomand", "eramaa", "riigimaa", "riigimets"]);
const LAW_TOPIC_STATISTIC_PATTERN = /\b(?:19|20)\d{2}\b|protsent|osakaal|\bkui\s+(?:palju|suur\p{L}*)\s+(?:on\s+)?eesti\b/u;
function topicExcludedWord(word, roots) {
  return [...roots].some((root) => word === root || (root.length > 2 && word.startsWith(root)));
}

function topicalBodyMatches(word, text) {
  if (termMatches([word], text)) return true;
  const forms = REVIEWED_FORMS_BY_ROOT.get(plainWord(word));
  const alternatives = forms
    ? [...forms].map(escapePattern)
    : [escapePattern(stemOf(word))];
  return new RegExp(`(?:^|[^\\p{L}])\\p{L}{0,12}(?:${alternatives.join("|")})`, "u")
    .test(plainWord(text));
}

export function topicalLawSection(query, documents = []) {
  const intent = analyzeQueryIntent(query);

  if (askedLawTerm(query)
    || isStatisticalContext(query)
    || LAW_TOPIC_STATISTIC_PATTERN.test(plainWord(query))) return null;
  const words = [...new Set(intent.terms.map(plainWord).filter((word) => (
    word.length >= 5
    && !LAW_QUERY_CONTEXT_WORDS.has(word)
    && !GENERIC_TERM_WORDS.has(word)
    && !topicExcludedWord(word, LAW_TOPIC_UNIT_WORDS)
    && !topicExcludedWord(word, LAW_TOPIC_OWNER_WORDS)
    && !/^\d+$/u.test(word)
  )))];
  if (words.length < 2) return null;

  const sections = [];
  const seen = new Set();
  let lawCount = 0;
  for (const document of documents) {
    if (!document?._lawSection || document.evidenceScope === INVENTORY_DEFINITION_SCOPE) continue;
    if (lawCount++ >= 512) break;
    const key = String(document.id || document.url || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    sections.push(document);
  }
  if (!sections.length) return null;

  const headingFrequency = new Map(words.map((word) => [
    word,
    sections.filter((document) => termMatches([word], document.summary || document.title || "")).length,
  ]));
  const rareWords = words.filter((word) => {
    const frequency = headingFrequency.get(word);
    return frequency >= 1 && frequency <= 2;
  });
  if (!rareWords.length) return null;

  const candidates = [];
  for (const document of sections) {
    const heading = document.summary || document.title || "";
    const topics = rareWords.filter((word) => termMatches([word], heading));
    if (!topics.length) continue;
    const body = String(document.content || "").slice(0, 12_000);
    const otherWords = words.filter((word) => !topics.includes(word) && topicalBodyMatches(word, body));
    const remainingWords = words.filter((word) => !topics.includes(word));
    if (!otherWords.length || (remainingWords.length >= 3 && otherWords.length < 2)) continue;
    let content = String(document.content || "");
    if (content.length > 2_500) {
      const statements = content.slice(0, 12_000)
        .split(/(?<=[.;:])\s+(?=\(?\d*[¹²³⁴⁵⁶⁷⁸⁹]*\)?\s*\p{Lu}|\(\d)/u);
      content = statements
        .filter((statement) => words.some((word) => topicalBodyMatches(word, statement)))
        .slice(0, 6)
        .join(" ");
      if (content.length < MINIMUM_SECTION_LENGTH) continue;
    }
    candidates.push({ document, content, score: topics.length * 10 + otherWords.length });
  }
  candidates.sort((left, right) => right.score - left.score);
  const [best, next] = candidates;
  if (!best || (next && next.score === best.score)) return null;
  return { ...best.document, content: best.content, _focusedLawTopic: true };
}

// A tree is named in many forms ("kuuse", "kuusk", "Harilik kuusk", "männikus",
// "mändi", "kase", "Aru- ja sookask"); a stem alone does not reach them.
const LAW_TREE_FORMS = [
  /^(?:mand|manni\p{L}*|mandi|mande|mannik\p{L}*)$/u,
  /^(?:kuusk|kuuse\p{L}*|kuuske|kuuski|kuusik\p{L}*)$/u,
  /^(?:\p{L}*kask|kase\p{L}*|kaske|kaski|kaasik\p{L}*)$/u,
  /^(?:haab|haava\p{L}*|haabu|haavik\p{L}*)$/u,
  /^(?:\p{L}*lepp|\p{L}*lepa|\p{L}*leppa|lepik\p{L}*)$/u,
];
const LAW_NUMBER_QUESTION_WORDS = new Set(["mitu", "mitme", "palju", "kuidas", "milline", "millised", "tuleb", "peab", "tohib", "jatma", "jatta", "jaetakse", "voib"]);
const LAW_NUMBER_SECTION_LIMIT = 8;
// Asks for an amount, a time span or an age; "raievanus" is itself an age.
const LAW_NUMBER_QUESTION = /^palju\b|\b(?:kui\s+(?:suur|lai|korge|pikk|palju|vana|kaua|sugav)\w*|mitu|mitme|\w*vanus\w*)\b/u;
// The rare word must be a forest word: "eelmisel" or "kiiresti" are rare in the
// laws too, but they do not name what the law counts.
const LAW_NUMBER_FOREST_WORD = /raie|puu|pui|puist|lank|langi|tais|seemne|sailik|istut|taim|uuend|pinnas|jark/u;
// A quantity, not a list marker "1)" or a reference "§ 15": a value with a unit,
// a range, or a cell of a table.
const LAW_QUANTITY = /\d+(?:[,.]\d+)?\s*(?:[–-]\s*\d+(?:[,.]\d+)?|%|\||(?:tihumeet|kuupmeet|hektar|ha\b|sentimeet|cm\b|meet|m\b|aasta|paev|kuu|nadal|protsen|puud|puid|taime|eurot))/u;

function lawWordMatches(word, text) {
  const tree = LAW_TREE_FORMS.find((pattern) => pattern.test(word));
  if (tree) return (plainWord(text).match(/\p{L}+/gu) || []).some((token) => tree.test(token));
  return topicalBodyMatches(word, text);
}

// The law states counts and ages ("20–70 seemnepuud", "viis tihumeetrit", the
// raievanus table) in a section whose heading may not name them. When the two
// pickers above find nothing, this one finds the statements that carry the
// question's rarest law word together with a number. A word found in more
// than a few sections is not specific enough to pick one.
export function lawNumberSections(query, documents = []) {
  if (askedLawTerm(query)
    || isStatisticalContext(query)
    || LAW_TOPIC_STATISTIC_PATTERN.test(plainWord(query))
    || !LAW_NUMBER_QUESTION.test(plainWord(query))) return [];
  const intent = analyzeQueryIntent(query);
  const words = [...new Set(intent.terms.map(plainWord).filter((word) => (
    word.length >= 4
    && !LAW_QUERY_CONTEXT_WORDS.has(word)
    && !LAW_NUMBER_QUESTION_WORDS.has(word)
    && !GENERIC_TERM_WORDS.has(word)
    && !topicExcludedWord(word, LAW_TOPIC_UNIT_WORDS)
    && !topicExcludedWord(word, LAW_TOPIC_OWNER_WORDS)
    && !/^\d+$/u.test(word)
  )))];
  // The same section can come twice, once cut to a short copy; keep the fullest.
  const byKey = new Map();
  let lawCount = 0;
  for (const document of documents) {
    if (!document?._lawSection || document.evidenceScope === INVENTORY_DEFINITION_SCOPE) continue;
    if (lawCount++ >= 512) break;
    const key = String(document.id || document.url || "");
    if (!key) continue;
    const kept = byKey.get(key);
    if (!kept || String(document.content || "").length > String(kept.content || "").length) byKey.set(key, document);
  }
  const sections = [...byKey.values()];
  const anchors = words.filter((word) => LAW_NUMBER_FOREST_WORD.test(word)
    && !LAW_TREE_FORMS.some((pattern) => pattern.test(word)))
    .filter((word) => {
      const count = sections.filter((document) => termMatches([word], document.content || "")).length;
      return count >= 1 && count <= LAW_NUMBER_SECTION_LIMIT;
    });
  if (!anchors.length) return [];

  const candidates = [];
  for (const document of sections) {
    // Whole subsections: a table ("Harilik kuusk | 60 | 70 …") stays with the
    // line that says what it lists.
    const statements = String(document.content || "").slice(0, 12_000)
      .split(/\s+(?=\(\d+[¹²³⁴⁵⁶⁷⁸⁹]*\)\s)/u);
    const scored = statements.map((statement) => {
      if (!anchors.some((anchor) => termMatches([anchor], statement))) return null;
      const matched = words.filter((word) => lawWordMatches(word, statement)).length;
      const hasNumber = LAW_QUANTITY.test(spelledLawCounts(plainWord(statement)));
      return { statement, matched, hasNumber };
    }).filter(Boolean);
    const best = scored.filter((item) => item.hasNumber).sort((left, right) => right.matched - left.matched)[0];
    if (!best) continue;
    const content = scored
      .filter((item) => item.hasNumber ? item.matched >= best.matched - 1 : item.matched >= best.matched)
      .slice(0, 4)
      .map((item) => joinLawList(item.statement))
      .join(" ");
    if (content.length < MINIMUM_SECTION_LENGTH) continue;
    candidates.push({ document, content, score: best.matched });
  }
  if (!candidates.length) return [];
  const top = Math.max(...candidates.map((candidate) => candidate.score));
  const leaders = candidates.filter((candidate) => candidate.score === top);
  if (leaders.length > 2) return [];
  return leaders.map(({ document, content }) => ({ ...document, content, _focusedLawTopic: true }));
}

// A numbered list keeps its subject in the lead: "Turberaie tegemisel: 1) peab
// raiejärkude vahe olema vähemalt viis aastat; 3) ei tohi raielangi pindala
// olla suurem kui kümme hektarit". Each item read alone has no subject, so the
// model gets every item as one sentence with its lead, in the law's own words:
// "Turberaie tegemisel peab raiejärkude vahe olema vähemalt viis aastat."
// Nothing is added or dropped but the item number and the list punctuation.
const LAW_LIST_START = /:\s+(?=\d+[¹²³⁴⁵⁶⁷⁸⁹]*\)\s)/u;
export function joinLawList(statement) {
  const text = String(statement || "").replace(/^\(\d+[¹²³⁴⁵⁶⁷⁸⁹]*\)\s*/u, "").trim();
  const start = text.search(LAW_LIST_START);
  if (start < 0) return statement;
  const before = text.slice(0, start);
  const sentenceStart = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "));
  const prefix = sentenceStart < 0 ? "" : before.slice(0, sentenceStart + 1).trim();
  const lead = (sentenceStart < 0 ? before : before.slice(sentenceStart + 2)).trim();
  const listText = text.slice(start).replace(/^:\s+/u, "");
  // The list ends where a new sentence starts after a full stop.
  const end = listText.search(/\.\s+(?=\p{Lu})/u);
  const list = end < 0 ? listText : listText.slice(0, end + 1);
  const after = end < 0 ? "" : listText.slice(end + 1).trim();
  const items = list.split(/[;,]?\s+(?=\d+[¹²³⁴⁵⁶⁷⁸⁹]*\)\s)/u)
    .map((item) => item.replace(/^\d+[¹²³⁴⁵⁶⁷⁸⁹]*\)\s+/u, "").replace(/[;.,\s]+$/u, "").trim())
    .filter(Boolean);
  // "… vastab vähemalt ühele järgmistest tingimustest:" names the list itself;
  // its items do not read as one sentence with it.
  if (!lead || !items.length || /\bjärgmi\p{L}*/u.test(lead)) return statement;
  return [prefix, ...items.map((item) => `${capitalized(lead)} ${item}.`), after].filter(Boolean).join(" ");
}

const SPELLED_LAW_COUNT = /(?<!\p{L})(?:kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuue|seitse|seitsme|kaheksa|uheksa|kumme|kumne)(?=\s+(?:tihumeet|hektar|meet|aasta|paev|korda))/gu;
function spelledLawCounts(text) {
  return text.replace(SPELLED_LAW_COUNT, "0");
}

export function definesLawTerm(query, text) {
  const words = askedLawTerm(query);
  if (!words) return false;
  const intent = analyzeQueryIntent(query);
  if (intent.topic === "forest" && intent.intent === "definition"
    && supportsIntentConcept(intent) && !isStatisticalContext(query)
    && words.length === 1 && words[0] === "mets") {
    return /(?:^|[.;:]\s+)mets\s+on\s+okosusteem\b/u.test(plainWord(text));
  }
  return definitionPattern(words).test(plainWord(text));
}

export function forestLawVersionStamp({ now = Date.now() } = {}) {
  return FOREST_LAWS.map((law) => {
    const state = lawState.get(law.key);
    return usable(state, now) ? state.versionId : "none";
  }).join(",");
}

// The short reviewed summaries were written against one version. Once the feed
// names another, what they say may no longer hold, so they step aside.
export function reviewedLawSummaryIsOutdated(document) {
  if (!document?._reviewedLawVersion) return false;
  const law = FOREST_LAWS.find((item) => item.key === document._reviewedLawKey);
  const current = law ? lawState.get(law.key)?.versionId : undefined;
  return Boolean(current) && current !== document._reviewedLawVersion;
}

export function startForestLawChecks() {
  // A failed first check must not leave the laws out for a whole hour.
  const check = () => refreshForestLaws().then((complete) => {
    if (!complete) setTimeout(() => void check(), RETRY_AFTER_FAILURE_MS).unref();
  }).catch(() => undefined);
  void check();
  const timer = setInterval(() => void check(), CHECK_INTERVAL_MS);
  timer.unref();
  return timer;
}

export function resetForestLawsForTests() {
  lawState.clear();
}
