import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isReviewedEuForestGuideCitation } from "../server/citation-policy.mjs";
import { contextualRetrievalQuery } from "../server/retrieval_context.mjs";
import { publicSourceWitnessKey, sourceResourceKey } from "../server/source-identity.mjs";
import { SEARCH_JOB_CANCEL_PATH, SEARCH_JOB_CANCEL_TIMEOUT_MS, SEARCH_JOB_CREATE_PATH, SEARCH_JOB_POLL_MS, SEARCH_JOB_POLL_PATH, SEARCH_JOB_REQUEST_TIMEOUT_MS, readSearchJob } from "../src/search_jobs.js";
import { followUpRequestPayload, hasNoModelWording, isNoAnswerCard, isSourceOnlyCard, searchRequestPayload } from "../src/search_request.js";
import { verifiedListingWitnesses } from "./evaluation_listing_witness.mjs";
import { requestBoundedAuditJson, requestBoundedAuditText } from "./audit-http.mjs";

const PRODUCTION = "https://praktika.arle.top";
const DEV_PACK = new URL("../evaluation/forestry_acceptance_dev_v1.json", import.meta.url);
const MAX_CASES = 15;
const JOB_TIMEOUT_MS = 55_000;
const BETWEEN_JOBS_MS = 3_200;
const TERMINAL_STATES = new Set(["complete", "completed", "done", "succeeded", "finished", "failed", "error", "cancelled", "canceled", "aborted", "expired", "timeout", "timed_out"]);
const SUCCESS_STATES = new Set(["complete", "completed", "done", "succeeded", "finished"]);
const MAX_TERMINAL_POLLS = Math.ceil(JOB_TIMEOUT_MS / SEARCH_JOB_POLL_MS);
const endpoints = new Map([
  [SEARCH_JOB_CREATE_PATH, "create"], [SEARCH_JOB_POLL_PATH, "poll"], [SEARCH_JOB_CANCEL_PATH, "cancel"],
]);
const write = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const text = (value, limit) => typeof value === "string" ? value.slice(0, limit) : "";
const list = (value) => Array.isArray(value) ? value : [];
const sha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/u.test(value);
const buildOf = (response) => {
  const value = response.headers.get("x-app-build");
  return value && /^[a-zA-Z0-9._]{1,100}$/u.test(value) ? value : null;
};

// Human rubric: C3 directly covers both required points, C2 is useful but
// incomplete or indirect, C1 only links or generic wording, C0 wrong or empty.
// S2 means all material claims are supported by exact current official
// passages in visible citations, S1 some claims, S0 none. Never grade passage
// support from a title or a citation number. Keep harmful or unsupported
// specifics separate from omissions. Controls pass only on honest abstention
// or justified clarification, never merely on a working HTTP connection.
// Gate per split: at least five of six ordinary turns at C3/S2; every control
// passes; no unsafe unsupported claim. Transport is separate: zero 502s or
// terminal job failures. Timings and visible source counts are reported, not
// treated as proof of the server's internal evidence budget.

function mode(answer) {
  if (!answer || isNoAnswerCard(answer)) return "no_answer";
  if (isSourceOnlyCard(answer)) return "links_only";
  if (answer.aiUnavailable === true) return "unavailable";
  // deliveredOutcome marks AI only when a new accepted claim survives into
  // the public answer. The label does not prove completeness or correctness.
  if (answer.eyebrow === "AI koondvastus") return "generated_contribution";
  if (answer.eyebrow) return "deterministic";
  return "unknown";
}

export function safeSource(source) {
  let url = null;
  let parametersOmitted = false;
  if (publicSourceWitnessKey(source)) {
    if (isReviewedEuForestGuideCitation(source.url)) {
      // This fixed publisher tuple is not a user query and identifies the PDF.
      url = source.url;
    } else {
      const parsed = new URL(source.url);
      const page = /^#page=[1-9][0-9]{0,4}$/u.test(parsed.hash) ? parsed.hash : "";
      parametersOmitted = Boolean(parsed.search || (parsed.hash && !page));
      url = `${parsed.origin}${parsed.pathname}${page}`;
    }
  }
  return { title: text(source.title, 500), url, ...(parametersOmitted ? { parametersOmitted } : {}) };
}

function answerSections(answer) {
  return [
    { text: answer?.intro, refs: answer?.introCitations },
    ...list(answer?.parts).map((part) => {
      const stepHeading = ["procedure", "compound"].includes(answer?.format)
        && part?.role === "step" && Number.isInteger(part?.step) && part.step > 0
        && /^Samm\s+\d+[.:]?$/iu.test(String(part?.title || "").trim());
      const title = !stepHeading ? text(part?.title, 500) : "";
      return { text: part?.text, refs: part?.citations, ...(title ? { title } : {}) };
    }),
  ].filter((section) => typeof section.text === "string" && section.text.trim())
    .map((section) => ({ text: text(section.text, 4_000), refs: list(section.refs).map((ref) => Number.isInteger(ref) ? ref : null), ...(section.title ? { title: section.title } : {}) }));
}

