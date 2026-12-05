import { createHash } from "node:crypto";
import { databaseEnabled, withDatabaseClient } from "./database.mjs";
import { requestApprovedPublicHttpsBytes, validateApprovedPublicHttpsUrl } from "./public-https.mjs";
import { extractPdfPages, isPdfContentType } from "./pdf_extraction.mjs";
import {
  boundedText,
  cleanText,
  corpusOriginsForUrl,
  CORPUS_HTTPS_ORIGINS,
  hash,
  extractReadablePage,
  hydrationResourceMatches,
  OFFICIAL_HOSTS,
} from "./corpus_document_parsing.mjs";
import { sourceResourceKey, SOURCE_IDENTITY_VERSION } from "./source-identity.mjs";
import { observeSourcePolicy } from "./source_policy.mjs";
import { sourcePermissionChange } from "./source_policy_transition.mjs";
import { corpusListingWindows, invalidateAfterHydrationAttempt } from "./corpus_listing_state.mjs";
import {
  APPROVED_PAGE_REFRESH_DAYS,
  CORPUS_MAX_BYTES,
  corpusPolicyWitnessSql,
  ensureCorpusSchema,
  readCorpusCapacity,
  startCorpusIndexBackfill,
  throwIfCorpusAborted,
  withCorpusCapacityTransaction,
} from "./corpus_storage.mjs";
import {
  assertPortalRobotsAllowed,
  fetchCorpusText,
  MAX_FETCH_BYTES,
  portalRobotsRedirectGate,
} from "./corpus_fetch.mjs";

async function priorHydrationPolicy(client, url) {
  const result = await client.query(`
    SELECT document.source_key, document.metadata, document.body_index_allowed,
           document.is_available, (document.content <> '' OR document.summary <> '') AS has_copy,
           ${corpusPolicyWitnessSql("document")} AS policy_valid
    FROM practice_corpus_documents AS document
    WHERE document.canonical_url = $1
    FOR UPDATE
  `, [url]);
  return result.rows[0] || null;
}


function invalidateAfterHydrationChange(change, forcePager = false) {
  if (change === "policy") corpusListingWindows.clear({ sourcePolicyChanged: true });
  else if (forcePager || change === "pager") corpusListingWindows.clear();
  else corpusListingWindows.clearFreshness();
}

async function persistHydrationRestriction(client, url, sql, parameters) {
  const outcome = await withCorpusCapacityTransaction(client, async () => {
    const previous = await priorHydrationPolicy(client, url);
    if (!previous) return { changed: false, change: "none" };
    const result = await client.query(sql, parameters);
    return {
      changed: result.rowCount > 0,
      change: sourcePermissionChange(previous, null, false),
    };
  });
  if (outcome.changed) invalidateAfterHydrationChange(outcome.change, true);
  return outcome.changed;
}

// The denial and its retry marker commit together. Do not mark the same
// attempt again, which could mistake the new denied policy for an old copy.
const HYDRATION_RESTRICTION_STORED = Symbol("hydration-restriction-stored");


export async function persistHydratedCorpusDocument(
  client,
  {
    url,
    title,
    content,
    contentHash,
    metadata,
    runId,
    publishedAt = null,
    organization = "",
    fetchedAt = null,
  },
  { signal, maximumBytes = CORPUS_MAX_BYTES } = {},
) {
  const byteCeiling = Math.max(0, Math.trunc(Number(maximumBytes) || 0));
  throwIfCorpusAborted(signal);
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout = '10000ms'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('practice-corpus-retention-capacity'))");
    const previous = await priorHydrationPolicy(client, url);
    if (!previous) {
      await client.query("COMMIT");
      return false;
    }
    const updated = await client.query(`
      UPDATE practice_corpus_documents AS document
      SET title = CASE WHEN $2 <> '' THEN $2 ELSE title END,
          source_key = 'official-page-hydration',
          summary = LEFT($3, 500),
          content = $3,
          topics = ARRAY[]::TEXT[],
          content_hash = $4,
          -- A successful read replaces the failure marker: from here the stored
          -- body and its fetched_at are the record of the last attempt. Keeping
          -- an old or unreadable marker would withhold citation rights from a
          -- body that was just read, and would make the row look retryable on
          -- every backlog pass.
          metadata = (metadata - 'robots_noindex' - 'hydration_attempted_at') || $5::JSONB,
          metadata_quality = GREATEST(metadata_quality, 3),
          published_at = COALESCE($7::DATE, published_at),
          published_label = CASE WHEN $7::DATE IS NOT NULL THEN to_char($7::DATE, 'DD.MM.YYYY') ELSE published_label END,
          organization = CASE WHEN $8 <> '' THEN $8 ELSE organization END,
          -- The policy of this read is bound to this instant: a later failed
          -- attempt moves fetched_at, so the older policy stops matching and the
          -- body it described loses its evidence standing.
          fetched_at = COALESCE($9::TIMESTAMPTZ, NOW()),
          last_seen_at = NOW(),
          last_seen_run = COALESCE($6::BIGINT, last_seen_run),
          is_available = TRUE
      WHERE canonical_url = $1
      RETURNING document.id, document.metadata->'source_policy' AS next_policy,
                ${corpusPolicyWitnessSql("document")} AS next_policy_valid
    `, [url, title, content, contentHash, JSON.stringify({
      ...(typeof metadata === "string" ? JSON.parse(metadata) : metadata),
      sourceResourceKey: sourceResourceKey(url),
      sourceIdentityVersion: SOURCE_IDENTITY_VERSION,
    }), runId, publishedAt, organization, fetchedAt]);
    throwIfCorpusAborted(signal);
    if (!updated.rowCount) {
      await client.query("COMMIT");
      return false;
    }
    // Measure the actual replacement, including the generated search vector,
    // while the shared capacity lock excludes every insert and hydration in
    // every replica. Rollback makes an over-cap update completely invisible.
    const capacity = await readCorpusCapacity(client);
    throwIfCorpusAborted(signal);
    if (capacity.totalBytes > byteCeiling) {
      await client.query("ROLLBACK");
      return false;
    }
    const change = sourcePermissionChange(
      previous, updated.rows[0].next_policy, updated.rows[0].next_policy_valid,
    );
    await client.query("COMMIT");
    invalidateAfterHydrationChange(change);
    return true;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

