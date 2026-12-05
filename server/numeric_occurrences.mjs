export function canonicalNumber(value) {
  return String(value)
    .replace(/[\s\u00A0]/gu, "")
    .replace(",", ".")
    .replace(/^0+(?=\d)/u, "");
}

export function numberOccurrences(value) {
  const text = String(value || "").normalize("NFKC").toLocaleLowerCase("et");
  const numberPattern = /(?<![\p{L}\p{N}])(\d{1,3}(?:[\s\u00A0]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?![\p{L}\p{N}])/gu;
  return [...text.matchAll(numberPattern)].map((match) => {
    const tail = text.slice((match.index || 0) + match[0].length, (match.index || 0) + match[0].length + 42);
    const units = new Set();
    if (/^[\s.]*(?:%|protsent)/u.test(tail)) units.add("percent");
    if (/^[\s.]*(?:(?:miljon(?:it|i)?|tuhat)\s*)?(?:ha\b|hektar)/u.test(tail)) units.add("area");
    if (/^[\s.]*(?:miljon(?:it|i)?\s*)?(?:tm\b|tihumeet|m[³3]\b|kuupmeet)/u.test(tail)) units.add("volume");
    if (/^[\s.]*(?:miljon(?:it|i)?\s*)?(?:t\b|tonn|kg\b|kilogramm|g\b|gramm)/u.test(tail)) units.add("mass");
    if (/^[\s.]*(?:miljon(?:it|i)?)/u.test(tail)) units.add("million");
    if (/^[\s.]*(?:tuhat|tuhande)/u.test(tail)) units.add("thousand");
    if (/^[\s.]*(?:aasta|aastal|aastat|aastane)/u.test(tail)) units.add("year");
    return {
      number: canonicalNumber(match[1]),
      units,
      index: match.index || 0,
      end: (match.index || 0) + match[0].length,
    };
  });
}
