import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { decideAnchoredQuotes, parseQuoteProposals, quoteLaneAllowsQuery, quotePackIsCurrent, selectAnchoredQuotes } from "../server/quote_anchored_partial.mjs";
import { hasCompleteSentenceEnding, splitTextSentences } from "../server/search_evidence.mjs";
import { observeSourcePolicy, sourcePolicyBinding } from "../server/source_policy.mjs";
import { buildEvidencePack } from "../server/evidence-pack.mjs";
import { createHash } from "node:crypto";
import { streamListingThenAnswer } from "../server/http-stream.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { publicSearchListing } from "../server/retrieval_listing.mjs";
import { createSearchJobRun } from "../server/search_job_runner.mjs";

// The real retrieval module, ranker and retained-window store run here. Only the
// database, network discovery and indicator sources are replaced with empty
// offline ones, so the 36 ranked rows come from the actual reviewed catalogue.
// The catalogue itself stays real unless a test installs a changed copy.
const marker = "quote_anchored_partial_fixture";
const virtualModules = new Set([
  "./corpus_runtime.mjs", "./corpus_fanout.mjs", "./integrations.mjs", "./indicators.mjs", "./search_catalogue.mjs",
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!String(context.parentURL || "").includes(marker) || !virtualModules.has(specifier)) {
      return nextResolve(specifier, context);
    }
    return { url: `${new URL(specifier, context.parentURL).href}?${marker}`, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.includes(marker)) return nextLoad(url, context);
    const [base] = url.split("?");
    const source = (text) => ({ format: "module", shortCircuit: true, source: text });
    if (base.endsWith("/server/corpus_runtime.mjs")) {
      return source(`
        export async function searchCorpus() {
          return {
            status: "ready", mode: "local-index", total: 0, totalRelation: "eq", truncated: false,
            items: [], rankedWindow: [], facets: { sources: [], categories: [], years: [] },
            queryRevision: "offline-quote-anchored-revision", _corpusWindow: { ids: [], indexAllowed: [] },
          };
        }
        export async function validateRetainedCorpusWindow() { return true; }
      `);
    }
    if (base.endsWith("/server/corpus_fanout.mjs")) {
      return source("export function buildCorpusFanoutQueries() { return []; } export async function searchCorpusFanout() { return { subqueries: [], documents: [], statuses: [] }; }");
    }
    if (base.endsWith("/server/integrations.mjs")) return source("export async function searchOfficialSites() { return { documents: [] }; }");
    if (base.endsWith("/server/indicators.mjs")) return source("export async function loadStructuredIndicatorDocuments() { return []; }");
    if (base.endsWith("/server/search_catalogue.mjs")) {
      return source(`
        import * as real from ${JSON.stringify(new URL("../server/search_catalogue.mjs", import.meta.url).href)};
        export function officialServiceCatalogueDocuments() {
          return globalThis.__quoteAnchoredCatalogue ? globalThis.__quoteAnchoredCatalogue() : real.officialServiceCatalogueDocuments();
        }
      `);
    }
    return nextLoad(url, context);
  },
});

const { prepareRankedSearchResults, searchListingRetentionProbe } = await import(new URL(`../server/retrieval.mjs?${marker}`, import.meta.url));
const { officialServiceCatalogueDocuments } = await import("../server/search_catalogue.mjs");

const question = "Miks jäetakse metsa surnud puitu?";
const witness = "Lagupuit omab metsaökosüsteemis olulist rolli, pakkudes looduslikku elupaika, toitaine- ja veevarusid ning mulla orgaanilise aine lähteainet mitme tuhande liigi jaoks.";
const filters = { source: "all", category: "", year: null, sort: "relevance" };

function provider(t, respond) {
  const settings = {
    LLM_API_KEY: "offline-fixture-key", LLM_ENABLED: "true", LLM_ORCHESTRATION: "agents",
    LLM_BASE_URL: "https://terrapoint.arle.top/v1", LLM_MODEL: "fixture/primary",
    LLM_MODEL_FALLBACKS: "fixture/fallback", LLM_REASONING_EFFORT: "low",
    MULTILINGUAL_SEARCH_ENABLED: "true", ALL_ENVIRONMENT_SEARCH_ENABLED: "true",
  };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const requests = [];
  t.mock.method(https, "request", (_url, _options, receive) => {
    const request = new EventEmitter();
    request.end = (body) => queueMicrotask(() => {
      const payload = JSON.parse(body);
      requests.push(payload);
      const input = JSON.parse(payload.input.find(({ role }) => role === "user").content[0].text);
      const response = new EventEmitter();
      response.statusCode = 200;
      response.headers = { "content-type": "application/json" };
      receive(response);
      response.emit("data", Buffer.from(JSON.stringify({
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(respond(input)) }] }],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      })));
      response.emit("end");
    });
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    delete globalThis.__quoteAnchoredCatalogue;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return requests;
}