export async function recordCorpusHydrationAttempt(client, urls = [], metadata = {}, options = {}) {
  const candidates = [...new Set(urls.map((url) => String(url || "")).filter(Boolean))];
  if (!candidates.length) return { rowCount: 0, possiblyRevoked: false };
  // Classify and lock the old row in the same transaction as the attempt.
  // Unwitnessed legacy text is never admitted evidence; a policy, unknown
  // metadata, a stored permission or a reviewed seed must fail closed.
  const result = await withCorpusCapacityTransaction(client, () => client.query(`
    WITH affected AS MATERIALIZED (
      SELECT id,
             (source_key = 'reviewed-catalogue-source'
               OR body_index_allowed IS TRUE
               OR jsonb_typeof(metadata) IS DISTINCT FROM 'object'
               OR metadata ? 'source_policy'
               OR jsonb_typeof($2::JSONB) IS DISTINCT FROM 'object'
               OR ($2::JSONB - 'pdf_status') <> '{}'::JSONB) AS possibly_revoked
      FROM practice_corpus_documents
      WHERE canonical_url = ANY($1::TEXT[])
      FOR UPDATE
    ), updated AS (
      UPDATE practice_corpus_documents AS document
      SET fetched_at = NOW(),
          metadata = document.metadata || jsonb_build_object('hydration_attempted_at', NOW()) || $2::JSONB
      FROM affected
      WHERE document.id = affected.id
      RETURNING affected.possibly_revoked
    )
    SELECT COUNT(*)::INTEGER AS row_count,
           COALESCE(BOOL_OR(possibly_revoked), FALSE) AS possibly_revoked
    FROM updated
  `, [candidates, JSON.stringify(metadata)]), options);
  if (typeof result === "symbol" && options.lockMode === "try") {
    return { rowCount: 0, possiblyRevoked: false };
  }
  const row = result?.rows?.[0];
  if (!row || !Number.isInteger(row.row_count) || typeof row.possibly_revoked !== "boolean") {
    throw new Error("Invalid corpus hydration attempt result");
  }
  return {
    rowCount: row.row_count,
    possiblyRevoked: row.possibly_revoked,
  };
}

export function corpusHydrationCandidates(urls = []) {
  return [...new Set(urls)].filter((url) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port
        && OFFICIAL_HOSTS.has(parsed.hostname)
        && !/\.(?:pdf|xlsx?|docx?|zip|csv)$/iu.test(parsed.pathname);
    } catch {
      return false;
    }
  });
}

export function corpusPdfHydrationCandidates(urls = []) {
  return [...new Set(urls)].filter((url) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port
        && OFFICIAL_HOSTS.has(parsed.hostname)
        && /\.pdf$/iu.test(parsed.pathname);
    } catch {
      return false;
    }
  });
}
function responseHeaderInstances(headers, name) {
  if (!headers || typeof headers !== "object") return [];
  const key = Object.keys(headers).find((entry) => entry.toLocaleLowerCase("en") === name);
  if (key === undefined) return [];
  const value = headers[key];
  if (Array.isArray(value)) return value.map((entry) => String(entry ?? ""));
  if (value === undefined || value === null) return [];
  return [String(value)];
}

