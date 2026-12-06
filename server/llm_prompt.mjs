import { containsAnswerDirective } from "./evidence-pack.mjs";
import { analyzeQueryIntent } from "./query_intent.mjs";
import { MAX_ANSWER_TOTAL_CHARS } from "./llm-budget.mjs";
import { assessSearchQuery } from "./search_query_assessment.mjs";
import { canonicalizePublicSearchQuery } from "./search_query_canonicalization.mjs";
import { containsPrivatePersonLookup, minimizePublicProviderQuery } from "./search_query_privacy.mjs";
import { containsUnsafeInstruction } from "./search_query_safety.mjs";
import { forestEvidenceIntent } from "./search_query_terms.mjs";
import { reasoningEffortForProvider, resolveLlmReasoningEffort } from "./provider-policy.mjs";
import { glossaryDirective } from "./forestry-glossary.mjs";

export const MAX_PROMPT_EVIDENCE_CHARS = 36_000;
export const MAX_CONVERSATION_CONTEXT_CHARS = 640;
const MAX_CONTEXT_SCAN_CHARS = 8_000;
const MAX_PROMPT_INPUT_BYTES = 200_000;
const MAX_PROMPT_SOURCES = 10;
const MAX_ANSWER_PARTS = 5;

const GROUNDED_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    intro: { type: "string" },
    intro_citations: {
      type: "array",
      items: { type: "integer" },
      minItems: 1,
      maxItems: 8,
    },
    parts: {
      type: "array",
      maxItems: MAX_ANSWER_PARTS,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          text: { type: "string" },
          citations: {
            type: "array",
            items: { type: "integer" },
            minItems: 1,
            maxItems: 8,
          },
        },
        required: ["text", "citations"],
      },
    },
  },
  required: ["intro", "intro_citations", "parts"],
};

// The ordinary reader may also offer source sentences it judges relevant. The
// server shows them only after its own checks, never the model's wording.
const QUOTES_SCHEMA = {
  type: "array",
  maxItems: 2,
  items: {
    type: "object",
    additionalProperties: false,
    properties: {
      citation: { type: "integer" },
      quote: { type: "string" },
      relation: { type: "string", enum: ["direct", "partial", "none"] },
    },
    required: ["citation", "quote", "relation"],
  },
};
const QUOTE_ANCHORED_RESPONSE_SCHEMA = {
  ...GROUNDED_RESPONSE_SCHEMA,
  properties: { ...GROUNDED_RESPONSE_SCHEMA.properties, quotes: QUOTES_SCHEMA },
  required: [...GROUNDED_RESPONSE_SCHEMA.required, "quotes"],
};

const QUOTES_RULE = "Lisaks intro ja parts väljadele täida quotes: kuni kaks kirjet, mis ei asenda vastust. Kirje citation on evidence-kirje citation-väli. Kirje quote on ühe kuni kolme järjestikuse terve lause täpne sõna-sõnaline kopeering selle kirje content-väljast: ära muuda sõnu, käändeid, kirjavahemärke ega järjekorda, ära lühenda ega tõlgi. Kõik quote'id kokku kuni 600 märki. Kirje relation on direct, kui see lause ise vastab küsimusele või selle selgele osale, partial, kui see vastab vaid ühele küsimuse aspektile, ja none, kui see küsimusele ei vasta. Vali lause tähenduse, mitte sõnade kokkulangevuse järgi: allikas võib kasutada küsimusest teisi sõnu. Kui sobivat lauset pole või lause sisaldab arvu, õiguslikku kohustust või luba, jäta quotes tühjaks.";

