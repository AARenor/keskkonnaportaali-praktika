import { createHash } from "node:crypto";
import { EU_FOREST_GUIDE_META, EU_FOREST_GUIDE_PASSAGES } from "./eu_forest_guide_data.mjs";
import { extractSourceText, observeSourcePolicy, sourcePolicyBinding } from "./source_policy.mjs";
import { sourceCanSupportPublicCitation, sourceCopyPermission, sourceCopyWitness } from "./source-registry.mjs";

const REVIEW_MAX_AGE_MS = 366 * 24 * 60 * 60 * 1_000;
const CHECKED_AT = new Date(EU_FOREST_GUIDE_META.checkedAt).toISOString();
export const EU_FOREST_GUIDANCE_SCOPE = "voluntary-eu-guidance";
const digest = (value) => createHash("sha256").update(value).digest("hex");

function guideLocator(page) {
  return `Lk ${page}. ${EU_FOREST_GUIDE_META.attribution} Litsents: ${EU_FOREST_GUIDE_META.licenseUrl} ${EU_FOREST_GUIDE_META.changes} ${EU_FOREST_GUIDE_META.scope}`;
}

const sources = Object.freeze(EU_FOREST_GUIDE_PASSAGES.map((passage) => {
  const url = `${EU_FOREST_GUIDE_META.pdfUrl}#page=${passage.page}`;
  const contentHash = digest(passage.excerpt);
  // The checked witness covers this excerpt and this edition only. An absent
  // X-Robots-Tag is still an observed header result, hence the empty array.
  const policy = observeSourcePolicy({
    requestedUrl: url,
    finalUrl: url,
    observedAt: CHECKED_AT,
    contentKind: "reviewed-extract",
    bodyHash: EU_FOREST_GUIDE_META.sha256,
    artifactHash: contentHash,
    robotsObservation: { status: "allowed", origin: "https://op.europa.eu", checkedAt: CHECKED_AT },
    headerInstances: [],
    rightsReview: { status: "reviewed", reference: EU_FOREST_GUIDE_META.licenseUrl },
  });
  return Object.freeze({
    id: `eu-forest-guide-page-${passage.page}`,
    title: `${EU_FOREST_GUIDE_META.title}: ${passage.heading}`,
    organization: EU_FOREST_GUIDE_META.organization,
    type: "Euroopa Liidu vabatahtlik juhend",
    published: EU_FOREST_GUIDE_META.published,
    _publishedAt: EU_FOREST_GUIDE_META.published,
    url,
    locator: guideLocator(passage.page),
    tags: Object.freeze([...passage.tags]),
    topics: Object.freeze([...passage.tags]),
    summary: passage.excerpt,
    content: passage.excerpt,
    sourceTier: "official",
    retrieval: "official-service-directory",
    evidenceScope: EU_FOREST_GUIDANCE_SCOPE,
    evidencePolicy: "versioned",
    _answerEvidenceEligible: true,
    _evidenceVersion: `pdf-sha256:${EU_FOREST_GUIDE_META.sha256}:page:${passage.page}`,
    _evidenceStatusAt: CHECKED_AT,
    _catalogueReviewedAt: CHECKED_AT,
    _contentHash: contentHash,
    _sourcePolicy: policy,
    _sourcePolicyBinding: sourcePolicyBinding(policy),
    freshness: Object.freeze({
      class: "reviewed-catalogue-extract",
      basis: "reviewed-at",
      maxAgeMs: REVIEW_MAX_AGE_MS,
      requiresSourceTimestamp: true,
    }),
  });
}));

const sourceByUrl = new Map(sources.map((source) => [source.url, source]));

export function reviewedEuForestGuideDocuments() {
  return sources;
}

// A projected query window may contain a subset of a checked paragraph. Every
// delivered span must still be a literal part of that paragraph; a page link or
// a licence on the rest of the PDF never authorizes other text.
export function isReviewedEuForestGuidePassage(document = {}, { now = Date.now() } = {}) {
  const approved = sourceByUrl.get(document.url);
  if (!approved || document.evidenceScope !== EU_FOREST_GUIDANCE_SCOPE
    || document.id !== approved.id || document.title !== approved.title
    || document.organization !== approved.organization || document.sourceTier !== "official"
    || document.retrieval !== approved.retrieval || document.evidencePolicy !== "versioned"
    || document._answerEvidenceEligible !== true
    || document._evidenceVersion !== approved._evidenceVersion
    || document._evidenceStatusAt !== approved._evidenceStatusAt
    || document.freshness?.maxAgeMs !== REVIEW_MAX_AGE_MS
    || document.freshness?.requiresSourceTimestamp !== true
    || document._contentHash !== approved._contentHash
    || document._sourcePolicyBinding !== approved._sourcePolicyBinding
    || document.locator !== approved.locator
    || !sourceCanSupportPublicCitation(document, { now }).eligible) return false;
  const witness = sourceCopyWitness(document);
  if (witness.reason || witness.policy?.contentKind !== "reviewed-extract"
    || witness.policy.bodyHash !== EU_FOREST_GUIDE_META.sha256
    || witness.policy.artifactHash !== approved._contentHash
    || witness.policy.rightsReview?.status !== "reviewed"
    || witness.policy.rightsReview?.reference !== EU_FOREST_GUIDE_META.licenseUrl
    || !sourceCopyPermission(document, { purpose: "evidence", strict: true, now }).permitted) return false;
  const original = extractSourceText(approved.content).normalize("NFKC");
  const values = [document.summary, document.excerpt, document.content, document.answer, document.evidenceExcerpt]
    .filter((value) => typeof value === "string" && value.trim());
  return values.length > 0 && values.every((value) => value.split(/\n+/u).every((part) => {
    const text = extractSourceText(part).normalize("NFKC");
    return text.length > 0 && original.includes(text);
  }));
}
