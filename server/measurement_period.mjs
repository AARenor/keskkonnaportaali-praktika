// A dated report and a dated observation are different things. Call this on
// the actual sentence containing the measurement, not on the document date.
const YEAR = /\b(?:19|20)\d{2}\b/gu;
const REPORT_AFTER = /^\s*\.?\s*(?:aasta(?:l|s|st)?\s+)?(?:[a-z]+(?:-[a-z]+)?\s+){0,3}(?:aruann\w*|aruande\w*|raport\w*|aastaraamat\w*|valjaann\w*|dokumend\w*|ulevaat\w*|uuring\w*|avaldat\w*|avaldati|ilmus|ilmusid|koostat\w*|koostati|uuendat\w*|uuendati)\b/u;
const REPORT_BEFORE = /\b(?:avaldati|avaldatud|ilmunud|ilmus|koostati|koostatud|uuendati|uuendatud|valja antud)\s*$/u;
const RELATIVE_PERIOD = /\b(?:(?:eelmise|eelmisel|eelnenud|eelneva|varasema|varasemal|jargmise|jargmisel|moodunud)\s+(?:aasta\w*|periood\w*)|aasta\s+(?:varem|hiljem)|mullu|tunamullu)\b/u;

export function measurementPeriodMatches(passage, requestedYear) {
  const year = String(requestedYear || "");
  if (!/^(?:19|20)\d{2}$/u.test(year) || typeof passage !== "string") return false;
  const text = passage.toLocaleLowerCase("et").normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (RELATIVE_PERIOD.test(text)) return false;
  const observations = new Set();
  for (const match of text.matchAll(YEAR)) {
    const before = text.slice(Math.max(0, match.index - 80), match.index);
    const after = text.slice(match.index + match[0].length, match.index + 160);
    if (REPORT_BEFORE.test(before) || REPORT_AFTER.test(after)) continue;
    observations.add(match[0]);
  }
  return observations.size === 1 && observations.has(year);
}