// Background PDF indexing. The bytes go through the same approved transport and
// the robots gate settles before any request, so a disallowed source costs
// nothing. Only a full extraction becomes a document: every non success status
// the extractor reports returns no document and no permission, which is how a
// partial or textless read is kept out of the index instead of being described
// as complete.
export async function hydrateCorpusPdfSource(url, {
  observedAt = new Date().toISOString(),
  robotsObservation = null,
  title = "",
  requestBytes = requestApprovedPublicHttpsBytes,
  extractPages = extractPdfPages,
  signal,
  maximumBytes = MAX_FETCH_BYTES,
  maximumPages,
  maximumTextBytes,
  timeoutMs,
  limiter,
  lookupImpl,
  requestImpl,
  assertRedirectAllowed = portalRobotsRedirectGate,
} = {}) {
  const requestedUrl = validateApprovedPublicHttpsUrl(url, CORPUS_HTTPS_ORIGINS).toString();
  const origin = new URL(requestedUrl).origin;
  let robots = robotsObservation;
  if (!robots) {
    try {
      await assertPortalRobotsAllowed(requestedUrl, { signal, lookupImpl, requestImpl });
      robots = { status: "allowed", origin, checkedAt: observedAt };
    } catch (error) {
      if (error?.code === "CORPUS_ROBOTS_DISALLOWED") {
        return { status: "denied", policy: null, document: null, detail: "robots", pageCount: null };
      }
      return {
        status: "robots-unreadable",
        policy: null,
        document: null,
        detail: error?.message || "robots",
        pageCount: null,
      };
    }
  }
  if (!["allowed", "absent"].includes(String(robots.status || ""))) {
    return { status: "denied", policy: null, document: null, detail: "robots", pageCount: null };
  }

  const response = await requestBytes(requestedUrl, {
    approvedOrigins: corpusOriginsForUrl(requestedUrl),
    headers: { Accept: "application/pdf,application/x-pdf" },
    signal,
    maximumBytes: Math.max(1_024, Math.min(Number(maximumBytes) || MAX_FETCH_BYTES, MAX_FETCH_BYTES)),
    maximumRedirects: 3,
    lookupImpl,
    requestImpl,
    assertRedirectAllowed,
  });
  if (!(Number(response.status) >= 200 && Number(response.status) < 300)) {
    return {
      status: "fetch-failed",
      policy: null,
      document: null,
      detail: `status ${Number(response.status) || 0}`,
      pageCount: null,
    };
  }
  const finalUrl = validateApprovedPublicHttpsUrl(
    response.url || requestedUrl,
    corpusOriginsForUrl(requestedUrl),
  ).toString();
  // A same-origin redirect may name a different resource, and a PDF body is
  // never promoted under the pre-redirect row.
  if (!hydrationResourceMatches(requestedUrl, finalUrl)) {
    return {
      status: "resource-changed",
      policy: null,
      document: null,
      detail: "redirect target is not this resource",
      pageCount: null,
    };
  }
  const headerInstances = responseHeaderInstances(response.headers, "x-robots-tag");
  const contentType = responseHeaderInstances(response.headers, "content-type")[0] || "";
  if (!isPdfContentType(contentType)) {
    return {
      status: "unsupported-content-type",
      policy: null,
      document: null,
      detail: contentType.slice(0, 120),
      pageCount: null,
    };
  }

  const extraction = await extractPages(response.body, {
    contentType,
    signal,
    maximumPages,
    maximumTextBytes,
    timeoutMs,
    limiter,
  });
  if (extraction?.status !== "ok") {
    return {
      status: String(extraction?.status || "failed"),
      policy: null,
      document: null,
      detail: extraction?.detail ?? null,
      pageCount: Number.isInteger(extraction?.pageCount) ? extraction.pageCount : null,
    };
  }

  // Page breaks are the locator this module publishes, so the assembled body
  // keeps one space between pages and every locator addresses the stored text.
  let content = "";
  let indexedPages = 0;
  const pageLocators = [];
  for (const page of extraction.pages) {
    const text = cleanText(page.text);
    if (text === "") continue;
    if (content !== "") content += " ";
    const start = content.length;
    content += text;
    indexedPages += 1;
    pageLocators.push({
      pageNumber: Number(page.pageNumber) || indexedPages,
      start,
      end: content.length,
    });
  }
  if (content === "") {
    return {
      status: "textless",
      policy: null,
      document: null,
      detail: null,
      pageCount: Number.isInteger(extraction.pageCount) ? extraction.pageCount : 0,
    };
  }

  const bodyHash = createHash("sha256").update(response.body).digest("hex");
  const policy = observeSourcePolicy({
    requestedUrl,
    finalUrl,
    observedAt,
    contentKind: "fetched-pdf",
    bodyHash,
    artifactHash: createHash("sha256").update(content).digest("hex"),
    robotsObservation: {
      status: robots.status,
      origin: robots.origin || origin,
      checkedAt: robots.checkedAt || observedAt,
    },
    html: "",
    headerInstances,
  });
  const retained = policy.use.retainBody;
  const pageCount = Number.isInteger(extraction.pageCount) && extraction.pageCount > 0
    ? extraction.pageCount
    : indexedPages;
  const pdf = {
    pageCount,
    indexedPages,
    // A complete extraction covers exactly the pages the document declares.
    complete: extraction.pages.length === pageCount,
    extractorVersion: extraction.extractorVersion ?? null,
    retained,
  };
  const document = {
    url: finalUrl,
    requestedUrl,
    title: boundedText(title, 500),
    content: retained ? content : "",
    contentHash: hash(retained ? content : ""),
    publishedAt: null,
    organization: "",
    observedAt,
    retained,
    pageLocators: retained ? pageLocators : [],
    pdf,
    metadata: {
      hydrated: true,
      source_kind: "official-pdf-hydration",
      source_policy: policy,
      source_body_hash: bodyHash,
      pdf,
      page_locators: retained ? pageLocators : [],
      retained,
    },
  };
  return { status: "indexed", policy, document, detail: null, pageCount };
}

