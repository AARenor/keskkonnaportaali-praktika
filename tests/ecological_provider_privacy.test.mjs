import assert from "node:assert/strict";
import test from "node:test";

import { searchEnvironmentLive } from "../server/pipeline.mjs";
import { searchOfficialSites } from "../server/integrations.mjs";
import { assessSearchQuery } from "../server/search_query_assessment.mjs";
import { buildDiscoveryQueries } from "../server/search.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "../server/search_query_privacy.mjs";
import { buildLlmRequest } from "../server/llm_prompt.mjs";

const publicQuestions = [
  "Milliseid varusid ja millist elupaika pakub lagupuit metsaökosüsteemis?",
  "Millist elupaika pakub mets lindudele?",
  "Mida pakuvad puud metsaökosüsteemis?",
  "Millist elupaika pakub lindudele mets?",
  "Millist elupaika ja milliseid varusid pakub lagupuit metsaökosüsteemis?",
  "Millist elupaika pakub niit tolmeldajatele?",
];

const privateQuestions = [
  `${publicQuestions[0]} Kus elab Mari Tamm?`,
  "Millist elupaika pakub mets lindudele ja mis on Mari Tamme aadress?",
  "Millist elupaika pakub Mari Tamme mets lindudele?",
  "Millist elupaika pakub mari tamme mets lindudele?",
  "Millist elupaika pakub lindudele Mari Tamme mets?",
  "Millist elupaika pakub lindudele mari tamme mets?",
  "Millist elupaika pakub niit tolmeldajatele ja kus elab Mari Tamm?",
  "Millist elupaika pakub mets lindudele registris 12345:123:1234?",
  "Millist elupaika pakub mets lindudele, leia omaniku nimi?",
  "Millist elupaika pakub mets lindudele? Где живёт Иван Петров?",
];

test("general ecological provider relationships pass the privacy boundary without losing the question", () => {
  for (const query of publicQuestions) {
    assert.equal(containsPrivatePersonLookup(query), false, query);
    assert.notEqual(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.notEqual(minimizePublicProviderQuery(query), "", query);
  }
});

test("personal or identifying clauses beside ecological providers never reach search or the model", async () => {
  for (const query of privateQuestions) {
    assert.equal(containsPrivatePersonLookup(query), true, query);
    assert.equal(assessSearchQuery(query).reason, "personal-data-lookup", query);
    assert.equal(minimizePublicProviderQuery(query), "", query);
    assert.deepEqual(buildDiscoveryQueries(query), [], query);
    assert.throws(() => buildLlmRequest({ selectedModel: "gpt-5.6-luna", query, evidence: [] }),
      (error) => error?.code === "PRIVATE_PERSON_LLM_QUERY", query);
    let modelCalls = 0;
    await searchEnvironmentLive(query, {
      deadlineAt: Date.now() + 1_000,
      searchResults: { total: 0, items: [] },
      useCache: false,
      generateAnswer: async () => { modelCalls += 1; },
    });
    assert.equal(modelCalls, 0, query);
    let outboundCalls = 0;
    const result = await searchOfficialSites(query, 5, {
      requestText: async () => { outboundCalls += 1; throw new Error("private query dispatched"); },
    });
    assert.equal(outboundCalls, 0, query);
    assert.deepEqual(result, { documents: [], total: 0, services: [] }, query);
  }
});
