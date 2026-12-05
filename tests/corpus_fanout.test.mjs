import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { buildCorpusFanoutQueries, searchCorpusFanout } from "../server/corpus_fanout.mjs";

const primaryOptions = (filters = {}) => ({
  filters, includeContent: true, preferSnapshot: false, returnRankedWindow: true, excludeUrls: [],
});

test("buildCorpusFanoutQueries caps discovery at three subqueries", () => {
  const queries = buildCorpusFanoutQueries("metsa ülevaade", { limit: 99 });
  assert.equal(queries.length, 3);
});

test("privacy blocked queries produce no corpus fanout subqueries", () => {
  assert.deepEqual(buildCorpusFanoutQueries("Kus elab Jaan Tamm?", { limit: 3 }), []);
});

test("foreign script queries produce no corpus fanout subqueries", () => {
  assert.deepEqual(buildCorpusFanoutQueries("mets Eestis 中文", { limit: 3 }), []);
});

test("fanout core has no live provider or network import", () => {
  const source = readFileSync(new URL("../server/corpus_fanout.mjs", import.meta.url), "utf8");
  for (const forbidden of [
    "integrations.mjs",
    "retrieval.mjs",
    "pipeline.mjs",
    "llm.mjs",
    "corpus_fetch.mjs",
    "node:http",
    "node:https",
    "undici",
    "openai",
    "fetch(",
    "searchOfficialSites",
    "searchEnvironmentLive",
    "generateGroundedAnswer",
  ]) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
});

test("searchCorpusFanout calls only the injected reader with bound page options", async () => {
  const calls = [];
  const injected = async (subquery, options) => {
    calls.push({ subquery, options });
    return { status: "ready", items: [], rankedWindow: [] };
  };
  const filters = { source: "official" };
  const deadlineAt = Date.now() + 60_000;
  const controller = new AbortController();

  const result = await searchCorpusFanout("metsa ülevaade", {
    filters,
    deadlineAt,
    signal: controller.signal,
    searchCorpusImpl: injected,
  });

  assert.deepEqual(calls.map((call) => call.subquery), [
    "metsa ülevaade",
    "eesti metsamaa pindala smi",
    "eesti metsade seisund smi ülevaade",
  ]);
  assert.deepEqual(calls[0].options, {
    page: 1,
    pageSize: 50,
    includeContent: true,
    preferSnapshot: false,
    returnRankedWindow: true,
    filters,
    signal: controller.signal,
    deadlineAt,
  });
  assert.deepEqual(result.statuses.map((entry) => entry.status), ["ready", "ready", "ready"]);
});

test("searchCorpusFanout deduplicates documents from overlapping ranked windows", async () => {
  const first = { id: "corpus-1", url: "https://example.ee/metsa", title: "Mets", content: "A" };
  const second = { id: "corpus-2", url: "https://example.ee/raie", title: "Raie", content: "B" };
  const injected = async (_subquery, _options) => ({
    status: "ready",
    items: [first, second],
    rankedWindow: [first, second],
  });

  const result = await searchCorpusFanout("metsa ülevaade", { searchCorpusImpl: injected });

  assert.deepEqual(result.documents, [first, second]);
  assert.equal(new Set(result.documents.map((document) => document.url)).size, 2);
});

test("fanout retains each original corpus window before deduplication including shared primary", async () => {
  const first = { id: "corpus-1", url: "https://example.ee/mets", title: "Mets" };
  const second = { id: "corpus-2", url: "https://example.ee/raie", title: "Raie" };
  const primaryItems = [first];
  const secondItems = [first, second];
  const primaryWindow = { ids: ["1"] };
  const secondWindow = { ids: ["1", "2"] };
  const result = await searchCorpusFanout("metsa ülevaade", {
    primarySearch: {
      query: "metsa ülevaade",
      options: primaryOptions(),
      result: Promise.resolve({
        status: "ready", totalRelation: "eq", appliedFilters: {},
        _corpusWindow: primaryWindow, rankedWindow: primaryItems,
      }),
    },
    searchCorpusImpl: async (subquery) => subquery === "eesti metsamaa pindala smi"
      ? { status: "ready", _corpusWindow: secondWindow, rankedWindow: secondItems }
      : { status: "ready", items: [second] },
  });
  assert.deepEqual(result.documents, [first, second]);
  assert.deepEqual(result.corpusWindows, [
    { window: primaryWindow, items: primaryItems },
    { window: secondWindow, items: secondItems },
  ]);
  assert.strictEqual(result.corpusWindows[0].items, primaryItems);
  assert.strictEqual(result.corpusWindows[1].items, secondItems);
});

