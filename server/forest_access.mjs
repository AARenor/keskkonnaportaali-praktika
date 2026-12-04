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
