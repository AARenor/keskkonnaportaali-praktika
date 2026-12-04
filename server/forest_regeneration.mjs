import { analyzeQueryIntent } from "./query_intent.mjs";
import { analyzePublicSearchQuery } from "./search_query_assessment.mjs";
import { splitIndependentQuestions } from "./compound_questions.mjs";
import { forestEvidenceIntent, normalize, queryTerms, rootIsDomain, textHasQueryRoot } from "./search_query_terms.mjs";
import { currentForestLawSectionMatches } from "./law-texts.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, sourceCanSupportPublicCitation } from "./source-registry.mjs";
import { splitTextPassages } from "./search_evidence.mjs";

// This route only selects a legal condition about one named practice. It does
// not turn other forestry questions or empirical impacts into legal answers.
export function shelterwoodRegenerationQuestion(query) {
  const text = normalize(query);
  if (!textHasQueryRoot(text, "turberaie") || /\d/u.test(text) || forestEvidenceIntent(query)) return null;
  if (analyzePublicSearchQuery(query).hasLocation) return null;
  const namedPractices = analyzeQueryIntent(query).terms.map(normalize)
    .filter((term) => /^[a-z]{3,}rai(?:e|d)/u.test(term));
  if (namedPractices.some((term) => !textHasQueryRoot(term, "turberaie"))) return null;
  if (queryTerms(query).some((root) => rootIsDomain(root) && !["mets", "raie", "lubatavus"].includes(root))) return null;
  const regeneration = /\b(?:uuen|uuenda)\w*/u.test(text);
  const nextStage = /\braiejarg\w*/u.test(text) && /\bjargmi\w*/u.test(text)
    && /\b(?:millal|kaua|aeg\w*|ajavahemik\w*|tingimus\w*)\b/u.test(text);
  if (!regeneration && !nextStage) return null;
  const clauses = nextStage && regeneration ? splitIndependentQuestions(query) : null;
  const ecology = regeneration && (!nextStage || Boolean(clauses?.some((clause) =>
    /\b(?:uuen|uuenda)\w*/u.test(normalize(clause))
      && /\b(?:kuidas|miks|moju\w*|seos\w*|seotud)\b/u.test(normalize(clause)))));
  return { nextStage, regeneration, ecology };
}

// Practical regeneration questions are distinct from questions about the
// effects of a particular felling method, dates, locations or other subjects.
function asksNaturalRegenerationGuidance(query) {
  const text = normalize(query);
  if (!/\b(?:uuen|uuenda|metsauuend)\w*/u.test(text)
    || !/\b(?:mets|raie|raiesmik|raielank|lank|puu|taim)\w*/u.test(text)
    || !/\b(?:kas|kuidas|mis|mida|milline|millised|kontroll\w*|hinda\w*)\b/u.test(text)) return false;
  if (/\b(?:turberai|valgustusrai|harvendusrai|urask|kahjur|moju|kiirus|kiiremini|mitu|aastat|maksumus|kulu|toetus)\w*/u.test(text)
    || /\b(?:19|20)\d{2}\b/u.test(text)) return false;
  return !analyzePublicSearchQuery(query).hasLocation;
}

// Every returned span is from the visible, permitted copy of a current
// section, not from its title or an unverified cached statute. A future
// edition with different wording must pass these affirmative checks anew.
export function naturalRegenerationGuidance(query, visibleDocuments = [], { now = Date.now() } = {}) {
  if (!asksNaturalRegenerationGuidance(query)) return null;
  const claims = [];
  const kinds = new Set();
  for (const source of visibleDocuments) {
    if (source?.sourceTier !== "official" || !currentForestLawSectionMatches(source, { now })
      || !sourceCanSupportPublicCitation(source, { now }).eligible) continue;
    const copy = projectSourceCopy(source, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS });
    if (!copy.permitted || !copy.fields.content) continue;
    const passages = splitTextPassages(copy.fields.content);
    const add = (kind, text, spans) => {
      if (kinds.has(kind) || spans.some((span) => !span)) return;
      kinds.add(kind);
      claims.push({ kind, text, sourceId: source.id, sourceUrl: source.url, witnessSpans: spans });
    };
    const methodOpening = passages.find((passage) => /\bMetsa uuendamise võtted on:/u.test(passage));
    const method = passages.find((passage) => /(?:^|\s)\d+\)\s*loodusliku uuenduse tekke ja arengu soodustamine muul viisil\./iu.test(passage));
    add("natural-method", "Metsa uuendamise võtted hõlmavad loodusliku uuenduse tekke ja arengu soodustamist.", [methodOpening, method]);

    const condition = passages.find((passage) => /loetakse mets uuenenuks, kui alal, kus mets hukkus või maha raiuti, kasvab ülepinnaliselt paiknevaid metsakasvukohatüübile sobiva liigi puid, mille mõõtmed ja kogus tagavad uue metsapõlve tekke\./iu.test(passage));
    add("regeneration-condition", "Mets loetakse uuenenuks, kui alal kasvab ülepinnaliselt paiknevaid metsakasvukohatüübile sobiva liigi puid, mille mõõtmed ja kogus tagavad uue metsapõlve tekke.", [condition]);

    const counts = passages.find((passage) => /Mets loetakse uuenenuks kui hektaril kasvab vähemalt \d/iu.test(passage)
      && /kõrgust/iu.test(passage) && /puuliik/iu.test(passage));
    const distribution = passages.find((passage) => /Puud peavad olema elujõulised ja paiknema ühtlaselt kogu uuendataval alal\./iu.test(passage));
    const exceptions = passages.find((passage) => /Puude olemasolu pole nõutav/iu.test(passage)
      && /sulglohkudes/iu.test(passage) && /oksavallidel/iu.test(passage) && /kokkuveoteedel/iu.test(passage));
    add("regeneration-criteria", "Eeskiri täpsustab puuliikide järgi puude arvu ja kõrgust ning nõuab elujõulisi, ühtlaselt paiknevaid puid, arvestades selles loetletud erandeid.", [counts, distribution, exceptions]);
  }
  const missing = [];
  if (!kinds.has("natural-method")) missing.push("loodusliku uuenduse võimalus");
  if (!kinds.has("regeneration-condition")) missing.push("uuenenud metsa tunnused");
  if (!kinds.has("regeneration-criteria")) missing.push("puude arvu ja kõrguse nõuded");
  const suggestions = kinds.has("regeneration-criteria")
    ? [{ claimKind: "regeneration-criteria", text: "Enne istutamise otsust võrdle kasvavate puude arvu ja kõrgust eeskirja nõuetega." }]
    : [];
  return { claims, missing, suggestions };
}