async function runJob(generateAnswer, query = question, { settle } = {}) {
  let listing;
  const events = [];
  const job = createSearchJobRun({
    kind: "search", scope: { question: query, retrievalQuery: query, page: 1, pageSize: 12, filters },
    clientKey: "offline-quote-anchored", acquireSlot: async () => () => undefined,
    listing: async ({ page, pageSize, filters: applied, deadlineAt, signal }) => {
      listing = await prepareRankedSearchResults(query, { page, pageSize, filters: applied, deadlineAt, signal });
      return listing;
    },
    listingRetentionProbe: searchListingRetentionProbe,
    answerSearch: (options) => searchEnvironmentLive(query, {
      ...options, useCache: false, retainRequest: false, recordSearch: async () => ({ status: "disabled" }), generateAnswer,
    }),
    fallbackAnswer: ({ reason }) => assert.fail(`unexpected job fallback: ${reason}`),
    publishListing: publicSearchListing, emptyListing: () => assert.fail("unexpected empty listing"),
    flow: streamListingThenAnswer, listingDeadline: (start) => start + 5_000,
    listingWindow: ({ remainingMs }) => remainingMs, answerDeadline: (start) => start + 20_000,
  });
  await job({ signal: new AbortController().signal, emit: (type, payload) => events.push({ type, ...payload }) });
  settle?.();
  assert.equal(events.at(-1)?.type, "answer");
  assert.equal(typeof listing.windowId, "string", "the production retained window must be created");
  assert.equal(searchListingRetentionProbe(listing)?.(), true, "the production retention lookup must hold");
  return { ranked: listing.evidenceCandidates, result: events.at(-1).result };
}


const NOTE = "Osaline vastus: allikas ei pruugi vastata küsimusele täielikult.";
const LEAD = "Allikas kirjeldab:";
const noQuotes = { intro: "", intro_citations: [], parts: [], quotes: [] };

function guideEntry(input) {
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  assert.ok(guide);
  return { guide, entry: input.evidence.find((item) => item.url === guide.url && item.content.includes(witness)) };
}

function assertNoAnswerCard(result) {
  assert.equal(result.answer.eyebrow, "Vastust ei leitud", JSON.stringify(result.answer));
  assert.equal(result.answer.intro, "Meil ei ole sellele küsimusele vastust.");
  assert.deepEqual(result.answer.introCitations, []);
  assert.deepEqual(result.answer.parts, []);
  assert.ok(!JSON.stringify(result.answer).includes("Lagupuit omab"), "no source text on a no answer card");
}

async function runWith(t, tag, respond, options) {
  const requests = provider(t, respond);
  const { generateGroundedAnswer } = await import(`../server/llm.mjs?quote_anchored_${tag}`);
  return { requests, ...(await runJob(generateGroundedAnswer, question, options)) };
}

test("a direct quote of the late guide sentence becomes a labelled partial answer in one request", async (t) => {
  let received;
  let guide;
  const { requests, ranked, result } = await runWith(t, "positive", (input) => {
    ({ guide, entry: received } = guideEntry(input));
    return received ? { ...noQuotes, quotes: [{ citation: received.citation, quote: witness, relation: "direct" }] } : noQuotes;
  });
  assert.equal(requests.length, 1, "the quote lane makes no extra provider call");
  assert.ok(received, "the serialized provider prompt must contain the page 26 witness");
  assert.ok(received.citation > 3, `expected a citation beyond the legacy three, got ${received.citation}`);
  const prompt = JSON.parse(requests[0].input.find(({ role }) => role === "user").content[0].text);
  assert.match(prompt.outputContract.quotes_rule, /sõna-sõnaline kopeering/u);
  assert.deepEqual(requests[0].text.format.schema.properties.quotes.items.properties.relation.enum, ["direct", "partial", "none"]);
  assert.ok(requests[0].text.format.schema.required.includes("quotes"));
  const rankedGuide = ranked.find(({ id }) => id === guide.id);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.equal(result.answer.intro, `${LEAD} ${witness}`);
  assert.deepEqual(result.answer.parts, []);
  assert.ok(result.answer.note.includes(NOTE), result.answer.note);
  assert.equal(result.answer.introCitations.length, 1);
  const cited = result.sources.find(({ citation }) => citation === result.answer.introCitations[0]);
  assert.equal(cited?.url, rankedGuide.url);
  assert.equal(cited?.locator, rankedGuide.locator);
  assert.equal(cited?.evidenceExcerpt, witness);
});

