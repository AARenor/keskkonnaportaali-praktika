import { analyzeQueryIntent } from "./query_intent.mjs";
import { isContinuationFollowUp } from "./retrieval_context.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";
import { composeSearchResponse } from "./search_response.mjs";
import { sourceEvidenceEligibility } from "./source-registry.mjs";

// Only a generic continuation of a previously accepted filing question can
// use this source. Specific sites, activities and other qualifiers require
// their own evidence, not a general statement about protected areas.
export function isGenericProtectedNoticeFollowUp(question, context) {
  const root = String(context || "").split(" → ")[0];
  const rootIntent = analyzeQueryIntent(root);
  if (rootIntent.topic !== "forest_notice" || rootIntent.intent !== "procedure"
    || analyzeQueryIntent(question).intent !== "general"
    || !isContinuationFollowUp(question)) return false;
  if (/[,;]\s*(?:kuidas|millal|kust|kuhu)\b/iu.test(question)) return false;
  const text = normalize(question);
  const locationOnly = /^(?:aga|ja|kuid|ning|voi)\s+(?:kaitseal|looduskaitseal)\w*$/u.test(text);
  return /\b(?:kaitseal|looduskaitseal)\w*/u.test(text)
    && (locationOnly || /\b(?:kui|kehti\w*|sama\w*|juhtu\w*|osas)\b/u.test(text));
}

export function composeProtectedNoticeFollowUp(question, context, documents = [], options = {}) {
  if (!isGenericProtectedNoticeFollowUp(question, context)) return null;
  const source = (Array.isArray(documents) ? documents : []).find((item) => (
    item?.id === "forest-register-workflow"
    && item.url === "https://www.keskkonnaamet.ee/kasiraamat-kohaliku-omavalitsuse-keskkonnaspetsialistile/kuidas-tootab-metsaregister"
    && sourceEvidenceEligibility(item, { now: options.now }).eligible
  ));
  if (!source) return null;
  const passages = splitTextPassages(source.content || "");
  const notice = passages.find((text) => /metsateatis/iu.test(text) && /kontroll/iu.test(text));
  const limitation = passages.find((text) => /kaitstava ala|kaitseal/iu.test(text)
    && /piirangu/iu.test(text) && /käsitsi/iu.test(text)
    && /tingimust/iu.test(text) && /keelami/iu.test(text));
  if (!notice || !limitation) return null;
  const result = composeSearchResponse(question, [source], {
    answerable: true,
    hasRelevantResults: true,
    total: options.total,
    evidenceKind: "protected-notice-followup",
  });
  result.answer = {
    ...result.answer,
    eyebrow: "Keskkonnaameti juhis",
    title: "Üldine juhis metsateatise kohta kaitsealal",
    intro: notice,
    introCitations: [1],
    parts: [{ title: "", text: limitation, citations: [1] }],
  };
  return result;
}