// Failure diagnostics stay aggregate and bounded. A category is a fixed label
// from this list, never a URL, a hostname, a body fragment or an exception
// message, so a stored run can be triaged without keeping publisher data or
// personal data around.
export const CORPUS_FAILURE_CATEGORIES = Object.freeze([
  "aborted",
  "busy",
  "content-type",
  "database",
  "dns",
  "extraction",
  "http-status",
  "network",
  "parse",
  "resource-changed",
  "robots-disallowed",
  "robots-unreadable",
  "timeout",
  "tls",
  "too-large",
  "unknown",
]);

export function corpusFailureCounters() {
  return Object.fromEntries(CORPUS_FAILURE_CATEGORIES.map((category) => [category, 0]));
}

export function addCorpusFailure(counters, category) {
  if (!counters || typeof counters !== "object") return counters;
  const key = CORPUS_FAILURE_CATEGORIES.includes(category) ? category : "unknown";
  counters[key] = Number(counters[key] || 0) + 1;
  return counters;
}

export function corpusFailureCategory(error) {
  const code = String(error?.code || "").toUpperCase();
  const name = String(error?.name || "");
  const message = String(error?.message || "");
  if (code === "CORPUS_ROBOTS_DISALLOWED") return "robots-disallowed";
  if (name === "AbortError" || code === "ABORT_ERR" || code === "ABORTED") return "aborted";
  if (code === "ETIMEDOUT" || /time[d ]?\s?out/iu.test(message)) return "timeout";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "dns";
  if (/CERT|TLS|SSL/u.test(code) || /certificate|\btls\b|\bssl\b/iu.test(message)) return "tls";
  if (/ECONN|EHOSTUNREACH|ENETUNREACH|EPIPE/u.test(code)) return "network";
  if (/^Corpus source returned \d+/u.test(message)) return "http-status";
  if (/too large|exceeds the configured byte/iu.test(message)) return "too-large";
  if (/content type|not a PDF|invalid-signature/iu.test(message)) return "content-type";
  if (/redirect|not this resource/iu.test(message)) return "resource-changed";
  if (/robots/iu.test(message)) return "robots-unreadable";
  if (/\bpg_\b|postgres|relation|constraint|database/iu.test(`${code} ${message}`)) return "database";
  if (/sitemap|parse|XML/iu.test(`${code} ${message}`)) return "parse";
  return "unknown";
}

// A PDF extractor status is already a closed vocabulary, and it is folded into
// the same bounded set so one run report has one shape.
export function pdfFailureCategory(status) {
  switch (String(status || "")) {
    case "aborted": return "aborted";
    case "busy": return "busy";
    case "timeout": return "timeout";
    case "too-large":
    case "text-too-large": return "too-large";
    case "invalid-signature":
    case "unsupported-content-type": return "content-type";
    case "robots-unreadable":
    case "denied": return "robots-unreadable";
    case "fetch-failed": return "http-status";
    case "resource-changed": return "resource-changed";
    case "encrypted":
    case "corrupt":
    case "textless":
    case "too-many-pages":
    case "unavailable":
    case "extraction": return "extraction";
    default: return "unknown";
  }
}

function compareHydrationRows(left, right, backlog) {
  if (Number(left.priority) !== Number(right.priority)) {
    return Number(left.priority) - Number(right.priority);
  }
  if (backlog) {
    for (const key of ["source_order", "news_order", "portal_order", "guide_order"]) {
      if (Number(left[key]) !== Number(right[key])) return Number(left[key]) - Number(right[key]);
    }
    const fetchedOrder = Number(left.fetched_at_us) - Number(right.fetched_at_us);
    if (fetchedOrder) return fetchedOrder;
    const leftPublished = left.published_at ? Date.parse(left.published_at) : null;
    const rightPublished = right.published_at ? Date.parse(right.published_at) : null;
    if (leftPublished === null || rightPublished === null) {
      if (leftPublished === rightPublished) return Number(right.id) - Number(left.id);
      return leftPublished === null ? 1 : -1;
    }
    return rightPublished - leftPublished || Number(right.id) - Number(left.id);
  }
  const leftPosition = left.candidate_order === null ? Number.POSITIVE_INFINITY : Number(left.candidate_order);
  const rightPosition = right.candidate_order === null ? Number.POSITIVE_INFINITY : Number(right.candidate_order);
  return leftPosition - rightPosition
    || Number(left.fetched_at_us) - Number(right.fetched_at_us)
    || Number(left.position) - Number(right.position);
}