test("fanout reuses a complete primary window only for the identical subquery", async () => {
  const primaryDocument = { id: "primary", url: "https://example.ee/mets", title: "Mets" };
  const otherDocument = { id: "other", url: "https://example.ee/raie", title: "Raie" };
  const calls = [];
  const injected = async (subquery) => {
    calls.push(subquery);
    return { status: "ready", rankedWindow: [otherDocument] };
  };
  const result = await searchCorpusFanout("metsa ülevaade", {
    primarySearch: {
      query: "Metsa ülevaade",
      options: primaryOptions(),
      result: Promise.resolve({ status: "ready", totalRelation: "eq", appliedFilters: {}, truncated: true, rankedWindow: [primaryDocument] }),
    },
    searchCorpusImpl: injected,
  });

  assert.deepEqual(calls, ["eesti metsamaa pindala smi", "eesti metsade seisund smi ülevaade"]);
  assert.deepEqual(result.documents, [primaryDocument, otherDocument]);
  assert.deepEqual(result.statuses.map((entry) => entry.status), ["ready", "ready", "ready"]);
});

test("reused primary candidates still pass public source and requested filter guards", async () => {
  const allowed = { id: "official", url: "https://keskkonnaportaal.ee/mets", sourceTier: "official", title: "Mets" };
  const blocked = { id: "blocked", url: "https://www.stat.ee/mets", organization: "Statistikaamet", sourceTier: "official", title: "Mets" };
  const supplementary = { id: "extra", url: "https://example.ee/mets", sourceTier: "supplementary", title: "Mets" };
  const result = await searchCorpusFanout("metsa ülevaade", {
    filters: { source: "official" },
    primarySearch: {
      query: "metsa ülevaade",
      options: primaryOptions({ source: "official" }),
      result: Promise.resolve({ status: "ready", totalRelation: "eq", appliedFilters: { source: "official" }, rankedWindow: [allowed, blocked, supplementary] }),
    },
    searchCorpusImpl: async () => ({ status: "ready", rankedWindow: [] }),
  });
  assert.deepEqual(result.documents, [allowed]);
});

test("fanout does not reuse an unrelated, overflowing, failed or incomplete primary window", async () => {
  const primaryCases = [
    { query: "metsa uuendamine", result: Promise.resolve({ status: "ready", totalRelation: "eq", rankedWindow: [] }) },
    { query: "metsa ülevaade", result: Promise.resolve({ status: "ready", totalRelation: "gte", rankedWindow: [] }) },
    { query: "metsa ülevaade", result: Promise.resolve({ status: "ready", rankedWindow: [] }) },
    { query: "metsa ülevaade", result: Promise.resolve({ status: "degraded", totalRelation: "eq", rankedWindow: [] }) },
    { query: "metsa ülevaade", result: Promise.resolve({ status: "ready", totalRelation: "eq", items: [] }) },
    { query: "metsa ülevaade", get result() { return Promise.reject(new Error("reader failed")); } },
  ];
  for (const primarySearch of primaryCases) {
    const calls = [];
    const expected = { id: "fallback", url: "https://example.ee/mets", title: "Mets" };
    const result = await searchCorpusFanout("metsa ülevaade", {
      primarySearch: { ...primarySearch, options: primaryOptions() },
      searchCorpusImpl: async (subquery) => {
        calls.push(subquery);
        return { status: "ready", rankedWindow: [expected] };
      },
    });
    assert.equal(calls.length, 3);
    assert.deepEqual(result.documents, [expected]);
    assert.deepEqual(result.statuses.map((entry) => entry.status), ["ready", "ready", "ready"]);
  }
});

test("fanout only reuses primary searches with identical filters and content options", async () => {
  const official = { id: "official", url: "https://example.ee/official", sourceTier: "official", title: "Mets" };
  const reviewed = { id: "reviewed", url: "https://example.ee/reviewed", sourceTier: "reviewed", title: "Mets" };
  const cases = [
    { filters: {}, options: primaryOptions({ source: "official" }), expected: [official, reviewed] },
    { filters: { source: "official" }, options: primaryOptions({ source: "all" }), expected: [official] },
    { filters: {}, options: { ...primaryOptions(), includeContent: false }, expected: [official, reviewed] },
    { filters: {}, options: { ...primaryOptions(), preferSnapshot: true }, expected: [official, reviewed] },
    { filters: {}, options: { ...primaryOptions(), returnRankedWindow: false }, expected: [official, reviewed] },
    { filters: {}, options: { ...primaryOptions(), excludeUrls: ["https://example.ee/reviewed"] }, expected: [official, reviewed] },
    { filters: {}, options: primaryOptions(), responseFilters: { source: "official" }, expected: [official, reviewed] },
    { filters: {}, options: undefined, expected: [official, reviewed] },
  ];
  for (const { filters, options, responseFilters, expected } of cases) {
    let calls = 0;
    const result = await searchCorpusFanout("metsa ülevaade", {
      filters,
      primarySearch: {
        query: "metsa ülevaade",
        options,
        result: Promise.resolve({ status: "ready", totalRelation: "eq", appliedFilters: responseFilters || options?.filters, rankedWindow: [official] }),
      },
      searchCorpusImpl: async () => {
        calls += 1;
        return { status: "ready", rankedWindow: [official, reviewed], appliedFilters: { source: "all" } };
      },
    });
    assert.equal(calls, 3);
    assert.deepEqual(result.documents, expected);
  }
});