test("model free text is never displayed on the quote lane", async (t) => {
  const invented = "Surnud puitu jäetakse metsa metsatulekahjude vältimiseks.";
  const { requests, result } = await runWith(t, "free_text", (input) => {
    const { entry } = guideEntry(input);
    return entry
      ? {
        intro: invented, intro_citations: [entry.citation],
        parts: [{ text: invented, citations: [entry.citation] }],
        quotes: [{ citation: entry.citation, quote: witness, relation: "partial" }],
      }
      : noQuotes;
  });
  assert.ok(requests.length >= 1 && requests.length <= 2, "one attempt plus at most the existing single repair");
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.equal(result.answer.intro, `${LEAD} ${witness}`);
  assert.ok(!JSON.stringify(result).includes("metsatulekahjude"), "the model sentence must not reach the public answer");
});

test("two quotes from one source are shown in source order within the limit", async (t) => {
  const first = "Metsas ei teki jäätmeid.";
  const { requests, result } = await runWith(t, "two_quotes", (input) => {
    const { entry } = guideEntry(input);
    return entry ? { ...noQuotes, quotes: [
      { citation: entry.citation, quote: witness, relation: "direct" },
      { citation: entry.citation, quote: first, relation: "partial" },
    ] } : noQuotes;
  });
  assert.equal(requests.length, 1);
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.equal(result.answer.intro, `${LEAD} ${first} ${witness}`);
});

test("a quote that differs by one word is rejected and the no answer card stays", async (t) => {
  const altered = witness.replace("olulist rolli", "tähtsat rolli");
  assert.notEqual(altered, witness);
  const { requests, result } = await runWith(t, "altered", (input) => {
    const { entry } = guideEntry(input);
    return entry ? { ...noQuotes, quotes: [{ citation: entry.citation, quote: altered, relation: "direct" }] } : noQuotes;
  });
  assert.equal(requests.length, 1);
  assertNoAnswerCard(result);
});

test("a partial sentence, a foreign citation and relation none are rejected", async (t) => {
  const half = witness.slice(0, witness.indexOf(","));
  for (const [tag, proposals] of [
    ["cut", (entry) => [{ citation: entry.citation, quote: `${half}.`, relation: "direct" }]],
    ["outside_pack", () => [{ citation: 99, quote: witness, relation: "direct" }]],
    ["other_entry", (entry, input) => [{
      citation: input.evidence.find((item) => item.citation !== entry.citation).citation, quote: witness, relation: "direct",
    }]],
    ["relation_none", (entry) => [{ citation: entry.citation, quote: witness, relation: "none" }]],
    ["bad_relation", (entry) => [{ citation: entry.citation, quote: witness, relation: "kind-of" }]],
  ]) {
    const { requests, result } = await runWith(t, `rejected_${tag}`, (input) => {
      const { entry } = guideEntry(input);
      return entry ? { ...noQuotes, quotes: proposals(entry, input) } : noQuotes;
    });
    assert.equal(requests.length, 1, tag);
    assertNoAnswerCard(result);
  }
});

test("a missing quotes field is normal and keeps the existing no answer card", async (t) => {
  const { requests, result } = await runWith(t, "missing_field", () => ({ intro: "", intro_citations: [], parts: [] }));
  assert.equal(requests.length, 1);
  assertNoAnswerCard(result);
  assert.deepEqual(parseQuoteProposals({ intro: "" }), []);
  assert.deepEqual(parseQuoteProposals({ quotes: "text" }), []);
  assert.deepEqual(parseQuoteProposals({ quotes: [null, 3, { citation: "x", quote: "a.", relation: "direct" },
    { citation: "7", quote: "A.", relation: "partial" }] }), [{ citation: 7, quote: "A.", relation: "partial" }]);
});