export function buildHydrationCandidateQuery({ backlog = false, htmlOnly = false, pdfOnly = false, reserveRefresh = false } = {}) {
  const reserve = backlog && htmlOnly && reserveRefresh;
  const policy = corpusPolicyWitnessSql("document");
  const unwitnessed = `(NOT (document.metadata ? 'source_policy') OR NOT ${policy})`;
  const priority = backlog
    ? `CASE WHEN document.content = '' THEN 0 WHEN document.content <> '' AND ${unwitnessed} THEN 1 ELSE 2 END`
    : `CASE
        WHEN document.content = '' AND NOT (document.metadata ? 'hydration_attempted_at') THEN 0
        WHEN document.content = '' THEN 1
        WHEN NOT ${policy} THEN 2
        ELSE 3
      END`;
  const candidateOrder = backlog
    ? "NULL::BIGINT"
    : `CASE
        WHEN document.content = '' AND NOT (document.metadata ? 'hydration_attempted_at') THEN candidates.position
        WHEN NOT ${policy} THEN candidates.position
        ELSE NULL
      END`;
  const scope = backlog
    ? [
      "document.is_available = TRUE",
      "document.source_key IN ('portal-sitemap', 'portal-catalog', 'official-sitemap', 'official-live-search', 'official-page-hydration')",
      "NOT (document.metadata ? 'robots_noindex')",
    ]
    : ["(document.is_available = TRUE OR document.metadata->>'robots_noindex' = 'true')"];
  // Classify the path, not a filename mentioned in a query or fragment.
  const urlPath = "split_part(split_part(document.canonical_url, '#', 1), '?', 1)";
  if (htmlOnly) scope.push(`${urlPath} !~* '\\.(?:pdf|xlsx?|docx?|zip|csv)$'`);
  if (pdfOnly) scope.push(`${urlPath} ~* '\\.pdf$'`);
  const due = backlog ? `AND (
    attempt.attempted_at IS NULL OR attempt.attempted_at < NOW() - INTERVAL '7 days'
  ) AND (
    document.content = ''
    OR (document.content <> '' AND ${unwitnessed})
    OR document.source_key IN ('official-sitemap', 'official-live-search')
    OR (document.source_key = 'official-page-hydration'
      AND document.metadata->>'source_kind' IS DISTINCT FROM 'official-page-hydration')
    OR document.fetched_at < NOW() - make_interval(days => ${APPROVED_PAGE_REFRESH_DAYS})
    OR (attempt.attempted_at >= document.fetched_at
      AND attempt.attempted_at < NOW() - INTERVAL '7 days')
  )` : "";
  const order = backlog
    ? `priority ASC, source_order ASC, news_order ASC, portal_order ASC, guide_order ASC,
        fetched_at ASC, published_at DESC NULLS LAST, id DESC`
    : `priority ASC, candidate_order ASC NULLS LAST, fetched_at ASC, position ASC`;
  const sourcePolicy = "document.metadata->'source_policy'";
  const directives = `${sourcePolicy}->'directives'`;
  // Priority 2 already means a nonempty body with a matching policy witness.
  // The reserved lane is narrower than repair, including for known copy denials.
  const refreshEligibility = reserve ? `,
           CASE WHEN document.row_priority = 2
             AND document.source_key = 'official-page-hydration'
             AND document.source_tier = 'official'
             AND document.metadata->>'source_kind' = 'official-page-hydration'
             AND document.metadata->'hydrated' = 'true'::JSONB
             AND ${sourcePolicy}->>'contentKind' = 'fetched-html'
             AND ${sourcePolicy}->>'bodyHash' = document.metadata->>'source_body_hash'
             AND ${sourcePolicy}->'use'->'answerEvidence' = 'true'::JSONB
             AND ${sourcePolicy}->'use'->'retainBody' = 'true'::JSONB
             AND (${directives}->'maxSnippetChars' = 'null'::JSONB OR ${directives}->'maxSnippetChars' >= '80'::JSONB)
             AND document.fetched_at < NOW() - make_interval(days => ${APPROVED_PAGE_REFRESH_DAYS})
             AND (NOT (document.metadata ? 'hydration_attempted_at') OR document.row_attempted_at < document.fetched_at)
             AND CASE WHEN ${directives}->>'unavailableAfter' IS NULL THEN TRUE
                      WHEN pg_input_is_valid(${directives}->>'unavailableAfter', 'timestamptz')
                        THEN (${directives}->>'unavailableAfter')::TIMESTAMPTZ > NOW()
                      ELSE FALSE END
             THEN char_length(substring(document.content FROM 1 FOR 80)) = 80 ELSE FALSE END AS refresh_eligible` : "";
  const columns = `canonical_url, fetched_at, fetched_at_us, published_at, id, position, priority,
         candidate_order, source_order, news_order, portal_order, guide_order`;
  // Both top-N selections reuse the same at most 500 inputs for this query.
  // Keeping the full ordinary head makes unused reservation slots free to fill.
  const selection = reserve
    ? `(SELECT ${columns}, FALSE AS reserved_refresh FROM ranked ORDER BY ${order} LIMIT $2)
       UNION ALL
       (SELECT ${columns}, TRUE AS reserved_refresh FROM ranked WHERE refresh_eligible
        ORDER BY fetched_at ASC, id ASC LIMIT $3)`
    : `SELECT ${columns} FROM ranked ORDER BY ${order} LIMIT $2`;
  return `WITH candidates AS (
    SELECT canonical_url, position
    FROM unnest($1::TEXT[]) WITH ORDINALITY AS candidate(canonical_url, position)
  ), ranked AS ${reserve ? "MATERIALIZED " : ""}(
    SELECT document.canonical_url, document.fetched_at,
           (extract(epoch from document.fetched_at) * 1000000)::BIGINT AS fetched_at_us,
           document.published_at, document.id,
           candidates.position, document.row_priority AS priority,
           document.row_candidate_order AS candidate_order,
           CASE WHEN document.source_key = 'official-page-hydration' THEN 0 ELSE 1 END AS source_order,
           CASE WHEN document.canonical_url ~ '/(uudised|teemad)/' THEN 0 ELSE 1 END AS news_order,
           CASE WHEN document.canonical_url LIKE 'https://keskkonnaportaal.ee/%'
             OR document.canonical_url LIKE 'https://www.keskkonnaportaal.ee/%' THEN 0 ELSE 1 END AS portal_order,
           CASE WHEN document.canonical_url ~ '/(?:juhend|juhised|kasiraamat|kkk|kysimused|teemad|keskkonnakasutus|jaatmed|vesi|valisohk|kliima|radoon|hallitus|metsloom|loomahaig)' THEN 0 ELSE 1 END AS guide_order${refreshEligibility}
    FROM candidates
    CROSS JOIN LATERAL (
      SELECT document.*, ${priority} AS row_priority,
             ${candidateOrder} AS row_candidate_order${reserve ? ", attempt.attempted_at AS row_attempted_at" : ""}
      FROM practice_corpus_documents document
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN pg_input_is_valid(document.metadata->>'hydration_attempted_at', 'timestamptz')
            THEN (document.metadata->>'hydration_attempted_at')::TIMESTAMPTZ
          ELSE NULL
        END AS attempted_at
      ) AS attempt
      WHERE document.canonical_url = candidates.canonical_url
        AND ${scope.join(" AND ")}
        ${due}
      LIMIT 1
    ) AS document
  )
  ${selection}`;
}

