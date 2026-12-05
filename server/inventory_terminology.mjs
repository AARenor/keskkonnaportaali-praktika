import { currentForestLawDocuments, currentForestLawSectionMatches } from "./law-texts.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { normalize } from "./search_query_terms.mjs";
import { publicSourceWitnessKey } from "./source-identity.mjs";

const INVENTORY_SCOPE = "estonian-forest-inventory-definition";
const REVIEWED_EDITION = "131052024011";
const REVIEWED_ACT = `https://www.riigiteataja.ee/et/akt/${REVIEWED_EDITION}`;
const NAMING_FRAME = /^(?:kuidas nimetatakse|mis (?:on|tahendab)|mida nimetatakse)\b/u;
const EXPLANATION_FRAME = /^(?:miks|kuidas|kas)\b/u;

// A lay description is a retrieval clue, not an equivalent legal criterion.
// Each group is necessary in the same short question, and each reading was
// checked against its own in-force inventory definition.
const CONCEPTS = [
  {
    concept: "puistu-rinded",
    anchor: "para9",
    marker: "teine rinne, mille keskmine kõrgus",
    excerpt: "esimene rinne ehk puistu põhirinne, millel on puistus suurim kõrgus",
    effect: /\belupai[kg]\w*\b/u,
    ecologyLabel: /\b(?:puistukih\w*|metsakih\w*|rindelis\w*|mitmekihilis\w*|rinded)\b/u,
    anchors: [
      /\b(?:puu(?:d|de|dest|dega|dele|del|delt|l|le|ga|s|st)?|puid)\b/u,
      /\b(?:(?:eri|erinev\w*|mitme\w*) korgus\w*|madalam\w* (?:ja|ning) korgem\w*|korgem\w* (?:ja|ning) madalam\w*)\b/u,
    ],
  },
  {
    concept: "puistuelement",
    anchor: "para7lg6",
    marker: "Puistuelement on puuliigi ühesuguse tekkeviisi ja vanusega põlvkond",
    anchors: [
      /\b(?:sama|uhe|uhesugus\w*) (?:puu)?liig\w*\b/u,
      /\b(?:sama|uhis\w*|uhesugus\w*) tekkeviis\w*\b/u,
      /\b(?:(?:sama|uhesugus\w*) vanus\w*|uhevanus\w*)\b/u,
    ],
  },
  {
    concept: "peapuuliik",
    anchor: "para11",
    marker: "Peapuuliik on kasvukohatingimusi",
    anchors: [
      /\bkasvukoh\w*\b/u,
      /\bmajanduslik\w*\b/u,
      /\bsobiv\w*\b/u,
      /\besimese rinde\b/u,
      /\b(?:puu)?lii[kg]\w*\b/u,
    ],
  },
];

export function matchInventoryContext(analysis) {
  const { cleanQuery, roots, candidateRouteClasses } = analysis;
  if (!cleanQuery || cleanQuery.length > 180 || /\d/u.test(cleanQuery) || !roots.includes("mets")
    || candidateRouteClasses.some((route) => route !== "official_forestry_evidence" && route !== "official_guidance")) return null;
  const hasEcologyTopic = roots.includes("elurikkus") || roots.includes("elupaik");
  for (const part of cleanQuery.split(/[.?!;]+/u)) {
    const sentence = normalize(part);
    const definition = NAMING_FRAME.test(sentence);
    const ecology = !definition && hasEcologyTopic && EXPLANATION_FRAME.test(sentence);
    if (!definition && !ecology) continue;
    for (const rule of CONCEPTS) {
      if (Boolean(rule.ecologyLabel) !== ecology || !rule.anchors.every((anchor) => anchor.test(sentence))) continue;
      const intent = analyzeQueryIntent(cleanQuery).intent;
      if (intent !== "general" && intent !== "definition") return null;
      return rule;
    }
  }
  return null;
}

// Excerpts support only the checked definition. This does not grant ordinary
// evidence use to any other statute passage.
export function inventoryDefinitionExcerpt(document, now, matchedRule) {
  if (document?.evidenceScope !== INVENTORY_SCOPE || document._lawVersionId !== REVIEWED_EDITION) return null;
  const rule = matchedRule || CONCEPTS.find(({ anchor }) => document.url === `${REVIEWED_ACT}#${anchor}`);
  if (!rule || document.url !== `${REVIEWED_ACT}#${rule.anchor}`
    || !currentForestLawSectionMatches(document, { now })) return null;
  if (rule.excerpt) return document.content.includes(rule.excerpt) ? rule.excerpt : null;
  const first = document.content.indexOf(rule.marker);
  const end = first < 0 ? -1 : document.content.indexOf(".", first);
  return end > first && end - first < 220 ? document.content.slice(first, end + 1) : null;
}

// This plan is made before ranking, only from the already loaded law cache.
// It carries no query text and never becomes part of an evidence pack.
export function prepareInventoryTerminology(analysis, now) {
  const rule = matchInventoryContext(analysis);
  if (!rule) return null;
  const url = `${REVIEWED_ACT}#${rule.anchor}`;
  const section = currentForestLawDocuments({ now }).find((source) => source.url === url);
  if (!inventoryDefinitionExcerpt(section, now, rule)) return null;
  const start = section.content.indexOf(rule.marker);
  const witnessKey = publicSourceWitnessKey(section);
  if (start < 0 || !witnessKey) return null;
  return { rule, witnessKey, scope: section.evidenceScope, version: section._lawVersionId, start };
}

export function inventoryTerminologyMatches(plan, document, fields, forestHabitatTopicMatch, now) {
  if (!plan || document.sourceTier !== "official") return false;
  const { rule } = plan;
  if (document.evidenceScope === plan.scope && document._lawVersionId === plan.version
    && document.content?.startsWith(rule.marker, plan.start)) return currentForestLawSectionMatches(document, { now });
  if (rule.ecologyLabel) {
    // Use public labels to find the ecological guide, never the inventory
    // definition as evidence of an ecological effect.
    return forestHabitatTopicMatch && !document._lawSection
      && (rule.ecologyLabel.test(fields.title) || rule.ecologyLabel.test(fields.coverageTags));
  }
  return false;
}
