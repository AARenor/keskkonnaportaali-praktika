import { pathToFileURL } from "node:url";
import { readSearchJob } from "../src/search_jobs.js";
import { followUpRequestPayload, searchRequestPayload } from "../src/search_request.js";
import { publicSourceWitnessKey } from "../server/source-identity.mjs";
import { contextualRetrievalQuery } from "../server/retrieval_context.mjs";
import { verifiedListingWitnesses } from "./evaluation_listing_witness.mjs";

// Synthetic prompts, kept separate from the historical reviewer dataset.
export const QUALITY_CASES = [
  { id: "definition_dev", split: "development", topics: ["definition"], query: "Selgita lihtsalt, mida tähendab lageraie metsas." },
  { id: "filing_dev", split: "development", topics: ["filing"], query: "Millised on metsateatise esitamise sammud?" },
  { id: "download_dev", split: "development", topics: ["download"], query: "Kust saan metsaregistri andmed failina alla laadida?" },
  { id: "wfs_dev", split: "development", topics: ["wfs"], query: "Kuidas kasutada metsaregistri WFS ruumiandmete teenust?" },
  { id: "definition_holdout", split: "holdout", topics: ["definition"], query: "Mis tegevust nimetatakse lageraieks?" },
  { id: "filing_holdout", split: "holdout", topics: ["filing"], query: "Kuidas metsaomanik saab oma raiest teatada?" },
  { id: "download_holdout", split: "holdout", topics: ["download"], query: "Kuidas saada metsaregistri andmestik endale arvutisse?" },
  { id: "wfs_holdout", split: "holdout", topics: ["wfs"], query: "Kuidas ühendada metsaregistri WFS teenus kaarditarkvaraga?" },
  { id: "compound_holdout", split: "holdout", topics: ["definition", "filing"], query: "Mis on lageraie ja kuidas esitada selleks metsateatis?" },
  { id: "filing_followup_holdout", split: "holdout", topics: ["processing"], query: "Millised on metsateatise esitamise sammud?", followUp: "Kui kaua menetlus kestab?" },
];

// The result is a heuristic review aid, never proof that a source entails a claim.
const lower = (value) => String(value || "").normalize("NFKC").toLocaleLowerCase("et").slice(0, 20_000);
const has = (text, words) => words.some((word) => text.includes(word));
const negative = (text) => has(text, ["ei saa", "ei ole võimalik", "pole võimalik", "ei leitud", "ei ole teada", "puudub"]);
const cut = ["lageraie", "lageraieks", "lageraiet"];
const tree = ["puu", "puud", "puistu", "mets"];
const fell = ["raiu", "raiut", "raiekäigus", "maha võt", "langet"];
const notice = ["metsateat", "raieteat", "raiest teat"];
const register = ["metsaregist", "registri", "registris"];

function citedSections(result, verifiedSources) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const visible = new Set((result?.searchResults?.items || []).map(publicSourceWitnessKey).filter(Boolean));
  const sections = [
    { text: result?.answer?.intro, refs: result?.answer?.introCitations, intro: true },
    ...(Array.isArray(result?.answer?.parts) ? result.answer.parts : []).map((part) => ({ text: part?.text, refs: part?.citations, intro: false })),
  ];
  let invalidCitation = false;
  const cited = [];
  for (const section of sections) {
    if (!Array.isArray(section.refs) || section.refs.length === 0) continue;
    const valid = section.refs.every((ref) => {
      if (!Number.isInteger(ref) || ref < 1) return false;
      const source = sources.find((item) => Number(item.citation) === ref);
      const key = source && publicSourceWitnessKey(source);
      return Boolean(key && (verifiedSources ? verifiedSources.has(source) : visible.has(key)));
    });
    if (!valid) invalidCitation = true;
    else if (typeof section.text === "string" && section.text.trim()) cited.push({ ...section, text: lower(section.text) });
  }
  return { cited, invalidCitation };
}