function citedAnswerSources(result) {
  const refs = new Set(answerSections(result.answer).flatMap(({ refs }) => refs));
  return list(result.sources).filter((source) => refs.has(source.citation));
}

export function reviewView(result, witnessedSources, { followUp = false, listing = null } = {}) {
  const answer = result?.answer;
  const sections = answerSections(answer);
  const refs = new Set(sections.flatMap((section) => section.refs));
  const sources = list(result?.sources).map((source) => ({
    ...safeSource(source),
    citation: Number.isInteger(source.citation) ? source.citation : null,
    locator: text(source.locator, 500),
    ...(Number.isInteger(source.listingPage) ? { listingPage: source.listingPage } : {}),
    ...(Number.isInteger(source.listingRank) ? { listingRank: source.listingRank } : {}),
    visible: refs.has(source.citation) ? witnessedSources.has(source) : null,
  }));
  const noAnswer = !answer?.aiUnavailable && isNoAnswerCard(answer);
  const cardVisible = followUp || !(noAnswer && list((listing || result?.searchResults)?.items).length);
  let visibleNote = "";
  if (cardVisible && typeof answer?.note === "string") {
    if (!followUp || hasNoModelWording(answer)) {
      visibleNote = answer.note;
    } else if (answer.eyebrow === "Osaline vastus") {
      const partialNote = answer.note.replace("See vastus kordab eelmises vastuses antud teavet.", "").trim();
      const wording = [answer.intro, ...list(answer.parts).map((part) => part?.text)].filter(Boolean).join(" ");
      if (partialNote && !wording.includes(partialNote)) visibleNote = partialNote;
    }
  }
  const redundantNote = "Vastuses kasutatakse ainult kuvatud ametlikke allikaid. Õigusliku või asukohapõhise otsuse puhul kontrolli alati algallikat.";
  if (visibleNote.replace(/\s+/gu, " ").trim() === redundantNote) visibleNote = "";
  const clarification = cardVisible && !followUp ? text(result?.clarification, 4_000) : "";
  return {
    mode: mode(answer), eyebrow: text(answer?.eyebrow, 120), sections, sources,
    ...(visibleNote ? { note: text(visibleNote, 4_000) } : {}),
    ...(clarification ? { clarification } : {}),
    invalidCitation: sections.some(({ refs }) => refs.some((ref) => {
      if (ref === null || ref < 1) return true;
      const matches = sources.filter((source) => source.citation === ref);
      return matches.length !== 1 || !matches[0].visible;
    })),
  };
}

async function loadPack(path) {
  const bytes = await readFile(path);
  const data = JSON.parse(bytes);
  if (data.version !== 1 || !["dev", "blind"].includes(data.split) || !Array.isArray(data.cases)) {
    throw new Error("Invalid synthetic pack");
  }
  const seen = new Set();
  for (const row of data.cases) {
    if (!row || typeof row.id !== "string" || !/^[DB]X?[0-9]{1,2}$/u.test(row.id)
      || !row.id.startsWith(data.split === "dev" ? "D" : "B") || seen.has(row.id)
      || typeof row.query !== "string" || !row.query.trim() || row.query.length > 180
      || (row.after && !seen.has(row.after)) || !Array.isArray(row.required) || row.required.length !== 2
      || (row.control && !["out_of_scope", "missing_case_data"].includes(row.control))) {
      throw new Error("Invalid synthetic case");
    }
    seen.add(row.id);
  }
  return { split: data.split, cases: data.cases, sha256: createHash("sha256").update(bytes).digest("hex") };
}

async function readiness(origin) {
  try {
    const { response, body } = await requestBoundedAuditJson(new URL("/api/health/container-readiness", origin), {
      cache: "no-store", signal: AbortSignal.timeout(8_000),
    }, { maximumBytes: 16_384 });
    return {
      http: response.status,
      ready: response.ok && body?.status === "ok" && body?.service === "keskkonnaportaali-praktika",
      revision: sha(body?.revision) || body?.revision === "development" ? body.revision : null,
      build: buildOf(response),
    };
  } catch {
    return { http: null, ready: false, revision: null, build: null };
  }
}