export async function selectHydrationCandidates(client, rawCandidates, safeLimit, {
  preselected = false,
  backlog = false,
  htmlOnly = false,
  pdfOnly = false,
  reserveRefresh = false,
} = {}) {
  const limit = Math.max(0, Math.trunc(Number(safeLimit) || 0));
  if (!limit) return [];
  if (preselected) return [...new Set(rawCandidates)].slice(0, limit);
  const selected = [];
  // Give one fifth to refresh, keeping at least one ordinary slot when small.
  const quota = backlog && htmlOnly && reserveRefresh && limit > 1 ? Math.max(1, Math.floor(limit / 5)) : 0;
  const refreshes = quota ? [] : null;
  const sliceSize = 500;
  const query = buildHydrationCandidateQuery({ backlog, htmlOnly, pdfOnly, reserveRefresh: quota > 0 });
  for (let offset = 0; offset < rawCandidates.length; offset += sliceSize) {
    const parameters = [rawCandidates.slice(offset, offset + sliceSize), limit];
    if (quota) parameters.push(quota);
    const result = await client.query(query, parameters);
    for (const row of result.rows) {
      if (row.reserved_refresh) refreshes.push(row);
      else selected.push({ ...row, position: Number(row.position) + offset });
    }
    selected.sort((left, right) => compareHydrationRows(left, right, backlog));
    if (selected.length > limit) selected.length = limit;
    if (refreshes) {
      refreshes.sort((left, right) => Number(left.fetched_at_us) - Number(right.fetched_at_us) || Number(left.id) - Number(right.id));
      if (refreshes.length > quota) refreshes.length = quota;
    }
  }
  if (refreshes?.length) {
    const urls = new Set(refreshes.map((row) => row.canonical_url));
    for (const row of selected) {
      if (urls.size === limit) break;
      urls.add(row.canonical_url);
    }
    return [...urls];
  }
  return selected.map((row) => row.canonical_url);
}

async function listHydrationCandidateUrls(client) {
  const urls = [];
  let afterId = 0;
  for (;;) {
    const result = await client.query(`
      SELECT id, canonical_url
      FROM practice_corpus_documents
      WHERE id > $1
        AND is_available = TRUE
        AND source_key IN ('portal-sitemap', 'portal-catalog', 'official-sitemap', 'official-live-search', 'official-page-hydration')
        AND NOT (metadata ? 'robots_noindex')
      ORDER BY id ASC
      LIMIT 500
    `, [afterId]);
    if (!result.rows.length) break;
    for (const row of result.rows) urls.push(row.canonical_url);
    afterId = Number(result.rows.at(-1).id);
  }
  return urls;
}

