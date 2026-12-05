import { createListingWindowCache } from "./listing_window.mjs";

export const corpusListingWindows = createListingWindowCache();

export function invalidateAfterHydrationAttempt(result) {
  if (!Number.isInteger(result?.rowCount) || result.rowCount < 0
    || typeof result.possiblyRevoked !== "boolean") {
    corpusListingWindows.clear({ sourcePolicyChanged: true });
  } else if (result.rowCount > 0) {
    if (result.possiblyRevoked) corpusListingWindows.clear({ sourcePolicyChanged: true });
    else corpusListingWindows.clearFreshness();
  }
}
