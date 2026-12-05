import { classifyForestryGeographyScope } from "./municipalities.mjs";
import { normalize } from "./search_query_terms.mjs";

// These shortcuts require the whole request to name the portal as its
// destination, not merely mention it as context for another action.
const FOREST_PORTAL_ENTRY = /^(?:palun )?(?:(?:kus(?: on)?|kust(?: (?:leian|leiaksin|saan ligi|saaksin ligi))?|ava|leia|naita) metsaportaal(?:i|ile)?(?: on)?|(?:kust|kuidas) (?:ma )?(?:paasen|saaksin|saan) (?:ligi )?metsaportaal(?:i|ile)?(?: ligi)?|(?:(?:anna|naita)(?: mulle)? )?(?:link metsaportaali|metsaportaali (?:link|veebiaadress))|kust leian metsaportaali (?:lingi|veebiaadressi|veebilehe|kodulehe))$/u;
// The reviewed register link is the online submission destination. Do not
// use it to answer another filing method, eligibility condition, or UI step.
const FOREST_NOTICE_ONLINE_ENTRY = /^(?:palun )?(?:kus|kuhu) (?:ma )?(?:(?:saab|saan|saaks|saaksin) )?(?:(?:e )?metsateati(?:se|s|st) esita(?:da|n|ksin)|esita(?:da|n|ksin) (?:e )?metsateati(?:se|s|st))(?: (?:kui (?:tahan|soovin) (?:seda )?teha )?(?<method>veebis|internetis|elektrooniliselt))?$/u;

const FOREST_ADVICE_AGENCY = /\b(?:keskkonnaame|metsaosakon|metsateati)\w*/u;
const NATIONAL_ADVICE_SCOPES = ["national-default", "national-estonia"];
const CONSULTANT_DIRECTORY_SCOPES = [...NATIONAL_ADVICE_SCOPES, "estonian-region", "reviewed-municipality"];

const FOREST_NAVIGATION = [
  {
    id: "forest-application-directory",
    subject: /\bmetsakaitse\s*ekspertiis\w*\b/u,
    action: /\b(?:taotlusvorm|vorm|blankett)\w*\b/u,
    excludes: /\b(?:saata|saadan|edasta\w*|esita\w*|esitamise)\b/u,
    intro: "Ava Keskkonnaameti metsakaitseekspertiisi taotlusvorm.",
    useListedAction: true,
  },
  {
    id: "forest-application-directory",
    subject: /\bmetsandus\w*\s+taotlus\w*\b/u,
    action: /\b(?:taotlus|vorm)\w*\b/u,
    intro: "Ava Keskkonnaameti metsanduse taotluste ja vormide kataloog.",
  },
  {
    id: "forest-advice-directory",
    subject: /\b(?:metsandus|metsakonsulen|metsaosakon|metsateati)\w*/u,
    action: /\b(?:nou|noust\w*|kontakt\w*)\b/u,
    requiredSubject: FOREST_ADVICE_AGENCY,
    geography: NATIONAL_ADVICE_SCOPES,
    intro: "Ava Keskkonnaameti metsanduse lehel jaotis „Kui soovid metsandusalast nõu“.",
  },
  {
    id: "forest-consultant-directory",
    subject: /\b(?:metsandus|metsaomanik|metsakonsulen|metsamajandam|konsulen)\w*/u,
    action: /\b(?:nou|noust\w*|kontakt\w*|(?:metsa)?konsulen\w*)\b/u,
    otherSubject: FOREST_ADVICE_AGENCY,
    geography: CONSULTANT_DIRECTORY_SCOPES,
    intro: "Ava üleriigiline kataloog „Konsulentide kontaktid“. Loend on jaotatud maakondade järgi.",
  },
  {
    id: "rmk-participation-directory",
    subject: /\b(?:rmk\w*|riigimetsa\w*)\b/u,
    action: /\b(?:kaasa\s+raak\w*|osale\w*|ettepanek\w*|arutelu\w*|kaasami\w*)\b/u,
    intro: "Ava RMK leht „Räägi kaasa!“, et leida avalikud arutelud ja ettepanekute esitamise võimalused.",
    allowsHow: true,
  },
  {
    id: "metsaportaal",
    request: FOREST_PORTAL_ENTRY,
    intro: "Ava Metsaportaal.",
  },
  {
    id: "metsaportaal",
    request: FOREST_NOTICE_ONLINE_ENTRY,
    intro: "Metsateatise esitamiseks ava Metsaportaal.",
  },
];

export function isActionScopedForestNavigationSource(id) {
  return FOREST_NAVIGATION.some((route) => route.id === id);
}

