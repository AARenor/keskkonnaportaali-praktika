import {
  citedEvidenceAnswersQuestion,
  continuationTermsCovered,
  repeatsEarlierAnswer,
  withRepeatedAnswerNote,
} from "./answer_coverage.mjs";
import { composeNoAnswerResponse, NO_ANSWER_EYEBROW } from "./search_response.mjs";
import { publicUsageTelemetry } from "./search_usage_projection.mjs";
import { isContinuationFollowUp, isSafeEllipticalFollowUp } from "./retrieval_context.mjs";
import { isGenericProtectedNoticeFollowUp } from "./protected_notice_followup.mjs";
import { answerClaimsHaveVisibleWitnesses } from "./search_answer_evidence.mjs";
import { currentLawRegenerationExcerptMatches } from "./law-texts.mjs";
import { shelterwoodRegenerationQuestion } from "./forest_regeneration.mjs";
import { admittedAnswerSourceProof } from "./search_public_response.mjs";
import { forestBoundaryMapReferencePart, isProtectedBoundaryMapContinuation } from "./forest_map_followup.mjs";


export function finalizeFollowUpResult({ question, checkQuery = question, result, previousAnswers = [], listing } = {}) {
  const answerText = [result?.answer?.intro, ...(result?.answer?.parts || []).map((part) => part?.text)]
    .filter(Boolean)
    .join(" ");
  const usageTelemetry = publicUsageTelemetry(result?.usage_telemetry);
  const noAnswer = () => ({
    ...composeNoAnswerResponse(question),
    ...(usageTelemetry ? { usage_telemetry: usageTelemetry } : {}),
    searchResults: listing,
  });
  if (result?.answer?.eyebrow === NO_ANSWER_EYEBROW) return noAnswer();
  const elliptical = isSafeEllipticalFollowUp(question);
  const citedText = [answerText, ...(result?.sources || []).map((source) => source?.evidenceExcerpt)].filter(Boolean).join(" ");
  const continuationCovered = isContinuationFollowUp(question) && continuationTermsCovered(question, citedText);
  const protectedSource = (result?.sources || []).find((source) => (
    source.id === "forest-register-workflow"
    && source.url === "https://www.keskkonnaamet.ee/kasiraamat-kohaliku-omavalitsuse-keskkonnaspetsialistile/kuidas-tootab-metsaregister"
    && result.answer?.introCitations?.includes(source.citation)
    && /kaitstava ala|kaitseal/iu.test(result.answer?.intro || "")
    && /käsitsi/iu.test(result.answer?.intro || "")
    && /tingimust/iu.test(result.answer?.intro || "")
    && /keelami/iu.test(result.answer?.intro || "")
  ));
  const supportedProtectedContinuation = Boolean(protectedSource)
    && isGenericProtectedNoticeFollowUp(question, checkQuery)
    && answerClaimsHaveVisibleWitnesses(result);
  const regenerationScope = shelterwoodRegenerationQuestion(checkQuery);
  const proof = regenerationScope ? admittedAnswerSourceProof(result) : null;
  const citedRegenerationSource = proof && (result?.sources || []).find((source) =>
    proof.some((entry) => entry.citation === source.citation && entry.id === source.id && entry.url === source.url)
      && currentLawRegenerationExcerptMatches(source, { requireCondition: !regenerationScope.nextStage }));
  const scopedPartial = (regenerationScope?.nextStage && !regenerationScope.ecology) || (
    result.answer?.eyebrow === "Osaline vastus"
    && /ei (?:ütle|näita|selgu)[\s\S]*(?:kiiresti|edukalt)/iu.test(result.answer?.note || "")
  );
  const supportedRegeneration = Boolean(citedRegenerationSource && scopedPartial)
    && answerClaimsHaveVisibleWitnesses(result);
  const mapProof = admittedAnswerSourceProof(result);
  const citedMapSource = mapProof && (result?.sources || []).some((source) => (
    (source.url === "https://keskkonnaportaal.ee/et/avaandmed/geoserver"
      || source.url === "https://keskkonnaportaal.ee/et/eelise-andmestikud"
      || source.url === "https://gsavalik.envir.ee/geoserver/eelis/ows?service=WMS&version=1.3.0&request=GetCapabilities")
    && mapProof.some((entry) => entry.citation === source.citation && entry.id === source.id && entry.url === source.url)
    && [result.answer?.introCitations || [], ...(result.answer?.parts || []).map((part) => part.citations || [])]
      .some((citations) => citations.includes(source.citation))
  ));
  const supportedMapContinuation = Boolean(citedMapSource)
    && isProtectedBoundaryMapContinuation(question)
    && answerClaimsHaveVisibleWitnesses(result);
  const answersQuestion = elliptical || continuationCovered || supportedProtectedContinuation || supportedRegeneration
    || supportedMapContinuation || citedEvidenceAnswersQuestion(checkQuery, result?.answer, result?.sources);
  if (!answersQuestion) return noAnswer();
  const mapReference = supportedMapContinuation && forestBoundaryMapReferencePart(result, previousAnswers);
  const answer = mapReference ? { ...result.answer, parts: [mapReference, ...result.answer.parts], note: "" } : result.answer;
  if (!repeatsEarlierAnswer(answerText, previousAnswers, {
    title: result?.answer?.title,
    question,
  })) return { ...result, answer, searchResults: listing };
  return {
    ...result,
    answer: withRepeatedAnswerNote(answer),
    searchResults: listing,
  };
}
