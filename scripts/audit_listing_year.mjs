// Prefer the machine year used by filtering. A malformed present value fails
// closed; the display label is only a fallback for older responses.
export function publishedYear(item) {
  if (item?.publicationYear !== undefined) {
    return Number.isInteger(item.publicationYear) && item.publicationYear >= 1 && item.publicationYear <= 9999
      ? item.publicationYear : null;
  }
  const label = String(item?.published || "");
  const match = label.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/u);
  return match ? Number(match[1]) : null;
}
