import { analyzeQueryIntent } from "./query_intent.mjs";
import { isContinuationFollowUp } from "./retrieval_context.mjs";
import { splitTextPassages } from "./search_evidence.mjs";
import { normalize } from "./search_query_terms.mjs";
import { composeSearchResponse } from "./search_response.mjs";
import { projectSourceCopy, SOURCE_EVIDENCE_BODY_CHARS, sourceCanSupportPublicCitation, sourceEvidenceEligibility } from "./source-registry.mjs";
import { currentForestLawSectionMatches } from "./law-texts.mjs";
import { forestProtectedBoundaryWitness } from "./forest_map_followup.mjs";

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
    intro: limitation,
    introCitations: [1],
    parts: [],
  };
  return result;
}

// This route is for general checking and advice, not a decision for a
// particular parcel. A protection word by itself is not a cutting question.
export function protectedLandGuidance(query, visibleDocuments = [], { now = Date.now() } = {}) {
  const text = normalize(query);
  if (!/\b(?:hoiuala|(?:loodus)?kaitseal|kaitstava|pusielupaik|kaitsevoond|natura)\w*/u.test(text)
    || !/\b(?:rai|metsarai|metsatoo|metsateat|langet)\w*/u.test(text)
    || !/\b(?:kust|kus|kuhu|kellelt|kellega|kuidas|kontroll\w*|piirang\w*|nou|kusida)\b/u.test(text)) return null;
  const words = text.split(/\s+/u);
  const namesManagedArea = words.some((word, index) => (
    /^(?:hoiuala|(?:loodus)?kaitseala|pusielupaik)\w*$/u.test(word)
    && !words.slice(Math.max(0, index - 3), index + 4)
      .some((nearby) => /^(?:korval|lahedal|laheduses|naabruses|umbruses)$/u.test(nearby))
  ));

  const claims = [];
  const kinds = new Set();
  const boundary = forestProtectedBoundaryWitness(visibleDocuments, now);
  if (boundary) {
    for (const [index, window] of boundary.windows.entries()) {
      const kind = index === 0 ? "protected-map-boundary" : "protected-map-navigation";
      kinds.add(kind);
      claims.push({ kind, text: window, sourceId: boundary.source.id, sourceUrl: boundary.source.url, witnessSpans: [window] });
    }
  }
  let noticeFallback;
  for (const source of visibleDocuments) {
    if (source?.sourceTier !== "official" || !sourceCanSupportPublicCitation(source, { now }).eligible) continue;
    const copy = projectSourceCopy(source, { purpose: "evidence", now, limit: SOURCE_EVIDENCE_BODY_CHARS });
    if (!copy.permitted || !copy.fields.content) continue;
    const passages = splitTextPassages(copy.fields.content);
    const add = (kind, answer, spans) => {
      if (kinds.has(kind) || spans.some((span) => !span)) return;
      kinds.add(kind);
      claims.push({ kind, text: answer, sourceId: source.id, sourceUrl: source.url, witnessSpans: spans });
    };

    // This reviewed example demonstrates name search and a conditional link
    // to a designation act. It does not establish a site's restrictions or
    // imply that every protected area has such a link.
    if (source.id === "eelis-protected-area-designation-navigation"
      && source.url === "https://eelis.ee/ala/814310144"
      && source.actionUrl === "https://eelis.ee/artikkel/-1158249072") {
      const lookup = passages.find((passage) => passage === "Otsi avalikus EELISe nimekirjas Kaitstavad alad ala nime järgi ja ava ala kirjes jaotis Dokumendid.");
      const act = passages.find((passage) => passage === "Kui jaotises on link ala kaitse alla võtmise aktile, ava Riigi Teatajas kehtiv terviktekst.");
      if (lookup && act) {
        add("designation-lookup", lookup, [lookup]);
        add("designation-act", act, [act]);
      }
    }

    // The register passage names inventory and notices. It does not say that
    // the same view shows protected-area restriction layers.
    const registry = passages.find((passage) => /Metsaregistri avalikus vaates saab otsida maaüksust/iu.test(passage)
      && /inventeerimisandmeid ja metsateatisi/iu.test(passage));
    add("registry-records", "Metsaregistri avalikus vaates saab otsida maaüksust ning vaadata metsaeraldiste inventeerimisandmeid ja metsateatisi.", [registry]);
    const restrictions = passages.find((passage) => /Konkreetse kinnistu kohta tuleb kontrollida/iu.test(passage)
      && /ruumilisi kaitsepiiranguid/iu.test(passage));
    add("restriction-check", "Konkreetse kinnistu kohta tuleb kontrollida kehtivaid inventeerimisandmeid, teatisi ja ruumilisi kaitsepiiranguid.", [restrictions]);

    const review = passages.find((passage) => /Keskkonnaamet kontrollib kavandatud tegevuse vastavust nõuetele/iu.test(passage));
    const noticeReview = passages.find((passage) => /Keskkonnaamet vaatab teatise läbi/iu.test(passage));
    if (review) {
      add("authority-review", review, [review]);
    } else if (noticeReview && !noticeFallback) {
      noticeFallback = { source, noticeReview };
    }

    if (currentForestLawSectionMatches(source, { now })) {
      // The manager provision names all three types. The separate cutting
      // condition below is specific to hoiuala and must not be generalized.
      if (namesManagedArea) {
        const manager = passages.find((passage) => /Kaitseala, hoiuala, püsielupaiga ja kaitstava looduse üksikobjekti valitseja on Keskkonnaamet/iu.test(passage));
        add("authority-manager", "Kaitseala, hoiuala, püsielupaiga ja kaitstava looduse üksikobjekti valitseja on Keskkonnaamet.", [manager]);
      }
      if (/\bhoiuala\w*/u.test(text)) {
        const rule = passages.find((passage) => /Hoiualal on metsaraie keelatud, kui see võib rikkuda kaitstava elupaiga struktuuri ja funktsioone ning ohustada elupaigale tüüpiliste liikide säilimist\./iu.test(passage));
        add("protected-condition", "Hoiualal on metsaraie keelatud, kui see võib rikkuda kaitstava elupaiga struktuuri ja funktsioone ning ohustada elupaigale tüüpiliste liikide säilimist.", [rule]);
        const aim = passages.find((passage) => /Metsaseaduse kohase metsateatise menetlemisel tuleb arvestada hoiuala kehtestamise eesmärki\./iu.test(passage));
        add("protected-purpose", "Metsateatise menetlemisel tuleb arvestada hoiuala kehtestamise eesmärki.", [aim]);
      }
    }
  }
  if (!kinds.has("authority-review") && noticeFallback) {
    claims.push({
      kind: "authority-review",
      text: "Keskkonnaamet vaatab teatise läbi.",
      sourceId: noticeFallback.source.id,
      sourceUrl: noticeFallback.source.url,
      witnessSpans: [noticeFallback.noticeReview],
    });
    kinds.add("authority-review");
  }
  const missing = [];
  // The guidance proves which authority reviews a notice, not an advice
  // service. The manager fact is a separate current-law witness.
  if (!kinds.has("authority-manager")) missing.push("kellelt enne raiet nõu küsida");
  if (!kinds.has("restriction-check") && !kinds.has("protected-condition")) missing.push("kaitstava ala üldised raiepiirangud");
  // A designation-act link is a route to information, not a finding about
  // which restrictions apply or whether a particular operation is permitted.
  missing.push(kinds.has("designation-lookup") && kinds.has("designation-act")
    ? "konkreetsele alale kohaldatavad kaitsepiirangud"
    : "kust kontrollida konkreetse ala kaitsepiiranguid");
  const suggestions = kinds.has("authority-manager")
    ? [{ claimKind: "authority-manager", text: "Enne raiet küsi Keskkonnaametilt nõu." }]
    : [];
  return { claims, missing, suggestions };
}