// The PDF pass runs after the page pass, one document at a time, because a
// converter is the expensive part of the run and the extractor already bounds
// how many may run at once.
export async function hydratePdfUrls(client, urls, runId, {
  limit = 0,
  delayMs = 400,
  onProgress,
} = {}) {
  const rawCandidates = corpusPdfHydrationCandidates(urls);
  const safeLimit = Math.max(0, Number(limit) || 0);
  if (!safeLimit || !rawCandidates.length) {
    return { hydrated: 0, skipped: 0, errors: 0, errorCategories: corpusFailureCounters() };
  }
  const candidates = await selectHydrationCandidates(client, rawCandidates, safeLimit, { pdfOnly: true });
  let hydrated = 0;
  let skipped = 0;
  let errors = 0;
  const errorCategories = corpusFailureCounters();
  for (const [index, url] of candidates.entries()) {
    try {
      const result = await hydrateCorpusPdfSource(url, { observedAt: new Date().toISOString(), assertRedirectAllowed: portalRobotsRedirectGate });
      if (result.status !== "indexed" || !result.document) {
        skipped += 1;
        addCorpusFailure(errorCategories, pdfFailureCategory(result.status));
        // A failed or refused read is an attempt, so the older body keeps its
        // bytes but loses the match with its policy and stops being evidence.
        const attempt = await recordCorpusHydrationAttempt(client, [url], { pdf_status: result.status });
        invalidateAfterHydrationAttempt(attempt);
      } else if (result.policy?.directives?.noindex) {
        skipped += 1;
        await persistHydrationRestriction(client, url, `
          UPDATE practice_corpus_documents
          SET content = '', content_hash = $2, is_available = FALSE,
              fetched_at = $4::TIMESTAMPTZ,
              metadata = metadata || $3::JSONB
          WHERE canonical_url = $1
        `, [
          url,
          hash(JSON.stringify([url, "pdf-noindex"])),
          JSON.stringify({
            robots_noindex: true,
            pdf_status: "noindex",
            source_policy: result.policy,
          }),
          result.document.observedAt,
        ]);
      } else {
        const stored = await persistHydratedCorpusDocument(client, {
          url,
          title: result.document.title,
          content: result.document.content,
          contentHash: result.document.contentHash,
          publishedAt: result.document.publishedAt,
          organization: result.document.organization,
          fetchedAt: result.document.observedAt,
          metadata: JSON.stringify({ ...result.document.metadata, pdf_status: "indexed" }),
          runId,
        });
        if (stored) hydrated += 1;
        else skipped += 1;
      }
    } catch (error) {
      errors += 1;
      addCorpusFailure(errorCategories, corpusFailureCategory(error));
    }
    onProgress?.({ stage: "pdf", completed: index + 1, total: candidates.length, hydrated, skipped, errors });
    if (index + 1 < candidates.length && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return { hydrated, skipped, errors, errorCategories };
}

export async function hydrateUrls(client, urls, runId, { limit = 0, concurrency = 2, delayMs = 2_000, onProgress, preselected = false } = {}) {
  const rawCandidates = corpusHydrationCandidates(urls);
  const safeLimit = Math.max(0, Number(limit) || 0);
  if (!safeLimit || !rawCandidates.length) return { hydrated: 0, skipped: 0, errors: 0 };
  const candidates = await selectHydrationCandidates(client, rawCandidates, safeLimit, { preselected, htmlOnly: true });
  let hydrated = 0;
  let skipped = 0;
  let errors = 0;
  const errorCategories = corpusFailureCounters();
  let databaseMutationQueue = Promise.resolve();
  const serializeDatabaseMutation = (operation) => {
    const queued = databaseMutationQueue.then(operation, operation);
    databaseMutationQueue = queued.catch(() => undefined);
    return queued;
  };
  for (let offset = 0; offset < candidates.length; offset += concurrency) {
    const batch = candidates.slice(offset, offset + concurrency);
    const results = await Promise.allSettled(batch.map(async (url) => {
      const observedAt = new Date().toISOString();
      await assertPortalRobotsAllowed(url);
      // The transport may follow an approved same-resource redirect from the
      // publisher's bare host to its www host; the gate settles the destination
      // origin's own policy before that destination is requested.
      const response = await fetchCorpusText(url, {
        retries: 1,
        assertRedirectAllowed: portalRobotsRedirectGate,
      });
      if (!response.contentType.includes("text/html")) return false;
      // The transport may follow only approved HTTPS origins, but a same-origin
      // redirect can still name a different resource. Never promote that body
      // under the pre-redirect row's title, organization, category, or URL.
      if (!hydrationResourceMatches(url, response.finalUrl)) return false;
      const extracted = extractReadablePage(response.text, url);
      // The policy is observed for this exact response and stored with the body,
      // so the decision can be rechecked later without holding the page.
      const policy = observeSourcePolicy({
        requestedUrl: url,
        finalUrl: response.finalUrl,
        observedAt,
        contentKind: "fetched-html",
        bodyHash: hash(response.text),
        artifactHash: hash(extracted.content),
        robotsObservation: {
          status: "allowed",
          origin: new URL(url).origin,
          checkedAt: observedAt,
        },
        html: response.text,
        headerInstances: response.robotsTags,
      });
      if (policy.directives.noindex) {
        const stored = await serializeDatabaseMutation(() => persistHydrationRestriction(client, url, `
          UPDATE practice_corpus_documents
          SET content = '', content_hash = $2, is_available = FALSE, fetched_at = $4::TIMESTAMPTZ,
              metadata = metadata || $3::JSONB
          WHERE canonical_url = $1
        `, [
          url,
          hash(JSON.stringify([url, "robots-noindex"])),
          JSON.stringify({ robots_noindex: true, hydration_attempted_at: observedAt, source_policy: policy }),
          observedAt,
        ]));
        return stored ? HYDRATION_RESTRICTION_STORED : false;
      }
      if (!policy.use.retainBody) {
        // noarchive: the page stays discoverable, but no copy of its body is
        // kept, so there is nothing here that could be quoted later.
        const stored = await serializeDatabaseMutation(() => persistHydrationRestriction(client, url, `
          UPDATE practice_corpus_documents
          SET content = '', summary = '', content_hash = $2, is_available = TRUE,
              fetched_at = $4::TIMESTAMPTZ,
              metadata = (metadata - 'robots_noindex' - 'hydration_attempted_at') || $3::JSONB
          WHERE canonical_url = $1
        `, [
          url,
          hash(JSON.stringify([url, "no-retained-body"])),
          JSON.stringify({ hydrated: true, retained: false, hydration_attempted_at: observedAt, source_policy: policy }),
          observedAt,
        ]));
        return stored ? HYDRATION_RESTRICTION_STORED : false;
      }
      if (extracted.content.length < 80) return false;
      return serializeDatabaseMutation(() => persistHydratedCorpusDocument(client, {
        url,
        title: extracted.title,
        content: extracted.content,
        publishedAt: extracted.publishedAt,
        organization: extracted.organization,
        contentHash: hash(extracted.content),
        fetchedAt: observedAt,
        metadata: JSON.stringify({
          hydrated: true,
          source_kind: "official-page-hydration",
          source_updated_at: extracted.updatedAt,
          source_body_hash: hash(response.text),
          source_policy: policy,
        }),
        runId,
      }));
    }));
    hydrated += results.filter((result) => result.status === "fulfilled" && result.value === true).length;
    skipped += results.filter((result) => result.status === "fulfilled" && result.value !== true).length;
    errors += results.filter((result) => result.status === "rejected").length;
    for (const result of results) {
      if (result.status === "rejected") {
        addCorpusFailure(errorCategories, corpusFailureCategory(result.reason));
      }
    }
    const notHydrated = results.flatMap((result, index) => (
      result.status === "fulfilled" && (result.value === true || result.value === HYDRATION_RESTRICTION_STORED)
        ? [] : [batch[index]]
    ));
    if (notHydrated.length) {
      const attempt = await recordCorpusHydrationAttempt(client, notHydrated);
      invalidateAfterHydrationAttempt(attempt);
    }
    onProgress?.({ stage: "hydrate", completed: Math.min(offset + batch.length, candidates.length), total: candidates.length, hydrated, skipped, errors });
    if (offset + concurrency < candidates.length && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return { hydrated, skipped, errors, errorCategories };
}

export function corpusBackfillHydrateLimit(value = process.env.CORPUS_BACKFILL_HYDRATE_LIMIT) {
  const parsed = Number(value);
  return Math.max(0, Math.min(Number.isFinite(parsed) && String(value ?? "").trim() !== "" ? parsed : 300, 1_000));
}

// Hydrate missing bodies and repair provenance overwritten by older sitemap
// merges. Damaged rows remain route-only until a new approved fetch succeeds;
// retaining a body or its old hash never restores evidence rights by itself.
//
// Selection keeps two clocks apart. A failed or skipped read, recorded as
// metadata.hydration_attempted_at at or after the stored body time, becomes due
// again once the seven day cooldown has passed, even though the row still holds
// the body read before that attempt. A body that was replaced successfully is
// due again one day before its seven day evidence window closes. Without the
// retry clock a page whose first read succeeded and whose later refreshes all
// failed could never be read again: the failed attempt moved fetched_at forward
// while the body stayed stale. An unreadable attempt marker cannot prove either
// clock, so it neither blocks a body-less row nor forces a re-read, and it must
// not abort the whole pass. A successful read clears the marker, so only a page
// still waiting for a read that works carries one.
export async function hydrateCorpusBacklog({ limit = 300, concurrency = 2, delayMs = 1_000, reserveRefresh = false } = {}) {
  await ensureCorpusSchema();
  startCorpusIndexBackfill();
  const safeLimit = Math.max(0, Math.trunc(Number(limit) || 0));
  if (!databaseEnabled() || !safeLimit) return { status: "disabled", hydrated: 0, skipped: 0, errors: 0 };
  return withDatabaseClient(async (client) => {
    const lock = await client.query("SELECT pg_try_advisory_lock(hashtext('practice-corpus-sync')) AS locked");
    if (!lock.rows[0]?.locked) return { status: "busy", hydrated: 0, skipped: 0, errors: 0 };
    try {
      // Unsupported URLs must not consume the bounded page batch: hydration
      // would discard them without recording an attempt, so they could block it
      // again on every pass.
      const rawCandidates = corpusHydrationCandidates(await listHydrationCandidateUrls(client));
      const urls = await selectHydrationCandidates(client, rawCandidates, safeLimit, { backlog: true, htmlOnly: true, reserveRefresh });
      const result = await hydrateUrls(client, urls, null, {
        limit: safeLimit,
        concurrency,
        delayMs,
        preselected: true,
      });
      return { status: "ready", remainingChecked: urls.length, ...result };
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('practice-corpus-sync'))").catch(() => undefined);
    }
  });
}
