import { EU_FOREST_GUIDE_META, EU_FOREST_GUIDE_PASSAGES } from "./eu_forest_guide_data.mjs";

export const OFFICIAL_CITATION_ORIGIN_VALUES = Object.freeze([
  "https://airviro.klab.ee",
  "https://atlex.ee",
  "https://andmed.stat.ee",
  "https://avaandmed.keskkonnaportaal.ee",
  "https://ec.europa.eu",
  "https://eea.europa.eu",
  "https://foresteurope.org",
  "https://geoportaal.maaamet.ee",
  "https://gsavalik.envir.ee",
  "https://ilmateenistus.ee",
  "https://keskkonnaagentuur.ee",
  "https://www.keskkonnaagentuur.ee",
  "https://keskkonnaamet.ee",
  "https://www.keskkonnaamet.ee",
  "https://keskkonnaandmed.envir.ee",
  "https://keskkonnaportaal.ee",
  "https://www.keskkonnaportaal.ee",
  "https://kliimaatlas.keskkonnaportaal.ee",
  "https://kliimaministeerium.ee",
  "https://www.kliimaministeerium.ee",
  "https://kese.envir.ee",
  "https://kotkas.envir.ee",
  "https://lva.keskkonnainfo.ee",
  "https://ohuseire.ee",
  "https://openknowledge.fao.org",
  "https://www.ohuseire.ee",
  "https://pakis.envir.ee",
  "https://proto.envir.ee",
  "https://register.keskkonnaportaal.ee",
  "https://register.metsad.ee",
  "https://rescue.ee",
  "https://rmk.ee",
  "https://tableau.envir.ee",
  "https://tallinn.ee",
  "https://tartu.ee",
  "https://terviseamet.ee",
  "https://www.atlex.ee",
  "https://www.eelis.ee",
  "https://eelis.ee",
  "https://loodusveeb.ee",
  "https://kaitsealad.ee",
  "https://www.kaitsealad.ee",
  "https://www.eea.europa.eu",
  "https://www.foresteurope.org",
  "https://www.ilmateenistus.ee",
  "https://www.riigiteataja.ee",
  "https://www.rescue.ee",
  "https://www.tallinn.ee",
  "https://www.terviseamet.ee",
]);

export const OFFICIAL_CITATION_ORIGINS = new Set(OFFICIAL_CITATION_ORIGIN_VALUES);

// Reviewed Estonian forest-owner support and advice links. The same publisher
// also hosts forums, application records and contact data. The exact string
// grants a public link only, not permission to fetch, crawl or copy its body.
// Variants with query strings, userinfo, fragments or extra paths are denied.
export const REVIEWED_NAVIGATION_CITATION_URL_VALUES = Object.freeze([
  "https://www.eramets.ee/toetused/",
  "https://www.eramets.ee/toetused/metsameede/",
  "https://www.eramets.ee/konsulentide_nimekiri/",
]);
const REVIEWED_NAVIGATION_CITATION_URLS = new Set(REVIEWED_NAVIGATION_CITATION_URL_VALUES);
// The Publications Office download handler identifies the edition in its
// query, not in a .pdf path. Only checked pages of this exact tuple are links;
// this is not an origin, redirect or network-fetch permission.
const REVIEWED_EU_GUIDE_CITATIONS = new Set(
  EU_FOREST_GUIDE_PASSAGES.map(({ page }) => `${EU_FOREST_GUIDE_META.pdfUrl}#page=${page}`),
);
export function isReviewedEuForestGuideCitation(value) {
  return typeof value === "string" && REVIEWED_EU_GUIDE_CITATIONS.has(value);
}

const UTF8_ENCODER = new TextEncoder();

// Transport validation and historical adapter fixtures remain independent of
// the current public publisher-selection policy.
// Statistics Estonia publishes its open data under CC BY-SA 4.0
// (https://creativecommons.org/licenses/by-sa/4.0/). Only the reviewed PXWeb
// adapters may mark a document with this licence: the marker is set in code,
// never taken from a crawled page, so a page cannot license itself in.
export const STATISTICS_OPEN_DATA_LICENCE = "CC-BY-SA-4.0";

export function publicSourceAllowed(document = {}) {
  const organization = String(document?.organization || "").trim();
  const statisticsOrganization = /\bStatistikaamet\b/iu.test(organization);
  let host = "";
  try {
    host = new URL(String(document?.url || "")).hostname;
  } catch {
    return !statisticsOrganization; // Citation boundaries independently reject invalid URLs.
  }
  if (!statisticsOrganization && !/(^|\.)stat\.ee$/iu.test(host)) return true;
  return document?.statisticsLicence === STATISTICS_OPEN_DATA_LICENCE;
}

export function officialCitationUrlEligibility(value) {
  if (typeof value !== "string" || value.length === 0 || UTF8_ENCODER.encode(value).byteLength > 2_000) {
    return { eligible: false, reason: "invalid-url-length" };
  }
  if (value !== value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) {
    return { eligible: false, reason: "invalid-url-characters" };
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return { eligible: false, reason: "invalid-url" };
  }
  if (url.protocol !== "https:") return { eligible: false, reason: "https-required" };
  if (url.username || url.password) return { eligible: false, reason: "credentials-forbidden" };
  if (isReviewedEuForestGuideCitation(value)) {
    return { eligible: true, reason: "reviewed-eu-guide-page", url };
  }
  if (REVIEWED_NAVIGATION_CITATION_URLS.has(value)) {
    return { eligible: true, reason: "reviewed-navigation-url", url };
  }
  if (!OFFICIAL_CITATION_ORIGINS.has(url.origin)) {
    return { eligible: false, reason: "unapproved-citation-origin" };
  }
  return { eligible: true, reason: "approved-citation-origin", url };
}
