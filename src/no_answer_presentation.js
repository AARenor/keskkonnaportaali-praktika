import { NO_ANSWER_INTRO } from "../server/no_answer_message.mjs";
import { safeExternalHref } from "./url-safety.js";

// An older live server can still be paired briefly with newer browser assets.
const LEGACY_NO_ANSWER_INTRO = "Meil ei ole sellele küsimusele vastust. Meie allikatest ei leidnud me selget ja usaldusväärset vastust.";

export function isGenericNoAnswerIntro(value) {
  const text = String(value || "").trim();
  return text === NO_ANSWER_INTRO || text === LEGACY_NO_ANSWER_INTRO;
}

export function displayNoAnswerIntro(value) {
  return isGenericNoAnswerIntro(value) ? NO_ANSWER_INTRO : value;
}

export function hasAnswerCitations(answer) {
  return Boolean(answer?.introCitations?.length)
    || (Array.isArray(answer?.parts) && answer.parts.some((part) => part?.citations?.length));
}

function normalizedWords(value) {
  return String(value || "").toLocaleLowerCase("et").normalize("NFD")
    .replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]+/gu, " ").trim().replace(/\s+/gu, " ");
}

// A public source has crossed the server's official URL gate. Merely ranking a
// listing item is not proof of either an official destination or relevance.
// A separately projected source must match the visible item and the reader must
// have named its full title. This link is navigation, never answer evidence.
export function noAnswerNavigation(query, listing, sources) {
  const question = normalizedWords(String(query || "").slice(0, 512));
  if (!question || /\b(?:ei|pole|mitte|ara|ilma|valja\s+arvatud)\b/u.test(question)) return null;
  const visible = Array.isArray(listing?.items) ? listing.items : [];
  const approved = Array.isArray(sources) ? sources : [];
  for (const [index, item] of visible.entries()) {
    if (item?.sourceTier !== "official" || typeof item.id !== "string"
      || typeof item.title !== "string" || item.title.length > 150) continue;
    const title = normalizedWords(item.title);
    if (title.split(" ").filter((word) => word.length >= 3).length < 2 || title === question
      || !` ${question} `.includes(` ${title} `)) continue;
    const href = safeExternalHref(item.url);
    if (!href) continue;
    const parsed = new URL(href);
    if (parsed.username || parsed.password) continue;
    if (!approved.some((source) => source?.sourceTier === "official" && source.id === item.id
      && source.url === item.url && source.title === item.title)) continue;
    return { index, id: item.id, title: item.title, url: item.url };
  }
  return null;
}