function topicStatus(topic, sections) {
  const text = sections.map((section) => section.text).join(" ");
  const positive = sections.filter((section) => !negative(section.text)).map((section) => section.text).join(" ");
  if (topic === "definition") {
    const intro = sections.find((section) => section.intro)?.text || "";
    const first = intro.split(/[.!?]/u, 1)[0];
    const defined = !negative(first) && has(first, cut) && has(first, fell) && has(first, tree)
      && !has(first, ["lubatud", "tingimust", "võib teha"]);
    if (defined) return "pass";
    return has(positive, cut) && has(positive, fell) && has(positive, tree) ? "partial" : "fail";
  }
  if (topic === "filing") {
    const context = has(positive, notice) && has(positive, register);
    const action = has(positive, ["esita", "esitami", "täida", "vormi", "sisse log", "logi sisse"]);
    const steps = has(positive, ["logi", "sisse", "kinnistu", "vorm", "täida"]);
    if (context && action && steps) return "pass";
    return context && action ? "partial" : "fail";
  }
  if (topic === "download") {
    const context = has(positive, register) && has(positive, ["andme", "andmestik"]);
    const access = has(positive, ["alla laad", "allalaad", "laadi alla", "laadida", "failina", "faili", "allalaadimis"]);
    if (context && access) return "pass";
    return context && has(positive, ["andmeteenus", "andmete leht", "andmestiku leht"]) ? "partial" : "fail";
  }
  if (topic === "wfs") {
    const context = has(positive, register) && has(positive, ["wfs", "veebiobjektiteenus", "veebiobjektide teenus"]);
    const action = has(positive, ["ühenda", "ühendad", "pärin", "kasuta", "sisesta", "lisa teenus", "ava teenus"])
      || /https?:\/\/[^\s<>"']{1,500}/u.test(positive);
    if (context && action) return "pass";
    return context ? "partial" : "fail";
  }
  if (topic === "processing") {
    const sentences = sections.flatMap((section) => section.text.split(/[.!?]/u));
    const duration = sentences.some((sentence) => !negative(sentence)
      && has(sentence, ["menetle", "menetlus", "läbi vaata", "läbivaat", "kontrollib"])
      && !has(sentence, ["kehtib", "kehtiv", "raiuda", "raieõigus"])
      && /(?:\d{1,3}|kümne|viieteist|kolmekümne)\s*(?:töö|kalendri)?päev/u.test(sentence));
    if (duration) return "pass";
    return has(text, ["menetle", "menetlus", "läbivaat"]) ? "partial" : "fail";
  }
  throw new Error(`Unknown quality topic: ${topic}`);
}

export function assessAnswer(topics, result, verifiedSources) {
  const { cited, invalidCitation } = citedSections(result, verifiedSources);
  const assessments = Object.fromEntries(topics.map((topic) => [topic, topicStatus(topic, cited)]));
  const values = Object.values(assessments);
  const status = invalidCitation || values.every((value) => value === "fail") ? "fail"
    : values.every((value) => value === "pass") ? "pass" : "partial";
  return { status, topics: assessments, invalidCitation };
}

export function projectAnswer(result, verifiedSources) {
  const refs = new Set([
    ...(Array.isArray(result?.answer?.introCitations) ? result.answer.introCitations : []),
    ...(Array.isArray(result?.answer?.parts) ? result.answer.parts.flatMap((part) => Array.isArray(part.citations) ? part.citations : []) : []),
  ]);
  const visible = new Set((result?.searchResults?.items || []).map(publicSourceWitnessKey).filter(Boolean));
  const citations = (Array.isArray(result?.sources) ? result.sources : []).filter((source) => {
    const key = publicSourceWitnessKey(source);
    return Number.isInteger(source.citation) && refs.has(source.citation) && key
      && (verifiedSources ? verifiedSources.has(source) : visible.has(key));
  }).map((source) => ({ citation: source.citation, title: String(source.title || "").slice(0, 500), url: source.url }));
  return {
    intro: typeof result?.answer?.intro === "string" ? result.answer.intro : "",
    parts: (Array.isArray(result?.answer?.parts) ? result.answer.parts : []).map((part) => part.text).filter((text) => typeof text === "string"),
    citations,
  };
}

export function parseOptions(args) {
  const options = { baseUrl: "https://praktika.arle.top", ids: null, showAnswers: false };
  for (const arg of args) {
    if (arg.startsWith("--base-url=")) options.baseUrl = arg.slice(11);
    else if (arg.startsWith("--cases=")) options.ids = arg.slice(8).split(",");
    else if (arg === "--show-answers") options.showAnswers = true;
    else throw new Error("Use --base-url=ORIGIN and optional --cases=id,id");
  }
  const origin = new URL(options.baseUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
    && ["http:", "https:"].includes(origin.protocol);
  if ((!loopback && origin.origin !== "https://praktika.arle.top") || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Only the approved production origin or an explicit loopback origin is supported");
  }
  const cases = options.ids ? options.ids.map((id) => QUALITY_CASES.find((item) => item.id === id)) : QUALITY_CASES;
  if (!cases.length || cases.some((item) => !item) || new Set(cases).size !== cases.length) throw new Error("Unknown or duplicate case ID");
  return { origin: origin.origin, cases, showAnswers: options.showAnswers };
}

async function main() {
  const { origin, cases, showAnswers } = parseOptions(process.argv.slice(2));
  const fetchImpl = (path, options) => fetch(new URL(path, origin), { ...options, redirect: "error" });
  const rows = [];
  const builds = new Set();
  let missingBuild = false;
  for (const [index, item] of cases.entries()) {
    if (index) await new Promise((resolve) => setTimeout(resolve, 3_200));
    let listing = null;
    const started = Date.now();
    try {
      const readJob = async (kind, payload) => {
        listing = null;
        const event = await readSearchJob({
          kind,
          payload,
          fetchImpl,
          onResponse: (response) => {
            if (!response.ok) return;
            const build = response.headers.get("x-app-build");
            if (build && /^[a-zA-Z0-9._]{1,100}$/u.test(build)) builds.add(build);
            else missingBuild = true;
          },
          onEvent: (entry) => { if (entry.type === "results") listing = entry.searchResults; },
        });
        const result = { ...event.result, searchResults: event.result.searchResults || listing };
        const refs = new Set([
          ...(result.answer?.introCitations || []),
          ...(result.answer?.parts || []).flatMap((part) => part.citations || []),
        ]);
        const query = payload.q || contextualRetrievalQuery(payload.root_query, payload.question, payload.previous_questions);
        const witnesses = await verifiedListingWitnesses(
          (result.sources || []).filter((source) => refs.has(source.citation)),
          listing,
          async (page) => {
            const body = { ...searchRequestPayload(query, payload.filters, page, listing.pageSize), window_id: listing.windowId };
            const response = await fetchImpl("/api/search/results", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify(body), signal: AbortSignal.timeout(8_000),
            });
            if (!response.ok) throw new Error("listing_page_unavailable");
            const build = response.headers.get("x-app-build");
            if (build && /^[a-zA-Z0-9._]{1,100}$/u.test(build)) builds.add(build);
            else missingBuild = true;
            return response.json();
          },
        );
        return { result, witnesses };
      };
      let { result, witnesses } = await readJob("search", searchRequestPayload(item.query));
      if (item.followUp) {
        const root = assessAnswer(["filing"], result, witnesses);
        if (root.status === "fail") throw Object.assign(new Error("root_answer_not_admissible"), { code: "root_answer_not_admissible" });
        const previousAnswer = [result.answer?.title, result.answer?.intro, ...(result.answer?.parts || []).map((part) => part.text)].filter(Boolean).join(" ");
        await new Promise((resolve) => setTimeout(resolve, 3_200));
        ({ result, witnesses } = await readJob("follow-up", followUpRequestPayload({
          rootQuery: result.query || item.query,
          question: item.followUp,
          previousAnswers: [previousAnswer],
        })));
      }
      const evaluation = assessAnswer(item.topics, result, witnesses);
      rows.push({ id: item.id, split: item.split, elapsedMs: Date.now() - started, ...evaluation, ...(showAnswers ? { answer: projectAnswer(result, witnesses) } : {}) });
    } catch (error) {
      rows.push({ id: item.id, split: item.split, elapsedMs: Date.now() - started, status: "error", error: error.code || error.name });
    }
  }
  const revisionStatus = builds.size > 1 ? "changed" : missingBuild || builds.size === 0 ? "unknown" : "stable";
  console.log(JSON.stringify({ kind: "heuristic_answer_quality", note: "Manual source entailment review is still required.", revisionStatus, builds: [...builds], rows }, null, 2));
  if (revisionStatus !== "stable" || rows.some((row) => row.status !== "pass")) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
