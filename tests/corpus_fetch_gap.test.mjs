import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire, syncBuiltinESMExports } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ORIGIN = "https://keskkonnaagentuur.ee";
const ROOT = `${ORIGIN}/sitemap.xml`;
const CHILD = `${ORIGIN}/child-sitemap.xml`;
const ROOT_PAGE = `${ORIGIN}/et/root-page`;
const CHILD_PAGE = `${ORIGIN}/et/child-page`;
const CORPUS_FETCH_MODULE_URL = new URL("../server/corpus_fetch.mjs", import.meta.url).href;

function installSyntheticTransport(routes) {
  const httpsModule = require("node:https");
  const originalRequest = httpsModule.request;
  const requestedUrls = [];
  httpsModule.request = (target, _options, callback) => {
    const href = String(target);
    requestedUrls.push(href);
    const spec = routes[href] || { status: 404, contentType: "text/plain", body: "missing" };
    const request = new EventEmitter();
    request.destroy = (error) => {
      if (error) request.emit("error", error);
    };
    request.end = () => {
      setImmediate(() => {
        const incoming = new EventEmitter();
        incoming.statusCode = spec.status;
        incoming.headers = { "content-type": spec.contentType };
        incoming.destroy = () => incoming.emit("close");
        callback(incoming);
        setImmediate(() => {
          incoming.emit("data", Buffer.from(spec.body || "", "utf8"));
          incoming.emit("end");
        });
      });
    };
    return request;
  };
  syncBuiltinESMExports();
  return {
    requestedUrls,
    restore() {
      httpsModule.request = originalRequest;
      syncBuiltinESMExports();
    },
  };
}