// The job's source object is a claim of a position, not its witness. Read only
// the cited later pages, using the browser's original frozen window, never a
// new first page. Neither the window token nor the synthetic query is logged.
async function witnessLaterPages(origin, payload, listing, result, expectedBuild, verifyLaterPages) {
  const reads = [];
  let buildMismatch = false;
  const verified = await verifiedListingWitnesses(citedAnswerSources(result), listing, async (page) => {
    if (!verifyLaterPages || buildMismatch || reads.at(-1)?.http === 429) return null;
    const q = payload.q || contextualRetrievalQuery(payload.root_query, payload.question, payload.previous_questions);
    if (!q) return null;
    await sleep(BETWEEN_JOBS_MS);
    const started = performance.now();
    const record = { page, http: null, elapsedMs: null };
    try {
      const request = { ...searchRequestPayload(q, payload.filters, page, listing.pageSize), window_id: listing.windowId };
      const { response, body } = await requestBoundedAuditJson(new URL("/api/search/results", origin), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(8_000),
      });
      record.http = response.status;
      buildMismatch ||= response.ok && buildOf(response) !== expectedBuild;
      return response.ok && !buildMismatch ? body : null;
    } finally {
      record.elapsedMs = Math.round(performance.now() - started);
      reads.push(record);
    }
  });
  return { verified, reads, buildMismatch };
}

async function collectCase(origin, item, roots, expectedBuild, verifyLaterPages) {
  const row = { type: "case", id: item.id, control: item.control || null, firstResultsMs: null, firstDraftMs: null,
    finalMs: null, terminalState: null, terminalMs: null, requests: {}, buildMismatch: false };
  const previous = item.after ? roots.get(item.after) : null;
  if (item.after && !previous) return { ...row, error: "root_transport_failed" };
  const payload = previous ? followUpRequestPayload({
    rootQuery: previous.query, question: item.query, previousAnswers: previous.answer ? [previous.answer] : [],
  }) : searchRequestPayload(item.query);
  const signal = AbortSignal.timeout(JOB_TIMEOUT_MS);
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  let listing;
  let draft;
  let result;
  let credentials;
  let cursor = 0;
  const auditedFetch = async (path, init) => {
    const phase = endpoints.get(path);
    if (!phase) throw new Error("Unexpected job route");
    const request = JSON.parse(init.body);
    if (phase === "create") credentials = { job_id: request.job_id, job_key: request.job_key };
    let status = "network";
    try {
      const { response, text: responseText } = await requestBoundedAuditText(new URL(path, origin), init, { maximumBytes: 2_000_000 });
      status = response.status;
      if (response.ok && buildOf(response) !== expectedBuild) row.buildMismatch = true;
      if (response.ok && phase !== "cancel") {
        let body;
        try { body = JSON.parse(responseText); } catch { body = null; }
        if (body?.job_id === credentials?.job_id) {
          for (const entry of list(body.events)) {
            if (Number.isSafeInteger(entry?.seq) && entry.seq > cursor) cursor = entry.seq;
          }
          const state = typeof body.state === "string" ? body.state.trim().toLowerCase() : "";
          if (TERMINAL_STATES.has(state)) {
            row.terminalState = state;
            row.terminalMs ??= elapsed();
          }
        }
      }
      return new Response([204, 205, 304].includes(response.status) ? null : responseText, {
        status: response.status, statusText: response.statusText, headers: response.headers,
      });
    } finally {
      const key = `${phase}:${status}`;
      row.requests[key] = (row.requests[key] || 0) + 1;
    }
  };
  try {
    const final = await readSearchJob({ kind: previous ? "follow-up" : "search", payload, signal,
      fetchImpl: auditedFetch,
      onEvent: (entry) => {
        if (entry.type === "results") {
          row.firstResultsMs = elapsed();
          listing = entry.searchResults;
        } else if (entry.type === "draft") {
          row.firstDraftMs = elapsed();
          draft = entry.result;
        } else if (entry.type === "answer") row.finalMs = elapsed();
      },
    });
    result = final.result;
    for (let poll = 0; !row.terminalState && poll < MAX_TERMINAL_POLLS; poll += 1) {
      await sleep(SEARCH_JOB_POLL_MS, undefined, { signal });
      const response = await auditedFetch(SEARCH_JOB_POLL_PATH, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ ...credentials, after: cursor }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(SEARCH_JOB_REQUEST_TIMEOUT_MS)]),
      });
      if (!response.ok) throw Object.assign(new Error("Terminal poll failed"), { code: "terminal_poll_http" });
    }
    if (!row.terminalState) throw Object.assign(new Error("Terminal state missing"), { code: "terminal_state_missing" });
    if (!SUCCESS_STATES.has(row.terminalState)) throw Object.assign(new Error("Terminal job failure"), { code: "terminal_job_failed" });
    roots.set(item.id, {
      query: result.query || item.query,
      answer: [result.answer?.title, result.answer?.intro, ...list(result.answer?.parts).map((part) => part.text)].filter(Boolean).join(" "),
    });
  } catch (error) {
    row.error = signal.aborted ? "evaluation_deadline" : text(error?.code || error?.name, 40);
    if (result && !row.terminalState && credentials) {
      try {
        await auditedFetch(SEARCH_JOB_CANCEL_PATH, {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(credentials), signal: AbortSignal.timeout(SEARCH_JOB_CANCEL_TIMEOUT_MS),
        });
      } catch {
        // The original failure remains the case error; the request count records cancellation.
      }
    }
  }
  row.elapsedMs = elapsed();
  if (result) {
    const witness = await witnessLaterPages(origin, payload, listing, result, expectedBuild, verifyLaterPages && !row.buildMismatch);
    if (verifyLaterPages) row.laterPageReads = witness.reads;
    row.buildMismatch ||= witness.buildMismatch;
    row.final = reviewView(result, witness.verified, { followUp: Boolean(previous), listing });
  }
  const items = list(listing?.items);
  row.resultCount = items.length;
  row.resultPageCount = new Set(items.map((source) => sourceResourceKey(source?.url)).filter(Boolean)).size;
  row.results = items.slice(0, 20).map(safeSource);
  if (draft) {
    const witnesses = await verifiedListingWitnesses(citedAnswerSources(draft), listing, () => null);
    row.draft = reviewView(draft, witnesses, { followUp: Boolean(previous), listing });
  }
  return row;
}

