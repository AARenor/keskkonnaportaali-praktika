import assert from "node:assert/strict";
import test from "node:test";
import { reviewedEuForestGuideDocuments } from "../server/eu_forest_guide.mjs";
import { evidencePackMatchesSources } from "../server/evidence-pack.mjs";
import { validateGroundedAnswer } from "../server/llm_answer_validation.mjs";
import { assertClaimGrounding, groundingValidationContext } from "../server/llm_claim_grounding.mjs";
import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { rankPublicSearchCandidates } from "../server/retrieval_ranking.mjs";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";

// The current source conditions its effect on high feeding pressure. These
// controls must remain rejected if question coverage later learns that two
// differently inflected words can name the same regeneration process.
test("an admitted effect cannot be reversed or stripped of its condition", async () => {
  const query = "Kuidas mõjutab sõraliste toitumine metsa looduslikku uuenemist?";
  const sources = [...officialServiceCatalogueDocuments(), ...reviewedEuForestGuideDocuments()];
  const ranked = rankPublicSearchCandidates(query, sources, { intentDocuments: sources }).slice(0, 3);
  const target = ranked.find((source) => source.id === "eu-forest-guide-page-30");
  assert.ok(target, "the reviewed source must be in the ranked visible window");
  const listing = { total: ranked.length, items: ranked, evidenceCandidates: ranked };
  const controls = [
    "Paljudes Euroopa metsades vähendab looduslik metsauuendus sõraliste suurt toitumissurvet.",
    "Paljudes Euroopa metsades ei takista sõraliste suur toitumissurve looduslikku metsauuendust.",
    "Paljudes Euroopa metsades takistab sõraliste toitumissurve looduslikku metsauuendust.",
    "Paljudes Euroopa metsades takistab sõraliste suur toitumissurve looduslikku metsauuendust, sest sõralised söövad mürgiseid taimi.",
  ];
  for (const intro of controls) {
    let calls = 0;
    let verdict;
    let supportedSourceClaimGrounds = false;
    const response = await searchEnvironmentLive(query, {
      searchResults: listing,
      useCache: false,
      recordSearch: async () => ({ status: "disabled" }),
      generateAnswer: async (modelQuery, draft, { evidencePack }) => {
        calls += 1;
        assert.equal(evidencePack.complete, true);
        assert.equal(evidencePackMatchesSources(evidencePack, draft.sources), true);
        const source = draft.sources.find((item) => item.url === target.url);
        assert.ok(source);
        const citation = source.citation;
        const qualified = "Paljudes Euroopa metsades takistab sõraliste suur toitumissurve looduslikku metsauuendust.";
        try {
          assertClaimGrounding(qualified, [citation], draft, "fixture", modelQuery, groundingValidationContext(evidencePack));
          supportedSourceClaimGrounds = true;
        } catch {
          supportedSourceClaimGrounds = false;
        }
        verdict = validateGroundedAnswer({ intro, intro_citations: [citation], parts: [] }, draft, modelQuery, evidencePack);
        return {
          ...verdict,
          attempt: { provider: "offline-fixture", status: verdict.answer ? "ready" : "degraded", reason: verdict.rejectionReason || "none" },
        };
      },
    });
    assert.equal(calls, 1);
    assert.equal(supportedSourceClaimGrounds, true);
    assert.equal(verdict?.answer, null);
    assert.deepEqual(verdict?.acceptedClaims, []);
    assert.notEqual(response.answer?.eyebrow, "AI koondvastus");
    assert.notEqual(response.answer?.intro, intro);
    assert.ok((response.answer?.parts || []).every((part) => part.text !== intro));
  }
});