test("numeric and binding quotes are rejected by the shared checks", () => {
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  const other = { ...guide, id: "plain-source", evidenceScope: undefined, citation: 2 };
  const source = { ...guide, citation: 1 };
  const select = (content, quote, relation = "direct", sources = [source]) => selectAnchoredQuotes(
    [{ citation: sources[0].citation, quote, relation }],
    { entries: [{ citation: sources[0].citation, content }] }, sources,
  );
  const plain = "Lagupuit pakub elupaika.";
  assert.deepEqual(select(plain, plain)?.passages, [plain]);
  for (const sentence of [
    "Raielangi suurus on kuni 2 hektarit.", "Lagupuitu jäetakse 10 protsenti.", "Lagupuit tuleb alles jätta.",
    "Omanik peab lagupuidu alles jätma.", "Lageraie on keelatud ja luba ei anta.", "Kohustus kehtib seaduse alusel.",
    "Sinu kinnistul saab lagupuitu jätta.",
  ]) {
    const content = `${plain} ${sentence}`;
    assert.equal(select(content, sentence), null, sentence);
    assert.equal(select(content, sentence, "direct", [other]), null, `${sentence} (unscoped source)`);
  }
  // whitespace is the only tolerated difference, sentences must be whole, limits hold
  assert.ok(select("Lagupuit   pakub\telupaika.", "Lagupuit pakub  elupaika."));
  assert.equal(select("Lagupuit pakub\nelupaika.", plain), null, "a line break in the source is a sentence boundary");
  assert.equal(select(plain, "Lagupuit pakub"), null);
  assert.equal(select(plain, plain, "none"), null);
  const long = `${"Lagupuit pakub elupaika mitmele liigile ".repeat(16).trim()}.`;
  assert.ok(long.length > 600);
  assert.equal(select(long, long), null);
  const a = "Lagupuit pakub elupaika.";
  const b = "Muld saab orgaanilist ainet.";
  const c = "Seened lagundavad puitu.";
  const content = `${a} ${b} ${c}`;
  const pick = (quotes) => selectAnchoredQuotes(
    quotes.map((quote, index) => ({ citation: 1, quote, relation: index % 2 ? "direct" : "partial" })),
    { entries: [{ citation: 1, content }] }, [source],
  );
  const merged = pick([c, `${a} ${b}`, b, a]);
  assert.equal(merged.text, `${a} ${b} ${c}`, "source order, overlapping offers dropped");
  assert.deepEqual(merged.passages, [a, b, c]);
  assert.equal(pick([a, c]).text, a, "two separate sentences are never joined");
  assert.equal(pick([a, c, b]).text, `${a} ${b}`, "the adjacent sentence is joined, never the distant one");
  assert.equal(pick([a, a]).text, a, "the same window is not offered twice");
});

test("a numeric sentence is rejected end to end while a plain sentence of the same source is shown", async (t) => {
  const sentences = (entry) => splitTextSentences(entry.content).filter(hasCompleteSentenceEnding);
  let numeric;
  let plain;
  const offer = (input) => {
    const entry = input.evidence.find((item) => item.citation === 2);
    numeric = sentences(entry).find((sentence) => /\d/u.test(sentence));
    plain = sentences(entry).find((sentence) => !/\d/u.test(sentence));
    return entry;
  };
  const rejected = await runWith(t, "numeric", (input) => {
    const entry = offer(input);
    return { ...noQuotes, quotes: [{ citation: entry.citation, quote: numeric, relation: "direct" }] };
  });
  assert.ok(numeric, "the fixture must contain a numeric sentence");
  assert.equal(rejected.requests.length, 1);
  assertNoAnswerCard(rejected.result);
  assert.ok(!JSON.stringify(rejected.result.answer).includes(numeric));
  const shown = await runWith(t, "numeric_control", (input) => {
    const entry = offer(input);
    return { ...noQuotes, quotes: [{ citation: entry.citation, quote: plain, relation: "partial" }] };
  });
  assert.ok(plain);
  assert.equal(shown.result.answer.eyebrow, "Osaline vastus");
  assert.equal(shown.result.answer.intro, `${LEAD} ${plain}`);
});

