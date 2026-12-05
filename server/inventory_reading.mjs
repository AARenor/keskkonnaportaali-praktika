import { inventoryDefinitionExcerpt, matchInventoryContext } from "./inventory_terminology.mjs";
import { EU_FOREST_GUIDANCE_SCOPE } from "./eu_forest_guide.mjs";
import { guidanceEvidenceAppliesToQuery } from "./source_applicability.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { analyzePublicSearchQuery } from "./search_query_assessment.mjs";
import { normalize } from "./search_query_terms.mjs";
import { sourceCanSupportPublicCitation, sourceCopyPermission } from "./source-registry.mjs";

const EFFECT_VERB = /\b(?:pakub|pakuvad|loob|loovad|soodustab|soodustavad)\b/u;

export function selectInventoryReadings(query, sources, now = Date.now()) {
  const analysis = analyzePublicSearchQuery(query);
  if (analysis.forestryIntent) return [];
  const context = matchInventoryContext(analysis);
  if (!context) return [];
  let definition;
  let ecology;
  for (const document of sources) {
    if (document?.sourceTier !== "official" || !document.evidenceScope
      || !sourceCanSupportPublicCitation(document, { now }).eligible) continue;
    const permission = sourceCopyPermission(document, { purpose: "evidence", now, strict: true });
    if (!permission.permitted) continue;
    const fits = (text) => typeof text === "string" && text.length <= (permission.limit ?? 700);
    if (!definition) {
      const text = inventoryDefinitionExcerpt(document, now, context);
      if (fits(text)) definition = { role: "inventory-definition", document, text, partial: Boolean(context.ecologyLabel) };
    }
    if (!ecology && context.ecologyLabel && document.evidenceScope === EU_FOREST_GUIDANCE_SCOPE
      && guidanceEvidenceAppliesToQuery(document, query, { now })) {
      for (const text of splitTextPassages(document.content)) {
        const normalized = normalize(text);
        const verb = EFFECT_VERB.exec(normalized);
        if (fits(text) && verb && !/\b(?:ei|mitte|pole)\b/u.test(normalized)
          && context.ecologyLabel.test(normalized.slice(0, verb.index))
          && context.effect.test(normalized.slice(verb.index + verb[0].length))) {
          ecology = { role: "inventory-ecology", document, text, partial: true };
          break;
        }
      }
    }
    if (definition && (!context.ecologyLabel || ecology)) break;
  }
  return [ecology, definition].filter(Boolean);
}