export function forestNavigationRequest(query) {
  const text = normalize(query);
  const matches = FOREST_NAVIGATION.filter(({ request, subject, action, requiredSubject, otherSubject }) => request
    ? request.test(text)
    : subject.test(text) && action.test(text)
      && (!requiredSubject || requiredSubject.test(text)) && !otherSubject?.test(text));
  if (!matches.length) return null;
  const route = matches[0];
  const asksWhere = route.request || /^(?:palun\s+)?(?:kus|kust|kuhu|kellelt|kelle\s+poole|ava|anna\s+link|leia)\b/u.test(text);
  const asksHow = route.allowsHow && /^(?:palun\s+)?kuidas\b/u.test(text);
  // A page is an answer only to a direction request. Keep mixed questions
  // on the ordinary path, even when they name one of these destinations.
  const asksForFacts = /\b(?:miks|kas|millal|mitu|kui\s+(?:palju|suur|kaua)|tohib|tohin|kohustus\w*|tingimus\w*|tahtaeg\w*|kehtiv\w*|riigiloiv\w*|tasuline|hind\w*|peab|pean)\b/u.test(text)
    || /\b(?:ja|ning|voi)\s+(?:mis|mida|milline|kui|kes|kus|kust|kuhu|kuidas|anna|otsi|leia|selgita|arvuta)\b/u.test(text)
    || /\b(?:19|20)\d{2}\b/u.test(text)
    || /[?!.;]\s*\S/u.test(query);
  const method = route.request?.exec(text)?.groups?.method;
  const qualified = !route.request && /\bkui\b/u.test(text);
  const outOfScope = route.geography
    && !route.geography.includes(classifyForestryGeographyScope(query).kind);
  return {
    route: method ? { ...route, intro: `Metsateatise ${method} esitamiseks ava Metsaportaal.` } : route,
    supported: Boolean(asksWhere || asksHow) && !asksForFacts && !qualified && !outOfScope
      && !route.excludes?.test(text) && matches.every((candidate) => candidate.id === route.id),
  };
}

const WASTE_FACILITIES_COUNTIES = [
  ["ida viru", "Ida-Virumaa"],
  ["laane viru", "Lääne-Virumaa"],
  ["harju", "Harjumaa"],
  ["hiiu", "Hiiumaa"],
  ["jogeva", "Jõgevamaa"],
  ["jarva", "Järvamaa"],
  ["laane", "Läänemaa"],
  ["polva", "Põlvamaa"],
  ["parnu", "Pärnumaa"],
  ["rapla", "Raplamaa"],
  ["saare", "Saaremaa"],
  ["tartu", "Tartumaa"],
  ["valga", "Valgamaa"],
  ["viljandi", "Viljandimaa"],
  ["voru", "Võrumaa"],
];
const UNSUPPORTED_WASTE_FACILITY_FACT_REQUEST = /\b(?:kas|milline|millised|mitu|arv|loetle|nimeta|aadress|lahim|avatud|lahti|praegu|hetkel|tana|homme|kell|telefon|kontakt|hind|tasuta|votab|voetakse|vastu|kehtiv|staatus|luba|operaator|kulkapp|elektroonikaromu|asbest|rehv|ohtlik)\w*\b/u;

function wasteFacilitiesCounty(normalized) {
  return WASTE_FACILITIES_COUNTIES.find(([stem]) => {
    const pattern = new RegExp(`\\b${stem.replace(" ", "[ -]")}(?:maa\\w*)?\\b`, "u");
    return pattern.test(normalized);
  })?.[1] || null;
}

export function wasteFacilitiesNavigationContext(query) {
  const normalized = normalize(query);
  const county = wasteFacilitiesCounty(normalized);
  const requestsFacilitiesMap = /\b(?:jaatmekaitluskoh|jaatmejaam)\w*\b/u.test(normalized)
    && Boolean(county || /\bkaart\w*\b/u.test(normalized));
  if (!requestsFacilitiesMap || UNSUPPORTED_WASTE_FACILITY_FACT_REQUEST.test(normalized)) return null;
  return { county };
}

export function specificQuestionMismatch(query, text) {
  const cleanQuery = normalize(query);
  const sourceText = normalize(text);
  if (/(?:metsa)?poleng|tulekahju|tuleoht/u.test(cleanQuery)
    && /(?:hoida|valtida|ennetada|kaitsta|ennetus|torje)/u.test(cleanQuery)) {
    return !/(?:poleng|tulekahju|tuleoht)/u.test(sourceText);
  }
  if (/eraldis/u.test(cleanQuery) && /(?:taotle|taotlus|taotlemine)/u.test(cleanQuery)) {
    return !/(?:eraldis|taotl|metsateatis)/u.test(sourceText);
  }
  return false;
}

export function ambiguousDomainGuidanceIds(root) {
  const ids = [];
  if (root === "ohk" || root === "ohukvaliteet" || root === "saaste") {
    ids.push("air-catalogue", "air-quality-live");
  } else if (root === "energia" || root === "elektriauto") {
    ids.push("renewable-energy-guidance");
  } else if (root === "vesi" || root === "jarv" || root === "jogi" || root === "meri" || root === "pohjavesi") {
    ids.push("groundwater-overview", "water-monitoring");
  } else if (root === "jaat" || root === "prugi") {
    ids.push("waste-reporting-data");
  } else if (root === "kliima" || root === "ilm" || root === "temperatuur" || root === "sademed") {
    ids.push("historical-weather-data", "weather-overview");
  } else if (root === "elurikkus" || root === "looduskaitse" || root === "kaitseala") {
    ids.push("biodiversity");
  } else if (root === "seire" || root === "andmed") {
    ids.push("kese-monitoring", "official-data-services");
  }
  return ids;
}