// The reviewed guide is pinned to its reviewed copy, so its window cannot be
// edited. Time can move instead: the clock jumps past the review window while
// the provider is answering. The control run keeps the clock still.
async function runWithClock(t, tag, { closes }) {
  const real = Date.now;
  let jump = 0;
  t.mock.method(Date, "now", () => real() + jump);
  return runWith(t, tag, (input) => {
    const { entry } = guideEntry(input);
    if (closes) jump = 400 * 86_400_000;
    return entry ? { ...noQuotes, quotes: [{ citation: entry.citation, quote: witness, relation: "direct" }] } : noQuotes;
  }, { settle: () => { jump = 0; } });
}

test("a source that is no longer current when the answer is built is not published", async (t) => {
  const control = await runWithClock(t, "clock_control", { closes: false });
  assert.equal(control.result.answer.eyebrow, "Osaline vastus", JSON.stringify(control.result.answer));
  const closed = await runWithClock(t, "clock_closed", { closes: true });
  assert.equal(closed.requests.length, 1);
  assert.ok(!JSON.stringify(closed.result).includes("Lagupuit omab"), JSON.stringify(closed.result.answer));
  assert.notEqual(closed.result.answer.eyebrow, "Osaline vastus");
});

test("a pack whose publisher copy window closed is no longer current", () => {
  const stock = officialServiceCatalogueDocuments().find(({ id }) => id === "forest-stock-stable");
  const hash = createHash("sha256").update(stock.content).digest("hex");
  const observedAt = new Date(Date.now() - 1_000).toISOString();
  const closesAt = Date.now() + 3_600_000;
  const policy = observeSourcePolicy({
    requestedUrl: stock.url, finalUrl: stock.url, observedAt,
    contentKind: "fetched-html", bodyHash: hash, artifactHash: hash,
    robotsObservation: { status: "allowed", origin: new URL(stock.url).origin, checkedAt: observedAt },
    rightsReview: { status: "reviewed", reference: "offline test fixture" },
    html: `<meta name="robots" content="unavailable_after: ${new Date(closesAt).toISOString()}">`, headerInstances: [],
  });
  const source = {
    ...stock, citation: 1, _contentHash: hash, _evidenceVersion: hash, _evidenceStatusAt: observedAt,
    freshness: { maxAgeMs: 86_400_000 }, _sourcePolicy: policy, _sourcePolicyBinding: sourcePolicyBinding(policy),
  };
  const pack = buildEvidencePack({ sources: [source], query: "Kas metsa kogutagavara on muutunud?", plan: { kind: "general-passage-reading" } });
  assert.equal(pack.entries.length, 1, "the control pack must admit the source");
  const offered = [{ citation: 1, quote: splitTextSentences(pack.entries[0].content).filter(hasCompleteSentenceEnding).find((x) => !/\d/u.test(x)), relation: "direct" }];
  assert.ok(offered[0].quote);
  assert.ok(quotePackIsCurrent(pack, [source]));
  assert.ok(selectAnchoredQuotes(offered, pack, [source]));
  assert.equal(quotePackIsCurrent(pack, [source], { now: closesAt + 1_000 }), false, "withdrawn after the pack was built");
});

test("the offer of the first reply survives the one repair", async (t) => {
  const invented = "Surnud puitu jäetakse metsa metsatulekahjude vältimiseks.";
  let replies = 0;
  const { requests, result } = await runWith(t, "repair", (input) => {
    const { entry } = guideEntry(input);
    replies += 1;
    if (!entry) return noQuotes;
    return replies === 1
      ? { intro: invented, intro_citations: [entry.citation], parts: [], quotes: [{ citation: entry.citation, quote: witness, relation: "direct" }] }
      : noQuotes;
  });
  assert.equal(requests.length, 2, "the existing single repair ran");
  assert.equal(result.answer.eyebrow, "Osaline vastus");
  assert.equal(result.answer.intro, `${LEAD} ${witness}`);
});