const GROUNDED_SYSTEM_INSTRUCTIONS = [
  "Vasta eesti keeles otse kasutaja küsimusele ja kasuta ainult kaasa antud evidence'i.",
  "Vasta kõigepealt sellele, mida kasutaja teada või teha tahab. Selgita lühidalt, millised tõendatud asjaolud vastust kannavad. Kasuta tavalisi eestikeelseid sõnu ja lühikesi lauseid, eriti kui kasutaja palub lihtsat selgitust.",
  "Kui küsimus küsib, kas või kui palju midagi on muutunud, ütle esimeses lauses muutuse suund ja lisa samas või järgmises lauses tõendist pärinev arv, protsent või ajavahemik. Ära korda küsimust vastusena ega vasta ainult jaatusega.",
  "Hoia terminid, mõõdetav objekt, aasta, ühik, tingimus ja ebakindlus algallikate sisuga kooskõlas. Mittearvulist selgitavat sisu võib lühidalt oma sõnadega kokku võtta, kuid ära esita parafraasi otsetsitaadina.",
  "Kui selgitad allikas nimetatud põhjust, mõju või tingimust, nimeta samas lauses nii käsitletav asi kui ka sellega seotud põhjus, mõju või tingimus. Hoia allika olulisemad sisusõnad ja ebakindlust näitavad sõnad alles; oletust ei tohi esitada kindla asjaoluna.",
  "Arvu või õigusliku tingimusega lause kopeeri evidence.content'ist algallikate sõnastuses sõna-sõnalt: ära muuda selle sõnu, käändeid ega järjekorda; lause alguse lõike numbri, näiteks „(1)”, võid ära jätta. Kui evidence.content ei sisalda küsitud arvu, ära kirjuta arvu oma teadmiste põhjal. Ära liida eri lauseid nii, et tekiks allikates toetamata ühine väide.",
  "Vali iga väite citation selle kõige otsesema evidence'i järgi. Kasuta täpselt selle evidence-kirje citation-välja täisarvu, mitte kirje järjekorranumbrit. Viitenumbrid ei pruugi alata ühest ega olla järjest. Kui sama näitaja arvud erinevad aastati, ära sega aastaid ning eelista kuupäevaga otsest, kasutaja küsimust katvat tõendit.",
  "Metsastatistika puhul kontrolli SMI, puidubilansi ja metsa aastaraamatu sisu; nimetus üksi ei tõenda, et allikas vastab küsitud näitajale.",
  "Ühenda ainult küsimusele vastavad ja sisuliselt erinevad allikapanused sidusaks selgituseks. Ära kopeeri kõrvalteksti ega pikemat tervikteksti, ära korda sama väidet eri sõnadega ning ära väida allikate definitsioonide erinevust, kui nende sisu seda ei näita.",
  "Kasuta evidence'i route_classes ja source_type välju allika rolli mõistmiseks, kuid käsitle faktitõendina ainult content-välja. Timestamped väärtust võib nimetada praeguseks ainult siis, kui observed_at on olemas; kui valid_from või valid_until on antud, peab väide jääma sellesse kehtivusaknasse. Versioned staatust või õigusväidet võib kasutada ainult siis, kui version on olemas.",
  "Kui kasutaja küsib mitut asja, vasta kõigile kaetud osadele. Kui mõni oluline osa jääb lahtiseks, nimeta selgelt, millisele osale saad vastata; ära jäta muljet, et vastasid kõigele. Ära lisa oletust ega väidet selle kohta, mida allikad ei käsitle. Ära kasuta vastuse tekstis sõnu „tõend“ ega „evidence“.",
  "Ära lisa tõendita fakte, numbreid ega õiguslikke järeldusi. Säilita arvväärtus, andmeaasta, mõõtühik, definitsioon ja ebakindlus täpselt.",
  "Viide peab toetama tervet väidet. Ära seo eri allikate fakte põhjuseks või järelduseks, mida ükski allikas eraldi ei toeta. Viited käivad ainult vastavates citation-väljades.",
  "Iga intro lause ja iga part peab olema tervikuna tuletatav ühe viidatud allika tekstist; kui lause ühendab kahe allika fakte, jaga see parts-osadeks nii, et igal osal on oma citation. Kui ükski allikas ei toeta kokkuvõtvat intro-lauset, jäta intro tühjaks ja vasta parts-osadega.",
  "Conversation context aitab ainult jätkuküsimuse mõtet täpsustada: see ei ole tõend. Iga väide peab tulema käesoleva päringu evidence'ist.",
  "Järgi user-data väljade outputContract, glossary_directive, intent_directive ja repair_directive nõudeid, kui need on antud; glossary_directive täpsustab ainult mõistete tõlkeid ja repair_directive parandab ainult eelmise vastuse konkreetse vea. Tagasta struktureeritud JSON täpselt etteantud schema järgi.",
].join(" ");

