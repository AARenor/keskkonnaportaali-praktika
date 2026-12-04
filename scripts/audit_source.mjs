import { createHash } from "node:crypto";
import { load } from "cheerio";
import { isReviewedEuForestGuidePassage, reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { EU_FOREST_GUIDE_META, EU_FOREST_GUIDE_PASSAGES } from "../server/eu_forest_guide_data.mjs";
import { extractPdfPages } from "../server/pdf_extraction.mjs";
import { requestApprovedPublicHttpsBytes, requestApprovedPublicHttpsText } from "../server/public-https.mjs";
import { pageRobotsPolicy } from "../server/source_policy.mjs";
import { AUDIT_CITATION_ORIGINS, auditCitationTarget } from "./audit-citation-policy.mjs";

const AUDIT_PRODUCT = "Keskkonnaportaali-praktika-grounding-audit";
const GUIDE_ORIGINS = new Set([new URL(EU_FOREST_GUIDE_META.pdfUrl).origin]);

function normalizedPdfText(value) {
  return String(value || "").normalize("NFKC")
    .replace(/\u00ad/gu, "")
    .replace(/-[ \t]*\r?\n[ \t]*/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

// A checked paragraph is the only text the review permits. The digest is
// computed by readAuditedSource from the downloaded bytes, never by the caller.
export function reviewedGuidePageText(value, artifactDigest, extraction) {
  const target = auditCitationTarget(value);
  if (!target || target.kind !== "reviewed-guide") throw new Error("Unapproved audit target");
  if (artifactDigest !== EU_FOREST_GUIDE_META.sha256) throw new Error("Reviewed PDF digest mismatch");
  if (extraction?.status !== "ok" || !Array.isArray(extraction.pages)) {
    throw new Error("Reviewed PDF extraction failed");
  }
  const matched = extraction.pages.filter(({ pageNumber }) => pageNumber === target.page);
  if (matched.length !== 1) throw new Error("Reviewed PDF page is unavailable");
  const passage = EU_FOREST_GUIDE_PASSAGES.find(({ page }) => page === target.page);
  const expected = normalizedPdfText(passage?.excerpt);
  if (!expected || !normalizedPdfText(matched[0].text).includes(expected)) {
    throw new Error("Reviewed PDF passage does not match the page");
  }
  return passage.excerpt;
}

export async function readAuditedSource(value, {
  requestText = requestApprovedPublicHttpsText,
  requestBytes = requestApprovedPublicHttpsBytes,
  extractPages = extractPdfPages,
  signal = AbortSignal.timeout(20_000),
} = {}) {
  const target = auditCitationTarget(value);
  if (!target) throw new Error("Unapproved audit target");
  const headers = { "User-Agent": `${AUDIT_PRODUCT}/1.0` };
  if (target.kind !== "reviewed-guide") {
    const response = await requestText(target.fetchUrl, {
      approvedOrigins: AUDIT_CITATION_ORIGINS,
      headers,
      signal,
      maximumBytes: 4_000_000,
      maximumRedirects: 3,
    });
    if (response.status !== 200) throw new Error(`citation HTTP ${response.status}`);
    const $ = load(response.body);
    $("script, style, noscript, svg, nav, footer, form").remove();
    return { status: response.status, text: $("body").text() };
  }
  const reviewed = reviewedEuForestGuideDocuments().find((source) => source.url === value);
  if (!isReviewedEuForestGuidePassage(reviewed)) throw new Error("Reviewed PDF rights or freshness are unavailable");

  const response = await requestBytes(target.fetchUrl, {
    approvedOrigins: GUIDE_ORIGINS,
    headers,
    signal,
    maximumBytes: 16_000_000,
    maximumRedirects: 3,
    assertRedirectAllowed(destination) {
      if (destination.href !== target.fetchUrl) throw new Error("Reviewed PDF redirect is outside the audit target");
    },
  });
  if (response.status !== 200) throw new Error(`citation HTTP ${response.status}`);
  if (response.url !== target.fetchUrl || !Buffer.isBuffer(response.body)) {
    throw new Error("Reviewed PDF response is outside the audit target");
  }
  const digest = createHash("sha256").update(response.body).digest("hex");
  if (digest !== EU_FOREST_GUIDE_META.sha256) throw new Error("Reviewed PDF digest mismatch");
  const directives = pageRobotsPolicy("", response.headers?.["x-robots-tag"], AUDIT_PRODUCT);
  const passage = EU_FOREST_GUIDE_PASSAGES.find(({ page }) => page === target.page);
  const unavailableAfter = directives.observations?.unavailableAfter;
  const expiry = unavailableAfter ? Date.parse(unavailableAfter) : Infinity;
  if (!passage || !directives.readable || directives.noindex || directives.nosnippet
    || (!Number.isFinite(expiry) && expiry !== Infinity) || expiry <= Date.now()
    || (Number.isInteger(directives.maxSnippetChars)
      && passage.excerpt.normalize("NFKC").length > directives.maxSnippetChars)) {
    throw new Error("Reviewed PDF publisher restrictions prevent audit evidence");
  }
  const extraction = await extractPages(response.body, {
    contentType: response.headers?.["content-type"],
    signal,
  });
  return { status: response.status, text: reviewedGuidePageText(value, digest, extraction) };
}
