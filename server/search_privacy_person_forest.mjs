import {
  ADMIN_CONTEXT_ROOTS,
  DOMAIN_ROOTS,
  PERSON_CONTEXT_STOPWORD_PATTERN,
  normalize,
} from "./search_query_terms.mjs";
import {
  ENGLISH_CAPITALIZED_PERSON_NAME_SOURCE,
  ECOLOGICAL_MODIFIER_PATTERN,
  ECOLOGICAL_SUBJECT_PATTERN,
  PRIVATE_CONTACT_FIELD_PATTERN,
  PUBLIC_CONTACT_ROLE_PATTERN,
  PUBLIC_ORGANIZATION_PATTERN,
} from "./search_privacy_patterns.mjs";
import {
  CADASTRE_PATTERN,
  ENGLISH_PRIVATE_FOREST_QUALIFIER_PATTERN,
  ESTONIAN_BELONGING_PARTICIPLE_PATTERN,
  ESTONIAN_BELONGS_VERB_PATTERN,
  ESTONIAN_PRIVATE_OWNERSHIP_PATTERN,
  EXPLICIT_PRIVATE_FOREST_ASSET_PATTERN,
  FOLLOWING_FOREST_PERSON_LOOKUP_ACTION_PATTERN,
  PRIVATE_ASSET_LOOKUP_ACTION_PATTERN,
  PRIVATE_FOREST_ASSET_PATTERN,
  PUBLIC_FOREST_RELATION_TOKEN_PATTERN,
} from "./search_privacy_protected_area.mjs";
import { isEcologicalCommonNamePair, isSuspiciousIdentityFragment } from "./search_privacy_identity.mjs";
import { isForestMeasureModalFrame } from "./search_privacy_forest_grammar.mjs";
// Positive, limited stand-description vocabulary. Unknown words and genitive
// personal names are not proved public by this grammar.
const STAND_QUALITATIVE_ADJECTIVE = /^(?:hõre|hõreda|hõredam|hõredama|hõredas|horedam|hore|tihe|tiheda|tihedam|tihedama|tihedas|madal|madala|madalam|madalama|kõrge|kõrgeima|kõrgem|kõrgema|noor|noore|vanem|vanema|vana|suurem|suurema|väike|väikese|väiksem|väiksema)$/u;
const STAND_DEGREE_OR_DETERMINER = /^(?:mõni|moni|väga|vaga|üsna|usna|eriti|üpris|upris|pigem)$/u;
const MODAL_CLAUSE_WORD = /^(?:olema|et|seda|see|selle|sellele|selles|on|oli|oleks)$/u;
export function classifyPrivacyPersonForestRules(text, identityText, hasNamedIdentity) {
  const hasPrivateAssetReference = CADASTRE_PATTERN.test(text)
    || /\b(?:katastri(?:üksus|uksus|tunnus|number|andmed)\w*|(?:naaber|naabri)?kinnist\w*|maa(?:u|ü)ksus\w*|puurkaev\w*|aadress\w*)\b/iu.test(text);
  const hasPersonOrOwnerPredicate = ESTONIAN_PRIVATE_OWNERSHIP_PATTERN.test(text)
    || /\b(?:kontakt\w*|elanike?\s+nime\w*|(?:isiku|inimese|omaniku)\s+nimi\w*|kes\s+(?:kasutab|elab))\b/iu.test(text)
    || /\b(?:kellele|kelle)\b[\s\S]{0,80}\b(?:kuulu\w*|omandis|omanduses|valduses)\b/iu.test(text);
  const privateScopeWords = identityText.match(/[\p{L}\p{N}]+/gu) || [];
  const forestAssetIndex = privateScopeWords.findIndex((word) => PRIVATE_FOREST_ASSET_PATTERN.test(word));
  const isPotentialForestIdentityToken = (word) => {
    const normalizedWord = normalize(word);
    return !PRIVATE_CONTACT_FIELD_PATTERN.test(word)
      && !PERSON_CONTEXT_STOPWORD_PATTERN.test(word)
      && !PUBLIC_ORGANIZATION_PATTERN.test(word)
      && !PUBLIC_CONTACT_ROLE_PATTERN.test(word)
      && !PUBLIC_FOREST_RELATION_TOKEN_PATTERN.test(word)
      && !/^\d+$/u.test(word)
      && !ADMIN_CONTEXT_ROOTS.has(normalizedWord)
      && !(DOMAIN_ROOTS.has(normalizedWord) && !ECOLOGICAL_SUBJECT_PATTERN.test(word));
  };
  // A finite need verb followed by an ordinary stand adjective describes the
  // stand, not its owner. Only discard this local name candidate; every other
  // person, property and protected-location check still examines the input.
  const isGenericStandNeed = (index) => {
    const first = privateScopeWords[index - 2] || "";
    const second = privateScopeWords[index - 1] || "";
    const before = privateScopeWords[index - 3] || "";
    const question = /^(?:millal|miks|kuidas|kas)$/iu.test(before)
      || (/^(?:kaitset|hooldust|harvendamist)$/iu.test(before)
        && /^(?:millist|millistest|millal|miks|kuidas)$/iu.test(privateScopeWords[index - 4] || ""));
    return question
      && !hasPrivateAssetReference
      && /^puistu\p{L}*$/iu.test(privateScopeWords[index] || "")
      && /^(?:vajab|vajavad|talub|taluvad)$/u.test(first)
      && /^(?:noor|vana|keskealine|tihe)$/u.test(second);
  };
  // Recognize a typed descriptive subject, not a name pair, only directly
  // after a question and finite predicate. This is intentionally incomplete:
  // unrecognized words remain under the existing private-identity rules.
  const isGenericStandDescription = (index) => {
    const first = privateScopeWords[index - 2] || "";
    const second = privateScopeWords[index - 1] || "";
    return !hasPrivateAssetReference && !hasPersonOrOwnerPredicate
      && /^puistu\p{L}*$/u.test(privateScopeWords[index] || "")
      && /^(?:miks|kuidas|millal|kas)$/iu.test(privateScopeWords[index - 4] || "")
      && /^\p{Ll}{2,}(?:b|vad)$/u.test(privateScopeWords[index - 3] || "")
      && (STAND_DEGREE_OR_DETERMINER.test(first) || STAND_QUALITATIVE_ADJECTIVE.test(first))
      && privateScopeWords.slice(index + 1).every((word) => (
        !isSuspiciousIdentityFragment(word)
        || /^(?:teistest|varem|hiljem|aeglaselt|kiiresti|kiiremini|aeglasemalt)$/u.test(word)
      ))
      && STAND_QUALITATIVE_ADJECTIVE.test(second);
  };
  // An interrogative measure followed by a finite modal is not a possessive
  // person name. This changes only the candidate beside the forest asset;
  // independently detected people, ownership and identifiers remain in scope.
  const isGenericForestModalQuestion = (index) => {
    if (hasPrivateAssetReference || hasPersonOrOwnerPredicate
      || !isForestMeasureModalFrame(privateScopeWords[index - 3], privateScopeWords[index - 2], privateScopeWords[index - 1])) return false;
    // Unknown adjacent words after the asset can still be a lowercase name.
    // Recognize a typed forest-state noun plus an infinitive, not arbitrary
    // pairs; every unrecognized pair stays on the existing blocked path.
    const tailWords = privateScopeWords.slice(index + 1);
    return !tailWords.some((first, offset, tail) => {
      const second = tail[offset + 1] || "";
      if (!second || MODAL_CLAUSE_WORD.test(first) || MODAL_CLAUSE_WORD.test(second)
        || !isSuspiciousIdentityFragment(first) || !isSuspiciousIdentityFragment(second)) return false;
      return !((/^(?:seisund|seisundi|seisundit)$/u.test(first)
        && /^\p{Ll}{3,}(?:da|ta|ma)$/u.test(second))
        || (/^(?:küps|raieküps|sobiv|noor|vana|terve|kahjustat)(?:eks|aks)$/u.test(first)
          && /^\p{Ll}{3,}(?:taks|daks|takse|dakse)$/u.test(second)));
    });
  };
  const precedingForestIdentityFirst = privateScopeWords[forestAssetIndex - 2] || "";
  const precedingForestIdentitySecond = privateScopeWords[forestAssetIndex - 1] || "";
  // An interrogative suitability predicate followed by an age adjective is
  // not a two-token possessor ("kumb sobib noorele puistule"). Suppress only
  // this local pair; every other name and private lookup remains in the text.
  const isGenericStandSuitability = (/^(?:kumb|milline|millised)$/iu.test(privateScopeWords[forestAssetIndex - 3] || "")
    || (/^raie$/iu.test(privateScopeWords[forestAssetIndex - 3] || "")
      && /^(?:kumb|milline|millised)$/iu.test(privateScopeWords[forestAssetIndex - 4] || "")))
    && (/^(?:sobib|sobiks|sobivad|sobiksid)$/iu.test(precedingForestIdentityFirst)
      || /^(?:käib|kaib)$/u.test(precedingForestIdentityFirst))
    && /^(?:noore|vana|keskealise|noorele|vanale|keskealisele)$/iu.test(precedingForestIdentitySecond);
  // An interrogative concept noun followed by its finite predicate is not a
  // two-word possessor. Limit this to the grammatical pair immediately before
  // the forest; names elsewhere still pass through all association checks.
  const isGenericConceptQuestion = /^(?:milline|millised|milliseid|mis)$/iu.test(privateScopeWords[forestAssetIndex - 3] || "")
    && /^(?:tegur|tasand|põhimõt|pohimot)\p{L}*$/iu.test(precedingForestIdentityFirst)
    && /^(?:mõjuta|mojuta|tuleks)\p{L}*$/iu.test(precedingForestIdentitySecond)
    && !/\p{Lu}/u.test(precedingForestIdentityFirst + precedingForestIdentitySecond);
  const hasDirectNamedForestRelation = forestAssetIndex >= 2
    && !isGenericStandSuitability
    && !isGenericStandNeed(forestAssetIndex)
    && !isGenericStandDescription(forestAssetIndex)
    && !isGenericForestModalQuestion(forestAssetIndex)
    && !isGenericConceptQuestion
    && isPotentialForestIdentityToken(precedingForestIdentityFirst)
    && isPotentialForestIdentityToken(precedingForestIdentitySecond)
    && !isEcologicalCommonNamePair(precedingForestIdentityFirst, precedingForestIdentitySecond);
  const forestAssetWord = privateScopeWords[forestAssetIndex] || "";
  const followingForestWord = privateScopeWords[forestAssetIndex + 1] || "";
  const followingForestIdentityIndex = forestAssetIndex + (
    /^(?:forests?|woodlands?)$/iu.test(forestAssetWord)
      && ENGLISH_PRIVATE_FOREST_QUALIFIER_PATTERN.test(followingForestWord)
      ? 2
      : 1
  );
  const reviewedFollowingForestTopicPairs = [
    [/^(?:fire|wildfire)$/iu, /^(?:danger|risk|index|forecast)$/iu],
    [/^carbon$/iu, /^(?:storage|stock|sink|sequestration)$/iu],
    [/^age$/iu, /^(?:distribution|structure|classes|profile)$/iu],
    [/^coverage$/iu, /^(?:percentage|statistics|map|trend)$/iu],
    [/^health$/iu, /^(?:status|indicators|condition|assessment)$/iu],
    [/^management$/iu, /^(?:guidance|practices|policy|plans|methods|authority|rules)$/iu],
  ];
  const isReviewedFollowingForestTopicPair = (first, second) => (
    reviewedFollowingForestTopicPairs.some(([firstPattern, secondPattern]) => (
      firstPattern.test(first) && secondPattern.test(second)
    ))
  );
  const followingForestIdentityTokens = privateScopeWords.slice(followingForestIdentityIndex);
  const hasFollowingNamedForestRelation = forestAssetIndex >= 0
    && followingForestIdentityTokens.some((first, index) => {
      const second = followingForestIdentityTokens[index + 1] || "";
      const firstLooksLikeIdentity = isSuspiciousIdentityFragment(first)
        || ECOLOGICAL_SUBJECT_PATTERN.test(first)
        || ECOLOGICAL_MODIFIER_PATTERN.test(first);
      const secondLooksLikeIdentity = isSuspiciousIdentityFragment(second)
        || ECOLOGICAL_SUBJECT_PATTERN.test(second)
        || ECOLOGICAL_MODIFIER_PATTERN.test(second);
      return Boolean(second)
        && firstLooksLikeIdentity
        && secondLooksLikeIdentity
        && !isEcologicalCommonNamePair(first, second)
        && !isReviewedFollowingForestTopicPair(first, second);
    });
  const followingForestHasReviewedTopicPrefix = Boolean(followingForestIdentityTokens[0])
    && (/^(?:area|cover|coverage|age|carbon|fire|wildfire|health|management|habitat|water|species|restoration|ownership)$/iu
      .test(followingForestIdentityTokens[0])
      || followingForestIdentityTokens.some((first, index) => (
        isReviewedFollowingForestTopicPair(first, followingForestIdentityTokens[index + 1] || "")
      )));
  const hasFollowingStructuredCapitalizedName = new RegExp(
    String.raw`(?<!\p{L})(?:forest|woodland)(?!\p{L})[\s\S]{0,160}(?<!\p{L})${ENGLISH_CAPITALIZED_PERSON_NAME_SOURCE}[.!?]*$`,
    "u",
  ).test(text);
  // This association is already a bounded forest target plus a structurally
  // person-shaped residual. Resolve it before aggregate/environmental
  // allowlists so a safe topic prefix cannot override the private suffix.
  const hasFollowingForestLookupAction = FOLLOWING_FOREST_PERSON_LOOKUP_ACTION_PATTERN.test(text);
  if ((hasFollowingNamedForestRelation && hasFollowingForestLookupAction)
    || (hasFollowingStructuredCapitalizedName
      && (hasFollowingForestLookupAction || followingForestHasReviewedTopicPrefix))) {
    return { earlyPrivateForestLookup: true };
  }
  const hasExplicitPrivateForestAsset = EXPLICIT_PRIVATE_FOREST_ASSET_PATTERN.test(forestAssetWord)
    || (/^(?:forests?|woodlands?)$/iu.test(forestAssetWord)
      && ENGLISH_PRIVATE_FOREST_QUALIFIER_PATTERN.test(followingForestWord));
  const hasDativeForestPossession = privateScopeWords.some((word, copulaIndex) => {
    let identityEndIndex = -1;
    if (/^(?:on|oli|oleks|pole)$/iu.test(word)) {
      identityEndIndex = copulaIndex - 1;
    } else if (/^ole$/iu.test(word) && /^ei$/iu.test(privateScopeWords[copulaIndex - 1] || "")) {
      identityEndIndex = copulaIndex - 2;
    }
    if (identityEndIndex < 1
      || !hasExplicitPrivateForestAsset
      || forestAssetIndex <= copulaIndex
      || forestAssetIndex - copulaIndex > 3) return false;
    const identityFirst = privateScopeWords[identityEndIndex - 1] || "";
    const identitySecond = privateScopeWords[identityEndIndex] || "";
    return /(?:le|l)$/iu.test(identitySecond)
      && isPotentialForestIdentityToken(identityFirst)
      && isPotentialForestIdentityToken(identitySecond)
      && !isEcologicalCommonNamePair(identityFirst, identitySecond);
  });
  // A direct identity attached to a concrete private forest subdivision is
  // sufficient regardless of the request verb. Generic forest references
  // still require an explicit lookup/ownership relation so environmental
  // questions such as "how much forest" cannot synthesize a person.
  const hasNamedForestManagementAssociation = privateScopeWords.some((word, index) => {
    if (index < 2 || !PRIVATE_FOREST_ASSET_PATTERN.test(word)) return false;
    const before = privateScopeWords[index - 3] || "";
    const first = privateScopeWords[index - 2];
    const second = privateScopeWords[index - 1];
    // A standalone class qualifier cannot be one half of a person's name.
    // Names linked to that class remain subject to the other asset checks.
    if (/^(?:era|perekonna|isiklik|naabri|naaber)$/iu.test(first)
      || /^(?:era|perekonna|isiklik|naabri|naaber)$/iu.test(second)) return false;
    const genericStand = (/^(?:kumb|milline|millised)$/iu.test(before)
      || (/^raie$/iu.test(before)
        && /^(?:kumb|milline|millised)$/iu.test(privateScopeWords[index - 4] || "")))
      && (/^(?:sobib|sobiks|sobivad|sobiksid)$/iu.test(first)
        || /^(?:käib|kaib)$/u.test(first))
      && /^(?:noore|vana|keskealise|noorele|vanale|keskealisele)$/iu.test(second);
    const genericConcept = /^(?:milline|millised|milliseid|mis)$/iu.test(before)
      && /^(?:tegur|tasand|põhimõt|pohimot)\p{L}*$/iu.test(first)
      && /^(?:mõjuta|mojuta|tuleks)\p{L}*$/iu.test(second)
      && !/\p{Lu}/u.test(first + second);
    if (genericStand || genericConcept || isGenericStandNeed(index) || isGenericStandDescription(index)
      || isGenericForestModalQuestion(index)) return false;
    if (!isPotentialForestIdentityToken(first) || !isPotentialForestIdentityToken(second)
      || isEcologicalCommonNamePair(first, second)) return false;
    const following = privateScopeWords[index + 1] || "";
    const preceding = privateScopeWords[index - 3] || "";
    const caretakerLookup = /^kes$/iu.test(privateScopeWords[index - 4] || "")
      && /^(?:majandab|haldab|hooldab)$/iu.test(preceding)
      && isSuspiciousIdentityFragment(first)
      && /[aeiouõäöü]$/iu.test(second)
      && isSuspiciousIdentityFragment(second)
      && !/^(?:küla|kula|valla|linna|riigi|maakonna)$/iu.test(second);
    return /^(?:majanda|halda|hoolda)\p{L}*$/iu.test(following)
      || /^(?:mitte|not|except|excluding)$/iu.test(preceding)
      || caretakerLookup;
  });
  // A named forest can follow a beneficiary in the same provision clause.
  // Keep the existing name-pair test, and inspect only a bounded span of
  // original text so a verb in another sentence cannot supply the relation.
  const namedHabitatProviderForest = hasDirectNamedForestRelation
    && /(?<!\p{L})elupai[kg]\p{L}*(?!\p{L})/iu.test(text)
    && ((providerTokens) => providerTokens.some((token, index) => {
      if (token[0] !== forestAssetWord || index < 3
        || providerTokens[index - 2][0] !== precedingForestIdentityFirst
        || providerTokens[index - 1][0] !== precedingForestIdentitySecond) return false;
      return providerTokens.slice(Math.max(0, index - 6), index - 2).some((verb) => (
        /^(?:pakub|pakuvad|annab|annavad|loob|loovad)$/iu.test(verb[0])
          && /^[\p{L}\s]+$/u.test(text.slice(verb.index, token.index + token[0].length))
      ));
    }))([...text.matchAll(/[\p{L}\p{N}]+/gu)]);
  const hasNamedForestAssetLookup = hasDirectNamedForestRelation
    && (hasExplicitPrivateForestAsset
      || namedHabitatProviderForest
      || PRIVATE_ASSET_LOOKUP_ACTION_PATTERN.test(text)
      || ESTONIAN_PRIVATE_OWNERSHIP_PATTERN.test(text)
      || hasNamedForestManagementAssociation
      || /(?:'s|’s)\s+(?:forest|woodland)\b/iu.test(text));
  const belongingParticipleIndex = privateScopeWords.findIndex((word) => (
    ESTONIAN_BELONGING_PARTICIPLE_PATTERN.test(word)
  ));
  const belongsVerbIndex = privateScopeWords.findIndex((word) => ESTONIAN_BELONGS_VERB_PATTERN.test(word));
  const forestBeforeBelongsVerb = belongsVerbIndex > forestAssetIndex
    && forestAssetIndex >= 0
    && belongsVerbIndex - forestAssetIndex <= 6;
  const dativePersonBeforeBelongsVerb = belongsVerbIndex >= 2
    && forestAssetIndex > belongsVerbIndex
    && forestAssetIndex - belongsVerbIndex <= 4
    && /(?:le|l)$/iu.test(privateScopeWords[belongsVerbIndex - 1]);
  const belongingParticipleNearForest = belongingParticipleIndex >= 0
    && forestAssetIndex >= 0
    && Math.abs(belongingParticipleIndex - forestAssetIndex) <= 4;
  const hasNamedForestOwnership = forestAssetIndex >= 0
    && hasNamedIdentity
    && (ESTONIAN_PRIVATE_OWNERSHIP_PATTERN.test(text)
      || forestBeforeBelongsVerb
      || dativePersonBeforeBelongsVerb
      || hasDativeForestPossession
      || belongingParticipleNearForest);
  return {
    earlyPrivateForestLookup: false,
    hasNamedForestAssetLookup,
    hasNamedForestManagementAssociation,
    hasNamedForestOwnership,
    hasPersonOrOwnerPredicate,
    hasPrivateAssetReference,
  };
}

