import { sameSourceResource } from "./source-identity.mjs";

const GEOSERVER_GUIDANCE = "https://keskkonnaportaal.ee/et/avaandmed/geoserver";
const ACCESS_KINDS = new Set([
  "forest-register-download", "forest-register-distribution", "forest-register-file-and-service",
  "forest-register-map", "forest-register-map-and-service",
]);
// These are source-section boundaries, not alternate answer text. The corpus
// flattens adjacent list items, so a sentence window can otherwise include both
// the EELIS example and the distinct forest-register service.
const MAP_PASSAGE = /Geoserveri kaardikihte saab vaadata ja alla laadida Keskkonnaportaali Andmed ja kaart kaardirakenduses \([^()]{1,300}\)/giu;
const REGISTER_PASSAGE = /Metsaregistri andmeid saab kasutada WMS\/WFS ruumiandmeteenustena \([^()]{1,300}\)/giu;
const URL_PATTERN = /https?:\/\/[^\s<>"']+/giu;
// Keep the worked example's subject in the visible citation. Its endpoint is
// deliberately omitted because the independent register passage supplies it.
const WFS_CLIENT_PASSAGES = Object.freeze([
  "EELISe andmete kasutamiseks WMS/WFS kujul tuleb kasutada GIS tarkvaras aadressi:",
  "WFS serveri ühenduse",
  "Sellisel kujul saab kõik WMS või WFS kihid loeteluna, kust kasutaja saab konkreetseid kihte ise valida.",
]);
const WFS_WORKED_EXAMPLE = `${WFS_CLIENT_PASSAGES[0]} https://gsavalik.envir.ee/geoserver/eelis/ows? mis lisab olenevalt serveri tüübi valikust WMS või ${WFS_CLIENT_PASSAGES[1]}. ${WFS_CLIENT_PASSAGES[2]}`;

export function asksForestRegisterWfsProcedure(kind, normalizedQuery) {
  if (!isForestRegisterAccessIntent(kind) || !/\bwfs\b/u.test(normalizedQuery) || /\bwms\b/u.test(normalizedQuery)) return false;
  // A setup verb in a conditional describes why the address is wanted; it
  // does not ask for a tutorial. A second direct how-to clause still counts.
  const [request] = normalizedQuery.split(/\s+(?:juhul\s+)?kui\s+/u, 1);
  if (/\b(?:ja|ning)\s+kuidas\b/u.test(normalizedQuery)) return true;
  const setup = /\b(?:uhenda|seadista|lisa)(?:da|n|ksin)?\b/u.test(request);
  const asksForAddress = /\b(?:serveri)?(?:aadress|url|link)\w*/u.test(request)
    && (!setup || /^(?:mis\w*|millin\w*|millis\w*|kus|kust)\b/u.test(request));
  if (asksForAddress) return false;
  if (setup) return true;
  return /\bkuidas\b/u.test(request)
    && (kind === "forest-register-distribution" || /\b(?:q?gis|kaarditarkvara)\w*/u.test(request));
}

export function forestRegisterWfsProcedurePassages(document) {
  const content = String(document?.content || "").normalize("NFKC").replace(/\s+/gu, " ");
  return content.includes(WFS_WORKED_EXAMPLE) ? WFS_CLIENT_PASSAGES : [];
}

export function hasForestRegisterWfsProcedureEvidence(content) {
  const lines = String(content || "").split("\n");
  return WFS_CLIENT_PASSAGES.every((passage) => lines.includes(passage));
}

function hasForestRegisterEndpoint(text) {
  for (const [url] of String(text || "").matchAll(URL_PATTERN)) {
    if (isForestRegisterEndpoint(url)) return true;
  }
  return false;
}

function wfsProcedureCoverage(answer) {
  const text = [answer?.intro, ...(answer?.parts || []).map((part) => part.text)].join("\n");
  const sentences = text.split(/[.!?\n]/u);
  return {
    endpoint: hasForestRegisterEndpoint(text),
    // Detect a separate operation rather than counting the bare service URL.
    // Both checks allow related phrasing in an already grounded answer.
    connection: sentences.some((sentence) => /\b(?:serveri)?(?:aadress|url|link)\w*/iu.test(sentence)
      && /\b(?:sisest|kleeb|kopeer|kasut|pane|määra|seadist)\w*/iu.test(sentence)
      && /(?<!\p{L})(?:ühend|server|q?gis|kaarditarkvara)\w*/iu.test(sentence)),
    layers: sentences.some((sentence) => /\b(?:vali|märgi|lisa|aktiveeri|klõpsa)\w*/iu.test(sentence)
      && /\bkih[ti]\w*/iu.test(sentence)),
  };
}

export function answersForestRegisterWfsProcedure(answer) {
  const coverage = wfsProcedureCoverage(answer);
  return coverage.endpoint && coverage.connection && coverage.layers;
}

export function composeForestRegisterWfsProcedure(answer, citations = answer?.introCitations || []) {
  const coverage = wfsProcedureCoverage(answer);
  if (citations.length !== 1 || !coverage.endpoint) return null;
  if (coverage.connection && coverage.layers) return answer;
  const instructions = [];
  if (!coverage.connection) instructions.push("Sisesta see serveri aadress ühenduse seadetesse (GIS tarkvaras).");
  if (!coverage.layers) instructions.push("Vali loetelust sobivad kihid.");
  return {
    ...answer,
    eyebrow: "Allikapõhine juhis",
    parts: [...answer.parts, {
      title: coverage.connection ? "Vali kihid" : "Vali WFS ühendus",
      text: instructions.join(" "),
      citations,
    }],
  };
}

export function isForestRegisterAccessIntent(kind) {
  return ACCESS_KINDS.has(kind);
}

function uniqueSourcePassage(document, pattern) {
  const matches = new Set();
  for (const field of ["content", "summary", "answer"]) {
    const text = String(document?.[field] || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
    for (const match of text.matchAll(pattern)) matches.add(match[0]);
  }
  return matches.size === 1 ? [...matches][0] : "";
}

function trimUrlPunctuation(value) {
  let end = value.length;
  while (end > 0 && "),.;".includes(value[end - 1])) end -= 1;
  return end === value.length ? value : value.slice(0, end);
}

function isForestRegisterEndpoint(passage) {
  const matches = [...passage.matchAll(URL_PATTERN)];
  if (matches.length !== 1) return false;
  try {
    const url = new URL(trimUrlPunctuation(matches[0][0]));
    return url.protocol === "https:"
      && url.hostname === "gsavalik.envir.ee"
      && url.pathname === "/geoserver/metsaregister/ows";
  } catch {
    return false;
  }
}

// Return only contiguous, unambiguous publisher text. The caller must still
// prove that each span survived the source's ordinary copy-permission gate.
export function forestRegisterAccessPassages(document, kind) {
  if (!isForestRegisterAccessIntent(kind) || !sameSourceResource(document?.url, GEOSERVER_GUIDANCE)) return null;
  const register = uniqueSourcePassage(document, REGISTER_PASSAGE);
  if (!register || !isForestRegisterEndpoint(register)) return null;
  if (kind === "forest-register-distribution") return [register];
  const map = uniqueSourcePassage(document, MAP_PASSAGE);
  return map ? [map, register] : null;
}

// A named register request cannot be answered by the EELIS example on the
// same page. Requests that actually name both datasets do not enter this gate.
export function answersForestRegisterAccess(kind, text) {
  if (!isForestRegisterAccessIntent(kind)) return true;
  const answer = String(text || "");
  if (!/\bmetsaregis\w*/iu.test(answer)) return false;
  for (const match of answer.matchAll(URL_PATTERN)) {
    try {
      const url = new URL(trimUrlPunctuation(match[0]));
      if (url.hostname === "gsavalik.envir.ee" && /^\/geoserver\/eelis(?:\/|$)/iu.test(url.pathname)) return false;
    } catch {
      // A malformed URL cannot establish an alternative service identity.
    }
  }
  if (kind === "forest-register-distribution") return true;
  if (kind === "forest-register-map" || kind === "forest-register-map-and-service") {
    const hasMap = /\b(?:kaard|kaart)\w*/iu.test(answer);
    return hasMap && (kind === "forest-register-map" || /\bw(?:fs|ms)\b/iu.test(answer));
  }
  const hasDownload = /\b(?:alla\s+laad|allalaad|laadi\s+alla|fail|salvest|eksport)\w*/iu.test(answer);
  if (!hasDownload) return false;
  return kind !== "forest-register-file-and-service" || /\bw(?:fs|ms)\b/iu.test(answer);
}