async function main() {
  const { values } = parseArgs({ options: {
    "base-url": { type: "string" }, "expect-revision": { type: "string" }, pack: { type: "string" }, help: { type: "boolean" },
    "verify-later-pages": { type: "boolean" },
  } });
  if (values.help) {
    console.log("node scripts/evaluate_forestry_acceptance.mjs --base-url=ORIGIN --expect-revision=SHA [--pack=PRIVATE_SYNTHETIC_PACK] [--verify-later-pages] > private_capture.jsonl");
    return;
  }
  const url = new URL(values["base-url"] || "http://127.0.0.1:4317");
  const origin = url.origin;
  const loopback = ["http:", "https:"].includes(url.protocol) && ["127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!loopback && origin !== PRODUCTION) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use only the approved public origin or loopback");
  }
  const revision = values["expect-revision"] || (loopback ? "development" : null);
  if (!sha(revision) && !(loopback && revision === "development")) throw new Error("Pin the expected live revision");
  const pack = await loadPack(values.pack || DEV_PACK);
  if (pack.cases.length < 1 || pack.cases.length > MAX_CASES) throw new Error("Pack size outside acceptance limit");
  const verifyLaterPages = values["verify-later-pages"] === true;
  const before = await readiness(origin);
  write({ type: "start", origin, split: pack.split, packSha256: pack.sha256, expectedRevision: revision, before,
    cases: pack.cases.length, jobTimeoutMs: JOB_TIMEOUT_MS, betweenJobsMs: BETWEEN_JOBS_MS, verifyLaterPages });
  if (!before.ready || before.revision !== revision || (!loopback && !before.build)) {
    process.exitCode = 1;
    return;
  }

  const roots = new Map();
  let attempted = 0;
  let abort = null;
  let transportFailure = false;
  let witnessFailure = false;
  for (const item of pack.cases) {
    if (attempted) await sleep(BETWEEN_JOBS_MS);
    const row = await collectCase(origin, item, roots, before.build, verifyLaterPages);
    write(row);
    attempted += 1;
    const codes = Object.keys(row.requests);
    transportFailure ||= Boolean(row.error) || codes.some((key) => key.endsWith(":502"));
    witnessFailure ||= verifyLaterPages && row.final?.invalidCitation === true;
    if (row.buildMismatch) abort = "build_changed";
    else if (codes.some((key) => key.endsWith(":429")) || list(row.laterPageReads).some(({ http }) => http === 429)) abort = "rate_or_capacity_limit";
    else if (codes.some((key) => key.startsWith("cancel:") && !["cancel:200", "cancel:404"].includes(key))) abort = "cancel_not_confirmed";
    if (abort) break;
  }
  const after = await readiness(origin);
  const stable = after.ready && after.revision === revision && after.build === before.build && abort !== "build_changed";
  write({ type: "finish", attempted, abort, transportFailure, witnessFailure, stable, after });
  if (!stable || abort || transportFailure || witnessFailure) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch(() => {
    // CLI errors must not emit arbitrary response bodies, request data, or paths.
    console.error("Forestry acceptance capture failed. Use --help for the invocation.");
    process.exitCode = 1;
  });
}
