import { sourcePolicyWitness } from "./source_policy.mjs";

const COPY_USES = ["retainBody", "indexBody", "displaySnippet", "answerEvidence"];

// The previous row is read under the writer's transaction lock. `policy_valid`
// includes the resource, stored body hash and observation-time binding.
export function sourcePermissionChange(previous, nextPolicy, nextPolicyValid, now = Date.now()) {
  if (!previous || !previous.is_available || !previous.has_copy) return "none";
  const metadata = previous.metadata;
  const metadataObject = metadata && typeof metadata === "object" && !Array.isArray(metadata);
  if (metadataObject && String(metadata.robots_noindex) === "true") return "none";
  const hasPolicy = metadataObject && Object.hasOwn(metadata, "source_policy");
  const reviewed = previous.source_key === "reviewed-catalogue-source";
  if (!hasPolicy && !reviewed && previous.body_index_allowed !== true && metadataObject) return "none";

  const next = nextPolicyValid ? sourcePolicyWitness(nextPolicy) : null;
  const prior = previous.policy_valid && hasPolicy ? sourcePolicyWitness(metadata.source_policy) : null;
  if (!prior) {
    // Unknown prior policy may already have released text. Only a fully
    // unrestricted new witness proves that no permission was narrowed.
    const unrestricted = next && COPY_USES.every((use) => next.use[use])
      && next.directives.maxSnippetChars === null && next.directives.unavailableAfter === null;
    return unrestricted ? "none" : "policy";
  }
  const priorExpiry = prior.directives.unavailableAfter
    ? Date.parse(prior.directives.unavailableAfter) : Infinity;
  if (priorExpiry <= now) return "none";
  const nextExpiry = next?.directives.unavailableAfter
    ? Date.parse(next.directives.unavailableAfter) : Infinity;
  const expiryReduced = Boolean(next) && nextExpiry < priorExpiry;
  const beforeCap = prior.directives.maxSnippetChars ?? Infinity;
  const afterCap = next?.directives.maxSnippetChars ?? Infinity;
  const copyPreviouslyAllowed = prior.use.displaySnippet || prior.use.answerEvidence;
  if (copyPreviouslyAllowed && (!next
    || COPY_USES.some((use) => prior.use[use] && !next.use[use])
    || afterCap < beforeCap || expiryReduced)) return "policy";

  const indexPreviouslyAllowed = prior.use.indexBody && previous.body_index_allowed !== false;
  if (indexPreviouslyAllowed && (!next || !next.use.indexBody || expiryReduced)) return "pager";
  return "none";
}