test("official sitemap keeps URL entries that sit beside sitemap index entries", { timeout: 30_000 }, async () => {
  const mixedSitemap = `<?xml version="1.0" encoding="UTF-8"?>
    <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>${CHILD}</loc></sitemap>
      <url><loc>${ROOT_PAGE}</loc><lastmod>2026-11-20</lastmod></url>
    </sitemapindex>`;
  const childSitemap = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
      <url><loc>${CHILD_PAGE}?a=1&amp;b=2&#x33;</loc><xhtml:link rel="alternate" href="${CHILD_PAGE}"/></url>
    </urlset>`;
  const transport = installSyntheticTransport({
    [`${ORIGIN}/robots.txt`]: {
      status: 200,
      contentType: "text/plain",
      body: "User-agent: *\nAllow: /\n",
    },
    [ROOT]: {
      status: 200,
      contentType: "application/xml",
      body: mixedSitemap,
    },
    [CHILD]: {
      status: 200,
      contentType: "application/xml",
      body: childSitemap,
    },
  });
  try {
    const { crawlOfficialSitemap } = await import(CORPUS_FETCH_MODULE_URL);
    const result = await crawlOfficialSitemap({ url: ROOT, sourceKey: "official-sitemap", delayMs: 0 });
    assert.equal(result.complete, true);
    assert.deepEqual(
      result.documents.map((document) => document.url).sort(),
      [`${CHILD_PAGE}?a=1&b=23`, ROOT_PAGE].sort(),
      JSON.stringify({ requestedUrls: transport.requestedUrls }),
    );
    assert.equal(
      result.documents.find((document) => document.url === ROOT_PAGE)?.modifiedAt,
      "2026-11-20T00:00:00.000Z",
    );
  } finally {
    transport.restore();
  }
});

function fixtureSitemapRoutes(root, child) {
  const xml = (body) => ({ status: 200, contentType: "application/xml", body });
  return {
    [`${ORIGIN}/robots.txt`]: {
      status: 200,
      contentType: "text/plain",
      body: "User-agent: *\nAllow: /\n",
    },
    [ROOT]: xml(root),
    ...(child === undefined ? {} : { [CHILD]: xml(child) }),
  };
}

for (const [description, childUrls, childBody] of [
  ["an unreadable child", [CHILD], "<html><title>Temporary error</title></html>"],
  ["an out of scope child", ["https://example.test/child.xml"], undefined],
  ["the per document child reference cap", Array(80).fill(CHILD).concat(`${ORIGIN}/unseen-child.xml`), "<urlset/>"],
]) {
  test(`official sitemap is incomplete after ${description}`, { timeout: 10_000 }, async () => {
    const children = childUrls.map((url) => `<sitemap><loc>${url}</loc></sitemap>`).join("");
    const root = `<sitemapindex>${children}<url><loc>${ROOT_PAGE}</loc></url></sitemapindex>`;
    const transport = installSyntheticTransport(fixtureSitemapRoutes(root, childBody));
    try {
      const { crawlOfficialSitemap } = await import(CORPUS_FETCH_MODULE_URL);
      const result = await crawlOfficialSitemap({ url: ROOT, sourceKey: "official-sitemap", delayMs: 0 });
      assert.deepEqual(result.documents.map(({ url }) => url), [ROOT_PAGE]);
      assert.equal(result.complete, false);
    } finally {
      transport.restore();
    }
  });
}

const UNCERTAIN_CHILD = `${ORIGIN}/uncertain-sitemap.xml`;
const UNCERTAIN_PAGE = `${ORIGIN}/et/recovered-page`;
for (const [description, body, recovered] of [
  ["empty XML child", "<urlset/>", []],
  ["XML error child", "<urlset><error>Temporary error</error></urlset>", []],
  ["unclosed XML child", `<urlset><url><loc>${UNCERTAIN_PAGE}</loc></url>`, [UNCERTAIN_PAGE]],
  ["unknown root entry alongside a usable URL", `<urlset><error>Temporary error</error><url><loc>${UNCERTAIN_PAGE}</loc></url></urlset>`, [UNCERTAIN_PAGE]],
  ["XML document type declaration", `<!DOCTYPE urlset [<!ENTITY fixture "blocked">]><urlset><url><loc>${UNCERTAIN_PAGE}</loc></url></urlset>`, [UNCERTAIN_PAGE]],
]) {
  test(`official retirement proof rejects an ${description} beside a valid child`, async () => {
    const root = `<sitemapindex><sitemap><loc>${CHILD}</loc></sitemap><sitemap><loc>${UNCERTAIN_CHILD}</loc></sitemap></sitemapindex>`;
    const routes = fixtureSitemapRoutes(root, `<urlset><url><loc>${CHILD_PAGE}</loc></url></urlset>`);
    routes[UNCERTAIN_CHILD] = { status: 200, contentType: "application/xml", body };
    const transport = installSyntheticTransport(routes);
    try {
      const { crawlOfficialSitemap } = await import(CORPUS_FETCH_MODULE_URL);
      const result = await crawlOfficialSitemap({ url: ROOT, sourceKey: "official-sitemap", delayMs: 0 });
      assert.deepEqual(result.documents.map(({ url }) => url), [CHILD_PAGE, ...recovered]);
      assert.equal(result.complete, false);
    } finally {
      transport.restore();
    }
  });
}

test("official retirement proof cannot rely on another publisher's URL", async () => {
  const foreignPage = "https://kik.ee/fixture";
  const root = `<urlset><url><loc>${foreignPage}</loc></url></urlset>`;
  const transport = installSyntheticTransport(fixtureSitemapRoutes(root));
  try {
    const { crawlOfficialSitemap } = await import(CORPUS_FETCH_MODULE_URL);
    const result = await crawlOfficialSitemap({ url: ROOT, sourceKey: "official-sitemap", delayMs: 0 });
    assert.deepEqual(result.documents.map(({ url }) => url), [foreignPage]);
    assert.equal(result.complete, false);
  } finally {
    transport.restore();
  }
});

test("the configured official sitemap roots are unique per retirement host family", async () => {
  const { OFFICIAL_SITEMAP_SOURCES } = await import(CORPUS_FETCH_MODULE_URL);
  const hosts = OFFICIAL_SITEMAP_SOURCES.map(({ url }) => new URL(url).hostname.replace(/^www\./u, ""));
  assert.equal(new Set(hosts).size, hosts.length);
});

test("official sitemap is incomplete when the final page exceeds its document cap", { timeout: 45_000 }, async () => {
  const entries = Array.from({ length: 50_001 }, (_, index) => `<url><loc>${ORIGIN}/fixture/${index}</loc></url>`).join("");
  const transport = installSyntheticTransport(fixtureSitemapRoutes(`<urlset>${entries}</urlset>`));
  try {
    const { crawlOfficialSitemap } = await import(CORPUS_FETCH_MODULE_URL);
    const result = await crawlOfficialSitemap({ url: ROOT, sourceKey: "official-sitemap", delayMs: 0 });
    assert.equal(result.documents.length, 50_000);
    assert.equal(result.complete, false);
  } finally {
    transport.restore();
  }
});