test("a quote that depends on an earlier sentence is rejected whatever the source scope", () => {
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  const scoped = { ...guide, citation: 1 };
  const unscoped = { ...guide, id: "plain-official-page", evidenceScope: undefined, citation: 1 };
  const lead = "Lagupuit pakub elupaika.";
  const pick = (source, content, quote) => selectAnchoredQuotes(
    [{ citation: 1, quote, relation: "direct" }], { entries: [{ citation: 1, content }] }, [source],
  );
  for (const source of [scoped, unscoped]) {
    for (const dependent of [
      "Selle põhjuseks on mulla toitainete vaegus.", "Aga seened vajavad ka lagupuitu.", "Kuid mõned liigid ei vaja seda.",
      "Erandina jäetakse see puuks.", "Välja arvatud kuivanud puud, mis lõhuvad kooslust.", "Siiski sõltub see kohast.",
      "Samas pakub see varju.", "Lisaks pakub see toitu.", "Ainult juhul kui puit on lahtine, elab seal liike.",
      "Seetõttu elab seal palju liike.", "Need liigid sõltuvad puidust.", "Ta pakub varju.",
    ]) {
      assert.equal(pick(source, `${lead} ${dependent}`, dependent), null, `${dependent} (${source.id})`);
      assert.ok(pick(source, `${lead} ${dependent}`, `${lead} ${dependent}`), `a quote may contain it after its lead (${source.id})`);
    }
    // Two quotes are one visible claim: only adjacent sentences of one window are joined.
    const second = "Muld saab orgaanilist ainet.";
    const third = "Seened lagundavad puitu.";
    const content = `${lead} ${second} ${third}`;
    const offer = (...quotes) => selectAnchoredQuotes(
      quotes.map((quote) => ({ citation: 1, quote, relation: "direct" })), { entries: [{ citation: 1, content }] }, [source],
    );
    assert.equal(offer(lead, third)?.text, lead, `${source.id}: non-adjacent sentences are not joined`);
    assert.equal(offer(lead, second)?.text, `${lead} ${second}`, `${source.id}: adjacent sentences are joined`);
    assert.equal(offer(second, lead)?.text, `${lead} ${second}`, `${source.id}: in source order`);
    const windows = { entries: [{ citation: 1, content: `${lead}\n${second}` }] };
    assert.equal(selectAnchoredQuotes([{ citation: 1, quote: lead, relation: "direct" },
      { citation: 1, quote: second, relation: "direct" }], windows, [source])?.text, lead, `${source.id}: a window boundary separates sentences`);
    assert.equal(selectAnchoredQuotes([{ citation: 1, quote: `${lead} ${second}`, relation: "direct" }], windows, [source]), null);
  }
});

test("the quote lane runs only for an ordinary question", () => {
  for (const query of [
    "Miks jäetakse metsa surnud puitu?", "Mis on lagupuit?", "Miks jäetakse metsas surnud puitu ilma loata?",
  ]) assert.equal(quoteLaneAllowsQuery(query), true, query);
  for (const query of [
    "Kui palju lagupuitu tuleks metsa jätta 2025. aastal?", "Kuidas esitada metsateatis lagupuidu jätmiseks?",
    "Millised on metsaseaduse nõuded lagupuidu jätmisele?", "Mis on metsateatis ja miks lagupuitu jäetakse?",
    "Miks jäetakse minu kinnistul metsa surnud puitu?", "Miks jäetakse metsa surnud puitu meie metsas?",
    "Miks jäetakse metsa surnud puitu tänavu?", "Miks jäetakse metsa surnud puitu praegu?",
    "Kui kaua peab lagupuit metsas seisma?", "Kas ma võin lagupuidu ära viia?",
  ]) assert.equal(quoteLaneAllowsQuery(query), false, query);
});

// The real attempt log. It is read from console.warn so the test sees exactly
// what production writes.
function attemptLogs(t) {
  const lines = [];
  const warn = console.warn;
  t.mock.method(console, "warn", (...args) => {
    if (typeof args[0] === "string" && args[0].includes('"ordinary-attempt"')) lines.push(args[0]);
    else warn(...args);
  });
  return lines;
}

const hasNoText = (line) => !/lagupuit|elurikkus|puit|Allikas|Meil ei|jäetakse|metsaökosüsteem/iu.test(line);

