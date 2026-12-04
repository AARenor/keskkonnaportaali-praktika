import { publicSourceWitnessKey } from "../server/source-identity.mjs";

// Location metadata is a request hint, never proof. Only the returned frozen
// page, at the claimed absolute rank, can establish a later-page witness.
export async function verifiedListingWitnesses(sources, listing, fetchPage) {
  const found = new Set();
  const visible = new Set((Array.isArray(listing?.items) ? listing.items : []).map(publicSourceWitnessKey).filter(Boolean));
  const pending = new Map();
  for (const source of sources) {
    const key = publicSourceWitnessKey(source);
    if (!key) continue;
    const hasLocation = source.listingRank !== undefined || source.listingPage !== undefined || source.listingWindowId !== undefined;
    if (!hasLocation && visible.has(key)) { found.add(source); continue; }
    const { listingRank: rank, listingPage: page, listingWindowId: windowId } = source;
    const size = listing?.pageSize;
    if (!Number.isInteger(size) || size < 1 || !Number.isInteger(rank) || rank < 1
      || !Number.isInteger(page) || page < 1 || page > 3 || page > listing.pageCount
      || Math.floor((rank - 1) / size) + 1 !== page
      || !windowId || windowId !== listing.windowId) continue;
    if (page === 1) {
      if (listing.page === 1 && Array.isArray(listing.items)
        && publicSourceWitnessKey(listing.items[rank - 1]) === key) found.add(source);
      continue;
    }
    if (!pending.has(page)) pending.set(page, []);
    pending.get(page).push({ source, key, rank });
  }
  for (const [page, candidates] of pending) {
    let returned;
    try { returned = await fetchPage(page); } catch { continue; }
    if (!returned || returned.windowExpired || returned.windowId !== listing.windowId
      || returned.queryRevision !== listing.queryRevision || returned.page !== page
      || returned.pageSize !== listing.pageSize || !Array.isArray(returned.items)
      || returned.items.length > listing.pageSize) continue;
    for (const { source, key, rank } of candidates) {
      if (publicSourceWitnessKey(returned.items[(rank - 1) % listing.pageSize]) === key) found.add(source);
    }
  }
  return found;
}