test("fanout discards primary results when aborted during the wait", async () => {
  const controller = new AbortController();
  const document = { id: "official", url: "https://example.ee/mets", sourceTier: "official", title: "Mets" };
  let calls = 0;
  const result = await searchCorpusFanout("metsa ülevaade", {
    signal: controller.signal,
    primarySearch: {
      query: "metsa ülevaade",
      options: primaryOptions(),
      result: Promise.resolve().then(() => {
        controller.abort();
        return { status: "ready", totalRelation: "eq", appliedFilters: {}, rankedWindow: [document] };
      }),
    },
    searchCorpusImpl: async () => {
      calls += 1;
      return { status: "ready", rankedWindow: [document] };
    },
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.statuses.map((entry) => entry.status), ["skipped", "skipped", "skipped"]);
});

test("fanout discards primary results when the deadline expires during the wait", async () => {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  try {
    let calls = 0;
    const result = await searchCorpusFanout("metsa ülevaade", {
      deadlineAt: now + 1,
      primarySearch: {
        query: "metsa ülevaade",
        options: primaryOptions(),
        result: Promise.resolve().then(() => {
          now += 1;
          return {
            status: "ready", totalRelation: "eq", appliedFilters: {},
            rankedWindow: [{ id: "official", url: "https://example.ee/mets", title: "Mets" }],
          };
        }),
      },
      searchCorpusImpl: async () => {
        calls += 1;
        return { status: "ready", rankedWindow: [] };
      },
    });
    assert.equal(calls, 0);
    assert.deepEqual(result.documents, []);
    assert.deepEqual(result.statuses.map((entry) => entry.status), ["skipped", "skipped", "skipped"]);
  } finally {
    Date.now = originalNow;
  }
});

test("searchCorpusFanout stops before an expired deadline", async () => {
  const calls = [];
  const injected = async (subquery) => {
    calls.push(subquery);
    return { status: "ready", items: [], rankedWindow: [] };
  };

  const result = await searchCorpusFanout("metsa ülevaade", {
    deadlineAt: Date.now() - 1,
    searchCorpusImpl: injected,
  });

  assert.equal(calls.length, 0);
  assert.equal(result.subqueries.length, 3);
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.statuses.map((entry) => entry.status), ["skipped", "skipped", "skipped"]);
});

test("searchCorpusFanout stops before an aborted signal", async () => {
  const calls = [];
  const injected = async (subquery) => {
    calls.push(subquery);
    return { status: "ready", items: [], rankedWindow: [] };
  };
  const controller = new AbortController();
  controller.abort();

  const result = await searchCorpusFanout("metsa ülevaade", {
    signal: controller.signal,
    searchCorpusImpl: injected,
  });

  assert.equal(calls.length, 0);
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.statuses.map((entry) => entry.status), ["skipped", "skipped", "skipped"]);
});

test("forest-only mode drops non-forest fanout queries", () => {
  const previous = process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
  delete process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
  try {
    assert.deepEqual(buildCorpusFanoutQueries("mis on ringmajandus", { limit: 3 }), []);
    assert.ok(buildCorpusFanoutQueries("metsa ülevaade", { limit: 3 }).length > 0);
  } finally {
    if (previous === undefined) delete process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
    else process.env.ALL_ENVIRONMENT_SEARCH_ENABLED = previous;
  }
});

test("fanout statuses contain indexes instead of raw subquery text", async () => {
  const injected = async () => ({ status: "ready", items: [], rankedWindow: [] });
  const result = await searchCorpusFanout("metsa ülevaade", { searchCorpusImpl: injected });

  assert.deepEqual(result.statuses, [
    { index: 0, status: "ready" },
    { index: 1, status: "ready" },
    { index: 2, status: "ready" },
  ]);
  const serialized = JSON.stringify(result.statuses);
  for (const subquery of result.subqueries) assert.equal(serialized.includes(subquery), false);
});

test("fanout drops documents that fail public source or filter guards", async () => {
  const allowed = {
    id: "corpus-1",
    url: "https://keskkonnaportaal.ee/mets",
    sourceTier: "official",
    title: "Mets",
    content: "A",
  };
  const blockedSource = {
    id: "corpus-2",
    url: "https://www.stat.ee/raie",
    organization: "Statistikaamet",
    sourceTier: "official",
    title: "Raie",
    content: "B",
  };
  const wrongTier = {
    id: "corpus-3",
    url: "https://keskkonnaportaal.ee/vesi",
    sourceTier: "supplementary",
    title: "Vesi",
    content: "C",
  };
  const injected = async () => ({
    status: "ready",
    items: [allowed, blockedSource, wrongTier],
    rankedWindow: [allowed, blockedSource, wrongTier],
  });

  const result = await searchCorpusFanout("metsa ülevaade", {
    filters: { source: "official" },
    searchCorpusImpl: injected,
  });

  assert.deepEqual(result.documents, [allowed]);
});