test("the production question 'Kuidas toetab lagupuit metsa elurikkust?' is answered whichever way the model replies", async (t) => {
  const query = "Kuidas toetab lagupuit metsa elurikkust?";
  const paraphrase = "Lagupuit toetab metsa elurikkust, pakkudes elupaika, toitaine- ja veevarusid mitme tuhande liigi jaoks.";
  for (const mode of ["paraphrase", "empty"]) {
    const lines = attemptLogs(t);
    const requests = provider(t, (input) => {
      const { entry } = guideEntry(input);
      if (!entry) return noQuotes;
      const quotes = [{ citation: entry.citation, quote: witness, relation: "direct" }];
      return mode === "paraphrase"
        ? { intro: paraphrase, intro_citations: [entry.citation], parts: [], quotes }
        : { ...noQuotes, quotes };
    });
    const { generateGroundedAnswer } = await import(`../server/llm.mjs?quote_anchored_kuidas_${mode}`);
    const { result } = await runJob(generateGroundedAnswer, query);
    assert.equal(requests.length, 1, mode);
    assert.notEqual(result.answer.eyebrow, "Vastust ei leitud", `${mode}: ${JSON.stringify(result.answer)}`);
    assert.deepEqual(result.answer.introCitations.length, 1, mode);
    assert.equal(lines.length, 1, mode);
    const line = JSON.parse(lines[0]);
    assert.equal(line.quoteLane, mode === "paraphrase" ? "grounded-accepted" : "published", lines[0]);
    assert.equal(line.grounded, mode === "paraphrase" ? "accepted" : "none");
    assert.equal(line.quotesReturned, 1);
    assert.equal(line.quotesUsable, 1);
    assert.equal(line.requests, 1);
    assert.ok(line.menuSize >= 8 && line.guideEntries >= 1, lines[0]);
    assert.ok(hasNoText(lines[0]), `the log line must carry no question or source text: ${lines[0]}`);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test("the attempt log names why the quote lane did not publish, with counts and codes only", async (t) => {
  const cases = [
    ["no-quotes", () => [], 0],
    ["relation-none", (entry) => [{ citation: entry.citation, quote: witness, relation: "none" }], 1],
    ["not-verbatim", (entry) => [{ citation: entry.citation, quote: witness.replace("olulist", "tähtsat"), relation: "direct" }], 1],
    ["outside-pack", () => [{ citation: 99, quote: witness, relation: "direct" }], 1],
  ];
  for (const [code, quotes, returned] of cases) {
    const lines = attemptLogs(t);
    provider(t, (input) => {
      const { entry } = guideEntry(input);
      return entry ? { ...noQuotes, quotes: quotes(entry) } : noQuotes;
    });
    const { generateGroundedAnswer } = await import(`../server/llm.mjs?quote_anchored_log_${code}`);
    const { result } = await runJob(generateGroundedAnswer);
    assertNoAnswerCard(result);
    assert.equal(lines.length, 1, code);
    const line = JSON.parse(lines[0]);
    assert.equal(line.quoteLane, code, lines[0]);
    assert.equal(line.quotesReturned, returned, code);
    assert.ok(hasNoText(lines[0]), lines[0]);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test("a clock that moves past the review window is logged as pack-stale", async (t) => {
  const lines = attemptLogs(t);
  const { result } = await runWithClock(t, "log_stale", { closes: true });
  assert.notEqual(result.answer.eyebrow, "Osaline vastus");
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).quoteLane, "pack-stale", lines[0]);
});

test("decideAnchoredQuotes reports a fixed reason word for every rejection", () => {
  const guide = officialServiceCatalogueDocuments().find(({ id }) => id === "eu-forest-guide-page-26");
  const source = { ...guide, citation: 1 };
  const lead = "Lagupuit pakub elupaika.";
  const dependent = "Selle põhjuseks on toitained.";
  const numeric = "Lagupuit sisaldab 3 liiki.";
  const content = `${lead} ${dependent} ${numeric}`;
  const decide = (quote, relation = "direct", extra = []) => decideAnchoredQuotes(
    [{ citation: 1, quote, relation }, ...extra], { entries: [{ citation: 1, content }] }, [source],
  );
  assert.deepEqual(decide(lead), { selected: decide(lead).selected, code: "published" });
  assert.equal(decideAnchoredQuotes([], { entries: [] }, []).code, "no-quotes");
  assert.equal(decide(lead, "none").code, "relation-none");
  assert.equal(decide("Lagupuit pakub varju.").code, "not-verbatim");
  assert.equal(decide(dependent).code, "continuation");
  assert.equal(decide(numeric).code, "numeric-binding");
  assert.equal(decideAnchoredQuotes([{ citation: 7, quote: lead, relation: "direct" }], { entries: [{ citation: 1, content }] }, [source]).code, "outside-pack");
  assert.equal(decide(lead, "direct", [{ citation: 1, quote: numeric, relation: "direct" }]).code, "published");
});