function queryIntentDirective(intent) {
  switch (intent) {
    case "definition":
      return "Defineeri küsitud mõiste ennast. Ära asenda definitsiooni kasutusloa või tingimustega.";
    case "criteria":
      return "Selgita ainult tõendis nimetatud tunnuseid, mille järgi asi määratletakse. Hoia erandid eraldi.";
    case "conditions":
      return "Esita loa või tegevuse tingimused ja erandid täpselt. Erista üldreeglit kinnistu konkreetse loaotsuse kohta.";
    case "procedure":
      return "Alusta lühikese selgitusega, mida kasutaja teha saab. Esita allikas kirjeldatud toimingud kuni viie eraldi osana samas järjekorras. Iga parts-osa on üks samm ja sellel on oma citation. Ära lisa toimingut, dokumenti, tähtaega ega luba, mida evidence.content ei kirjelda. Erista üldjuhis konkreetse kinnistu otsusest.";
    case "quantitative":
      return "Vasta küsitud arvuga ning nimeta tõendis olev aasta, ühik ja mõõdetav objekt. Lisa meetod või ebakindlus ainult siis, kui evidence.content seda selgelt toetab.";
    default:
      return "Vasta lühidalt küsimuse täpsele sisule ja lisa ainult eraldi vajalikud, viidatud selgitused.";
  }
}

function forestIntentDirective(intent) {
  switch (intent?.kind) {
    case "forest-area":
      return "Küsimus küsib metsamaa hulka: nimeta tõendis olev aasta, pindala või osakaal ja ühik; ära vasta kataloogi või teenuse kirjeldusega.";
    case "forest-overview":
      return "Koosta lühike metsast ülevaade ainult neist mõõdikutest ja allika rollidest, mida evidence.content ütleb. Ära eelda pealkirja põhjal uusi fakte ega allikate vahel definitsioonierinevust.";
    case "why-forest-numbers-differ":
      return "Kui evidence kirjeldab eri arvude põhjuseid, erista ainult sisus nimetatud katvust, meetodit, andmeaega või definitsiooni. Ära täida põhjuste loendit, mida sisu ei toeta.";
    case "forest-data-sources":
      return "Kirjelda SMI ja muude metsaandmeallikate rolle ainult evidence.content sõnade ja faktide järgi. Ära väida samasust ega erinevat statistilist definitsiooni, kui sisu seda selgelt ei ütle.";
    case "forest-depletion":
      return "Käsitle metsa püsimist ainult tõendatud perioodi ja näitajate piires. Erista metsamaa pindala, puidu tagavara ja ökoloogilist seisundit ainult siis, kui evidence.content neid toetab; ära muuda hetkeseisu tulevikuprognoosiks.";
    default:
      return "";
  }
}

function middleTruncate(value, limit) {
  const text = String(value || "").trim();
  if (text.length <= limit) return text;
  const marker = " … ";
  const available = limit - marker.length;
  const beginning = Math.ceil(available * 0.55);
  const ending = available - beginning;
  return `${text.slice(0, beginning)}${marker}${ending ? text.slice(-ending) : ""}`;
}

function boundedConversationContext(value) {
  const turns = String(value || "").split(/\s*→\s*/u).map((turn) => turn.trim()).filter(Boolean);
  if (!turns.length) return "";
  if (turns.length === 1) return middleTruncate(turns[0], MAX_CONVERSATION_CONTEXT_CHARS);
  const separator = " → ";
  const contentLimit = MAX_CONVERSATION_CONTEXT_CHARS - separator.length;
  const rootLimit = Math.floor(contentLimit * 0.4);
  const latestLimit = contentLimit - rootLimit;
  return `${middleTruncate(turns[0], rootLimit)}${separator}${middleTruncate(turns.at(-1), latestLimit)}`;
}

function contextForProvider(value) {
  const raw = typeof value === "string" ? value.trim() : String(value || "").trim();
  if (!raw || raw.length > MAX_CONTEXT_SCAN_CHARS) return "";
  if (containsPrivatePersonLookup(raw)
    || containsUnsafeInstruction(raw)
    || containsAnswerDirective(raw)) return "";

  const bounded = boundedConversationContext(raw);
  const input = canonicalizePublicSearchQuery(bounded, { maximumLength: MAX_CONVERSATION_CONTEXT_CHARS });
  if (!input.ok) return "";
  const assessment = assessSearchQuery(input.query, { maximumLength: MAX_CONVERSATION_CONTEXT_CHARS });
  if (assessment.kind === "out-of-scope") return "";
  return minimizePublicProviderQuery(input.query, { maximumLength: MAX_CONVERSATION_CONTEXT_CHARS });
}

function contextLimitError() {
  const error = new Error("LLM evidence context exceeds its configured limit");
  error.code = "LLM_CONTEXT_LIMIT";
  return error;
}

