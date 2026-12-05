import { buildEvidencePack } from "./evidence-pack.mjs";
import { sourceEvidenceBinding } from "./source-identity.mjs";
import { finalizeVisibleAnswerWitnesses } from "./search_answer_evidence.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { blockedFollowUpAssessment, isContinuationFollowUp } from "./retrieval_context.mjs";
import { forestEvidenceIntent, normalize } from "./search_query_terms.mjs";
import { composeSearchResponse } from "./search_response.mjs";
import { projectSourceCopy, sourceEvidenceEligibility } from "./source-registry.mjs";

const ROUTE_URL = "https://keskkonnaportaal.ee/et/avaandmed/geoserver";
const LAYER_URL = "https://keskkonnaportaal.ee/et/eelise-andmestikud";
const BOUNDARY_URL = "https://gsavalik.envir.ee/geoserver/eelis/ows?service=WMS&version=1.3.0&request=GetCapabilities";
const ROUTE_PASSAGE = "Geoserveri kaardikihte saab vaadata ja alla laadida Keskkonnaportaali Andmed ja kaart kaardirakenduses";
const LAYER_PASSAGE = "EELIS-es sisalduvatest andmetest on Keskkonnaportaalis kättesaadavad järgmised andmestikud: Looduse kaitse: Kaitstavad alad - Looduskaitseseaduse alusel kaitse alla võetud kaitsealad";
const BOUNDARY_PASSAGE = "EELISe avalikul kaardikihil Kaitsealad on kaitsealade välispiirid ja kaardikihil Hoiualad on hoiualade piirid.";
const BOUNDARY_NAVIGATION = "Keskkonnaportaali rakenduses Andmed ja kaart ava Kaardikihid, seejärel Looduse kaitse ja Kaitstavad loodusobjektid ning lülita sisse vajalik kiht: Kaitsealad või Hoiualad.";

const BOUNDARY_VIEWER_URL = "https://register.keskkonnaportaal.ee/register";
const MAP_SCOPE_NOTE = "Kaardivaade ei kinnita konkreetse kinnistu piiranguid ega anna raieluba.";
const UNKNOWN_MAP_NOTE = `Kui mõtled Metsaregistrit, ei saa ma kinnitada, kas selle kaardil kaitseala piir on näha. Kontrollitud vaade on Andmed ja kaart. Kas mõtlesid Metsaregistrit või muud kaarti? ${MAP_SCOPE_NOTE}`;
const PARTIAL_MAP_NOTE = "Eelmisest küsimusest ei selgu, millist kaarti kasutasid. Teise vajaliku kaardijuhise kohta ei leidnud ma kinnitatud allikat. Kas mõtlesid Metsaregistrit või muud kaarti?";
const KNOWN_MAPS = [
  {
    url: "https://register.metsad.ee/",
    title: /\bmetsaportaal(?:i|is|ist|ile)?\b|\bmetsaregistri\s+kaard\w*|\bmetsaregistri\s+kaart\b/u,
    reference: "eelmises vastuses nimetatud Metsaportaali",
  },
  {
    url: BOUNDARY_VIEWER_URL,
    title: /\bandmed ja kaart\b/u,
    reference: "eelmises vastuses nimetatud vaadet Andmed ja kaart",
  },
];

