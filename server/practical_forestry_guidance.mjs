import { containsAnswerDirective } from "./evidence-pack.mjs";
import { currentForestLawSectionMatches } from "./law-texts.mjs";
import { hasCompleteSentenceEnding, splitTextPassages } from "./search_evidence.mjs";
import { sanitizeLlmEvidenceText } from "./search_evidence_sanitization.mjs";
import { forestEvidenceIntent, normalize } from "./search_query_terms.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, sourceCanSupportPublicCitation } from "./source-registry.mjs";

function permittedSentences(source, now) {
  const copy = projectSourceCopy(source, { purpose: "evidence", now, strict: true, limit: SOURCE_EVIDENCE_BODY_CHARS });
  const content = copy.fields.content || "";
  if (!content) return [];
  const text = content.normalize("NFKC").replace(/\s+/gu, " ").trim();
  const sanitized = new Set(sanitizeLlmEvidenceText(text).split("\n"));
  return text.split(/(?<=[.!?;]) (?=\(\d+\))|(?<=[.!?]) (?=\p{Lu})/u).filter((sentence) => (
    (hasCompleteSentenceEnding(sentence) || sentence.endsWith(";"))
    && !containsAnswerDirective(sentence)
    && splitTextPassages(sentence).every((passage) => sanitized.has(passage))
  ));
}

function witnessed(kind, source, sentences) {
  if (!source || sentences.some((sentence) => !sentence)) return null;
  return {
    kind,
    text: sentences.join(" "),
    sourceId: source.id,
    sourceUrl: source.url,
    witnessSpans: sentences.flatMap((sentence) => splitTextPassages(sentence)),
  };
}

function beetleGuidance(sources, explanation, spring) {
  let risk;
  let fallen;
  for (const { source, sentences } of sources) {
    if (!fallen) {
      const signs = sentences.find((sentence) => /\bTunnusteks on\b/iu.test(sentence)
        && /\bnäripuru, mis lamaval tüvel koguneb\b/iu.test(sentence));
      fallen = witnessed("fallen-spruce-check", source, [signs]);
    }
    if (explanation && !risk) {
      const stormIndex = sentences.findIndex((sentence) =>
        /\btormi, tule või põua poolt kahjustatud metsas võib tema arvukus kasvada\b/iu.test(sentence));
      const opening = sentences[stormIndex - 1];
      if (/\bKuuse-kooreürask\b.{0,80}\bon üks olulisemaid kuusekahjureid\b/iu.test(opening || "")) {
        risk = witnessed("storm-beetle-risk", source, [sentences[stormIndex]]);
        // Keep the exact preceding species witness, which some approved
        // copies join to the image caption, without quoting the caption.
        risk.witnessSpans.unshift(opening);
      }
    }
  }
  const missingFacets = [];
  if (!fallen) missingFacets.push({
    label: "milliseid tunnuseid lamaval kuusel otsida",
    requiredGroups: [["lamav", "langenud", "murdunud"], ["kuuse", "kuused"], ["näripuru", "vaigunire", "sisenemisava"]],
  });
  if (explanation) {
    if (!risk) missingFacets.push({
      label: "üraski arvukuse kasv pärast tormikahjustust",
      requiredGroups: [["tormi", "tuulehei"], ["ürask"], ["arvukus"], ["kasva", "suuren"]],
    });
    missingFacets.push({
      label: "värske tormikahjustusega kuuse roll sigimises",
      requiredGroups: [["värske", "toore"], ["tormi", "tuulehei"], ["kuuse", "kuused", "kuusk"], ["ürask"], ["sigi", "haude", "munemi"]],
    });
    if (spring) missingFacets.push({
      label: "kevadise lendluse algus",
      requiredGroups: [["kevad"], ["lendlus", "asustam"], ["algab", "algus", "alustab"]],
    });
  }
  return { claims: [risk, fallen].filter(Boolean), missing: missingFacets.map(({ label }) => label), missingFacets };
}