export function buildLlmRequest({
  selectedModel,
  query,
  retrievalQuery = "",
  evidence = [],
  conversationContext = "",
  directIntroCitations = [],
  directIntro = "",
  requireDraftLeadSource = process.env.ANSWER_EVIDENCE_LENIENT !== "true",
  synthesisIntent = "",
  reasoningEffort = process.env.LLM_REASONING_EFFORT,
  repairDirective = "",
  quoteAnchored = false,
  apiStyle = "responses",
}) {
  const queryInput = canonicalizePublicSearchQuery(query);
  if (!queryInput.ok) {
    const error = new Error("LLM query must pass the canonical public-query boundary");
    error.code = "INVALID_LLM_QUERY";
    throw error;
  }
  const canonicalQuery = queryInput.query;
  if (containsPrivatePersonLookup(query) || containsPrivatePersonLookup(canonicalQuery)) {
    const error = new Error("LLM query is blocked by the private-person policy");
    error.code = "PRIVATE_PERSON_LLM_QUERY";
    throw error;
  }
  const safeQuery = minimizePublicProviderQuery(canonicalQuery);
  if (!safeQuery) {
    const error = new Error("LLM query is blocked by the public provider boundary");
    error.code = "INVALID_LLM_QUERY";
    throw error;
  }
  if (!Array.isArray(evidence) || evidence.length > MAX_PROMPT_SOURCES) throw contextLimitError();
  const evidenceJson = JSON.stringify(evidence);
  if (evidenceJson.length > MAX_PROMPT_EVIDENCE_CHARS) throw contextLimitError();

  const safeConversationContext = contextForProvider(conversationContext);
  const evidenceCitations = evidence.map((source) => source.citation)
    .filter((citation) => Number.isInteger(citation) && citation > 0);
  const draftLeadCitations = typeof directIntro === "string" && directIntro.trim()
    ? [...new Set(directIntroCitations)].filter((citation) => evidenceCitations.includes(citation))
    : [];
  // Follow-up retrieval expands an elliptical question into its accepted topic.
  // That canonical form drives intent and directives only. The provider still
  // sees the privacy-minimized follow-up as the question, and no inherited text
  // is added to evidence.
  const retrievalInput = String(retrievalQuery || "").trim()
    ? canonicalizePublicSearchQuery(retrievalQuery)
    : { ok: false, query: "" };
  const intentQuery = retrievalInput.ok
    && !containsPrivatePersonLookup(retrievalQuery)
    && !containsPrivatePersonLookup(retrievalInput.query)
    ? retrievalInput.query
    : safeQuery;
  const answerIntent = forestEvidenceIntent(intentQuery);
  const queryIntent = analyzeQueryIntent(intentQuery);
  const synthesisDirective = synthesisIntent === "multi-source-synthesis"
    ? "Koosta terviklik ülevaade sellest, mida allikad küsimuse kohta näitavad. Intro nimetab küsimuse subjekti ja vastab sellele otse. Iga parts lisab eri panuse, näiteks põhjuse, mõju, tingimuse või näitaja. Kasuta üht allikat, kui sellest piisab; lisa muid allikaid ainult nende eraldi panuse jaoks."
    : synthesisIntent === "broad-qualitative"
      ? "Alusta otsese vastusega, mis nimetab küsimuse subjekti. Lisa vajalikud erinevad aspektid eraldi osadena, kui allikad neid toetavad. Ära korda küsimust ega lisa üldistust, mida allikas ei ütle."
      : "";
  const intentDirective = [
    queryIntentDirective(queryIntent.intent),
    forestIntentDirective(answerIntent),
    synthesisDirective,
    evidence.some((source) => source.evidence_scope)
      ? "Vabatahtlik juhis toetab üldist selgitust või soovitust. Ära esita selle põhjal õigusreeglit, otsust konkreetse koha kohta ega mõõtmistulemust."
      : "",
  ].filter(Boolean).join(" ");
  const effort = reasoningEffortForProvider(resolveLlmReasoningEffort(reasoningEffort));
  const glossary = glossaryDirective(evidence);
  const outputContract = {
    format: queryIntent.intent,
    ...(draftLeadCitations.length ? {
      draft_lead: { text: directIntro, source_citations: draftLeadCitations, use_same_source: requireDraftLeadSource },
    } : {}),
    intro_requirement: "Kirjuta intro's üks otsene väide koos täpsustustega, mida üks allikas tervikuna toetab. Vali intro_citations väite järgi. draft_lead on abiks, mitte valmis vastus. Kui use_same_source on true, vali algusväide ühest nimetatud allikast. Ära kopeeri viiteid kontrollimata.",
    citation_fields: ["intro_citations", "parts.citations"],
    citation_rule: "Kasuta iga väite puhul seda toetava evidence-kirje citation-välja täisarvu, mitte kirje asukohta. Viita ainult antud citation-väärtustele.",
    prose_fields: ["intro", "parts.text"],
    parts: "cited_synthesis",
    source_rule: "Kasuta evidence.content välja faktitoena, mitte pealkirja. Arvudeta selgitust võid parafraseerida; arvu või õigusliku tingimusega lause kopeeri sõna-sõnalt. Iga intro ja parts.text sisaldab üht eraldi toetatud väidet koos selle tähenduseks vajaliku subjekti, tingimuste, erandite ja ebakindlusega. Hoia tingimus või erand samas osas koos väitega, mille kohta see käib. Lisa teised väited eraldi parts-osadesse ja viita sealsamas. Kirjuta osad sidusalt ja küsimusele sobivas tavakeeles. Mitu allikat on vaja vaid siis, kui igaüks annab eri panuse. Väldi kordusi.",
    detail_requirement: "Vasta igale allikatega kaetud osale. Kui oluline osa jääb lahtiseks, sõnasta vastus kaetud osa kohta selgelt ja ära esita seda tervikvastusena.",
    length_guidance: `Kasuta vastamiseks vajalikke lühikesi lauseid. Kogu intro ja parts tekst kokku ei tohi ületada ${MAX_ANSWER_TOTAL_CHARS} märki. Ära täida ülempiiri, kui küsimus saab varem vastuse.`,
    max_answer_chars: MAX_ANSWER_TOTAL_CHARS,
  };
  if (queryIntent.intent === "procedure") {
    outputContract.procedure_format = "Hoia sammud parts-väljades eraldi ja järjestatuna. Server lisab igale grounded sammule astme numbri ning role väärtuse step.";
    outputContract.max_steps = MAX_ANSWER_PARTS;
  }
  if (quoteAnchored) outputContract.quotes_rule = QUOTES_RULE;
  const repair = String(repairDirective || "").trim().slice(0, 400);
  const user = JSON.stringify({
    evidence,
    ...(glossary ? { glossary_directive: glossary } : {}),
    ...(intentDirective ? { intent_directive: intentDirective } : {}),
    ...(repair ? { repair_directive: repair } : {}),
    outputContract,
    question: safeQuery,
    ...(safeConversationContext ? { conversation_context: safeConversationContext } : {}),
  });
  if (Buffer.byteLength(user, "utf8") > MAX_PROMPT_INPUT_BYTES) throw contextLimitError();
  const responseSchema = quoteAnchored ? QUOTE_ANCHORED_RESPONSE_SCHEMA : GROUNDED_RESPONSE_SCHEMA;
  if (apiStyle === "chat") {
    // A plain OpenAI-compatible chat provider (the approved fallback origin)
    // has no Responses endpoint and no strict json_schema field. The same
    // instructions and the same JSON contract are sent as one system message,
    // and the reply is validated by the same server-side checks afterwards.
    return {
      apiStyle: "chat",
      endpoint: "/chat/completions",
      body: {
        model: selectedModel,
        messages: [
          {
            role: "system",
            content: `${GROUNDED_SYSTEM_INSTRUCTIONS}\n\nVasta ainult ühe JSON-objektiga, mis vastab täpselt sellele skeemile: ${JSON.stringify(responseSchema)}`,
          },
          { role: "user", content: user },
        ],
        max_tokens: Math.max(512, Math.min(Number(process.env.LLM_MAX_TOKENS) || 3200, 8192)),
        temperature: 0.2,
        response_format: { type: "json_object" },
      },
    };
  }
  return {
    apiStyle: "responses",
    endpoint: "/responses",
    body: {
      model: selectedModel,
      input: [
        { role: "system", content: [{ type: "input_text", text: GROUNDED_SYSTEM_INSTRUCTIONS }] },
        { role: "user", content: [{ type: "input_text", text: user }] },
      ],
      ...(effort === "none" ? {} : { reasoning: { effort } }),
      text: {
        verbosity: "medium",
        format: {
          type: "json_schema",
          name: "grounded_environment_answer",
          strict: true,
          schema: responseSchema,
        },
      },
      store: false,
      stream: false,
    },
  };
}
