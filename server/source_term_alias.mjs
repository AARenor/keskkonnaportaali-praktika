// An acronym must be explicitly parenthesized after its expanded name in a
// source statement. A translated alias is not a second, independent claim.
export function parentheticalAcronymDefinition(passage) {
  const text = String(passage || "");
  const open = text.indexOf("(");
  const close = text.indexOf(")", open + 1);
  if (open < 1 || close < 0) return null;
  const name = text.slice(0, open).trimEnd();
  const inside = text.slice(open + 1, close);
  const separator = inside.indexOf(";");
  const acronym = separator < 0 ? inside : inside.slice(0, separator);
  if (!/^\p{Lu}{2,12}$/u.test(acronym)) return null;
  if (separator >= 0) {
    const alias = inside.slice(separator + 1).trimStart();
    const translation = alias.slice(4).trimStart();
    if (!alias.startsWith("ingl ") || !/^[\p{L}\p{M}, .-]+$/u.test(translation)) return null;
  }
  if (!/^\p{Lu}[\p{L}\p{M}-]+(?:\s+[\p{Ll}][\p{L}\p{M}-]+){1,7}$/u.test(name)) return null;
  const tail = text.slice(close + 1);
  const predicate = tail.trimStart();
  if (tail === predicate || !/^(?:on|is|are)\b./u.test(predicate)) return null;
  return { name, acronym, predicate };
}

export function leadingDefinitionAcronym(value) {
  return String(value || "").match(/^(\p{Lu}{2,12})(?=\s+(?:on|is|are)\b)/u)?.[1] || "";
}
