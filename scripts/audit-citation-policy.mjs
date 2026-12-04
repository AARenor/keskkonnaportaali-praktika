import { OFFICIAL_CITATION_ORIGINS, isReviewedEuForestGuideCitation } from "../server/citation-policy.mjs";

export { OFFICIAL_CITATION_ORIGINS as AUDIT_CITATION_ORIGINS };

// The EU publisher is not an allowed origin. The exact reviewed PDF tuple and
// its checked page numbers are the only exceptions to the audit transport.
export function auditCitationTarget(value) {
  if (typeof value !== "string" || value !== value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (isReviewedEuForestGuideCitation(value)) {
    const page = Number(url.hash.slice("#page=".length));
    url.hash = "";
    return { kind: "reviewed-guide", fetchUrl: url.href, page };
  }
  if (!OFFICIAL_CITATION_ORIGINS.has(url.origin)) return null;
  // Fragments identify a location for the reader, not bytes sent over HTTPS.
  url.hash = "";
  return { kind: "approved-origin", fetchUrl: url.href };
}