// The client history is a reference hint, not proof of what a map displays.
// Only the latest answer is considered; never echo arbitrary history text.
export function forestBoundaryMapReferencePart(result, previousAnswers) {
  const note = result?.answer?.note;
  if (note !== UNKNOWN_MAP_NOTE && note !== PARTIAL_MAP_NOTE) return null;
  const previous = previousAnswers.at(-1);
  if (typeof previous !== "string") return null;
  const bounded = previous.slice(0, 4_000);
  const text = normalize(bounded);
  if (/\bvoi\s+(?:(?:ava|kasuta|vaata)\s+)?(?:teist|teise|muud|monda muud)\s+kaar(?:t|d)\w*/u.test(text)) return null;
  const urls = [...bounded.matchAll(/https?:\/\/[^\s<>"']+/giu)]
    .map(([url]) => url.replace(/[),.;]+$/u, ""));
  // An additional URL could be a differently named viewer. Do not select one
  // of several possible destinations without knowing which the user meant.
  if (urls.some((url) => !KNOWN_MAPS.some((map) => url === map.url))) return null;
  const named = KNOWN_MAPS.filter((map) => urls.includes(map.url) || map.title.test(text));
  if (named.length !== 1) return null;
  const [referent] = named;
  const verifiedViewer = note === UNKNOWN_MAP_NOTE && (result.sources || []).some((source) => (
    source.url === BOUNDARY_URL && source.actionUrl === BOUNDARY_VIEWER_URL
    && [result.answer.introCitations || [], ...result.answer.parts.map((part) => part.citations || [])]
      .some((citations) => citations.includes(source.citation))
  ));
  const prefix = `Kui mõtled ${referent.reference},`;
  const clarification = !verifiedViewer
    ? `${prefix} ei saa ma kasutatud allikatest kinnitada, kas selles vaates kaitseala piir on näha.`
    : referent.url === BOUNDARY_VIEWER_URL
      ? `${prefix} käib allolev juhis sama vaate kohta. ${MAP_SCOPE_NOTE}`
      : `${prefix} ei saa ma kinnitada, kas kaitseala piir on seal näha. Allolev juhis käib teise kaardi, Andmed ja kaart, kohta. ${MAP_SCOPE_NOTE}`;
  // This conditional explanation points to the separately cited action.
  // Its current-map source does not attest to the conversation history.
  return { title: "Varem nimetatud kaart", text: clarification, citations: [], role: "context" };
}

export function isProtectedBoundaryMapContinuation(question) {
  const text = normalize(question);
  return (isContinuationFollowUp(question) || /\b(?:sellelt|sellele|sellel|selles|sellega|sellest)\b/u.test(text))
    && /\b(?:kaart|kaard)\w*/u.test(text)
    && /\b(?:kaitseal|kaitstav)\w*/u.test(text)
    && /\bpiir(?!ang)\w*/u.test(text)
    && !/\b(?:raie|raiet|raiuda|tohib|lubat|luba|omanik|kuulub|kinnistu|aasta|seisuga)\w*/u.test(text)
    && (String(question).match(/\?/gu) || []).length <= 1;
}

export function isForestMapContinuation(question, context) {
  const root = String(context || "").split(" → ")[0];
  if (!root || blockedFollowUpAssessment(root, question, []) || !isProtectedBoundaryMapContinuation(question)) return false;
  const topic = normalize(context);
  return /\bmetsaregistr\w*/u.test(topic) || forestEvidenceIntent(root)?.kind === "property-forest-data";
}

// Only the exact publisher passage surviving the ordinary evidence-copy gate
// may supply the excerpt and the associated claim. A link alone is not proof.
function visiblePassage(documents, url, passage, now) {
  for (const source of Array.isArray(documents) ? documents : []) {
    if (source?.url !== url || !sourceEvidenceEligibility(source, { now }).eligible) continue;
    const copy = projectSourceCopy(source, {
      purpose: "evidence",
      now,
      selector: (text, limit) => splitTextPassages(text).find((window) => window.includes(passage) && window.length <= limit) || "",
    });
    if (!copy.permitted || !Object.values(copy.fields).some((field) => field.includes(passage))) continue;
    const window = splitTextPassages(copy.fields.content || "")
      .map((text) => text.normalize("NFKC").replace(/\s+/gu, " ").trim())
      .find((text) => text.includes(passage));
    if (!window) continue;
    return { source: { ...source, evidenceExcerpt: window }, window };
  }
  return null;
}

export function forestProtectedBoundaryWitness(documents, now) {
  const boundary = visiblePassage(documents, BOUNDARY_URL, BOUNDARY_PASSAGE, now);
  if (!boundary) return null;
  const navigation = visiblePassage([boundary.source], BOUNDARY_URL, BOUNDARY_NAVIGATION, now);
  if (!navigation) return null;
  return { source: boundary.source, windows: [boundary.window, navigation.window] };
}

export function composeForestMapFollowUp(question, context, documents = [], options = {}) {
  if (!isForestMapContinuation(question, context)) return null;
  const route = visiblePassage(documents, ROUTE_URL, ROUTE_PASSAGE, options.now);
  const layer = visiblePassage(documents, LAYER_URL, LAYER_PASSAGE, options.now);
  const boundary = forestProtectedBoundaryWitness(documents, options.now);
  if (!route && !layer && !boundary) return null;
  const witnesses = [route, layer, boundary].filter(Boolean);
  const sources = witnesses.map((witness) => witness.source);
  const result = composeSearchResponse(question, sources, {
    answerable: true,
    hasRelevantResults: true,
    total: options.total,
    evidenceKind: "official-map-followup",
  });
  const routeCitation = route ? witnesses.indexOf(route) + 1 : null;
  const layerCitation = layer ? witnesses.indexOf(layer) + 1 : null;
  const boundaryCitation = boundary ? witnesses.indexOf(boundary) + 1 : null;
  result.answer = {
    ...result.answer,
    eyebrow: boundary ? "Ametliku kaardi juhis" : "Osaline kaardijuhis",
    title: "Kaitstavate alade andmed kaardil",
    intro: route
      ? "Keskkonnaportaali rakenduses Andmed ja kaart saab vaadata GeoServeri kaardikihte."
      : layer ? "EELISe andmestike hulgas on looduse kaitse jaotises kaitstavad alad." : BOUNDARY_PASSAGE,
    introCitations: [routeCitation || layerCitation || boundaryCitation],
    parts: [
      ...(route && layer ? [{
        title: "Kaitstavad alad",
        text: "EELIS-es sisalduvatest andmetest on Keskkonnaportaalis kättesaadavad järgmised andmestikud: Looduse kaitse: Kaitstavad alad.",
        citations: [layerCitation],
        role: "context",
      }] : []),
      ...(boundary ? [{
        title: "Kaitseala piir",
        text: route || layer ? `${BOUNDARY_PASSAGE} ${BOUNDARY_NAVIGATION}` : BOUNDARY_NAVIGATION,
        citations: [boundaryCitation],
        role: "step",
        step: 1,
      }] : []),
    ],
    note: boundary ? UNKNOWN_MAP_NOTE : PARTIAL_MAP_NOTE,
  };
  const roleWitnesses = Object.fromEntries(witnesses.map(({ source, window, windows }, index) => [
    `map-guide-${index + 1}`,
    { documentId: source.id, ...sourceEvidenceBinding(source), passages: windows || [window] },
  ]));
  const plan = { requiredRoles: Object.keys(roleWitnesses), roleWitnesses, requiredOnly: true };
  const pack = buildEvidencePack({ sources: result.sources, query: `${question} ${context}`, plan, now: options.now });
  if (!pack.complete) return null;
  result.evidence.sourceEvidencePack = pack;
  const checked = finalizeVisibleAnswerWitnesses(result, question, pack);
  return checked.answer?.eyebrow === "Vastust ei leitud" ? null : checked;
}