function inventoryGuidance(sources, needsProvider, now) {
  let lookup;
  let portal;
  let inventory;
  let license;
  for (const { source, sentences } of sources) {
    if (!lookup) lookup = witnessed("parcel-inventory-lookup", source, [sentences.find((sentence) => (
      /\bMetsaregistri avalikus vaates saab otsida maaüksust\b/iu.test(sentence)
      && /\bvaadata metsaeraldiste inventeerimisandmeid\b/iu.test(sentence)
    ))]);
    if (!portal) portal = witnessed("parcel-inventory-lookup", source, [sentences.find((sentence) => (
      /\bMetsaregistri andmeid saab Metsaportaalis vaadata\b/iu.test(sentence)
    ))]);
    if (!needsProvider || !currentForestLawSectionMatches(source, { now })) continue;
    if (!inventory) inventory = witnessed("parcel-inventory-scope", source, [sentences.find((sentence) => (
      /^(?:\(\d+\) )?Metsa korraldamine koosneb järgmistest toimingutest \(edaspidi metsakorraldustööd\): \d+\) metsa inventeerimine(?:;|\.)/iu.test(sentence)
    ))]);
    if (!license) license = witnessed("inventory-provider-license", source, [sentences.find((sentence) => (
      /^Isikul või riigitulundusasutusel peab olema tegevusluba metsakorraldustööde tegemiseks\b/iu.test(sentence)
    ))]);
  }
  // The law's list ends in a semicolon before the next subsection.
  if (inventory) inventory.text = inventory.text.replace(/^\(\d+\) /u, "").replace(/;$/u, ".");
  const missingFacets = [];
  if (!lookup && !portal) missingFacets.push({
    label: "kust kinnistu inventeerimisandmeid kontrollida",
    requiredGroups: [["Metsaregister", "Metsaregistri", "Metsaportaal"], ["kinnistu", "maaüksus"], ["inventeerimisandme", "takseerandme"], ["vaada", "kontrolli", "otsi"]],
  });
  else if (!lookup) missingFacets.push({
    label: "kuidas registris konkreetset maaüksust otsida",
    requiredGroups: [["Metsaregister", "Metsaregistri", "Metsaportaal"], ["maaüksus", "katastritunnus"], ["otsi", "otsing"]],
  });
  // The law's definitions and licence requirement do not tell the owner
  // what to do when their record is missing.
  if (needsProvider) missingFacets.push({
    label: "kellelt puuduva inventuuri tegemist tellida",
    requiredGroups: [["puudu", "ei ole", "pole"], ["inventuuri", "inventeerimise"], ["tegevusloaga"]],
    actionWords: ["telli", "tellige", "tellida", "tellima", "poordu", "poorduge", "poorduda"],
  });
  return { claims: [lookup || portal, inventory, inventory && license].filter(Boolean), missing: missingFacets.map(({ label }) => label), missingFacets };
}

export function practicalForestryGuidance(query, visibleDocuments = [], { now = Date.now() } = {}) {
  const intent = forestEvidenceIntent(query);
  const beetle = intent?.kind === "bark-beetle-guidance" && intent.evidenceGroups[0]?.[0] === "näripuru";
  const text = normalize(query);
  const inventory = intent?.kind === "property-forest-data"
    && (Number.isInteger(intent.lawEvidenceGroupStart)
      || (/\b(?:inventeerimis|takseer(?:imis)?)andm\w*\b/u.test(text)
        && /\b(?:kust|kus|kuidas)\b/u.test(text)));
  if (!beetle && !inventory) return null;
  const needsProvider = inventory && Number.isInteger(intent.lawEvidenceGroupStart);
  const sources = [];
  for (const source of visibleDocuments) {
    if (source?.sourceTier !== "official" || !sourceCanSupportPublicCitation(source, { now }).eligible
      || (!intent.serviceDocumentIds.includes(source.id) && !(needsProvider && source._lawSection))) continue;
    const sentences = permittedSentences(source, now);
    if (sentences.length) sources.push({ source, sentences });
  }
  return beetle
    ? beetleGuidance(sources, /\bmiks\b/u.test(text), /\bkevad\w*\b/u.test(text))
    : inventoryGuidance(sources, needsProvider, now);
}
