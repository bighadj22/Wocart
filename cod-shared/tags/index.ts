/**
 * Storefront Tags: the third-party scripts a store's Apps put on its pages,
 * which receive the shopper's actions (Clarity, PostHog). The server decides
 * which run and with what; `/store/config.tags` carries the decision; the
 * storefront SDK loads them. A tag is never a script address: the SDK owns
 * every vendor URL, and there is no "paste any script" field.
 */

import { storefrontClarity, type StorefrontClarity } from "./clarity";
import { storefrontPostHog, type StorefrontPostHog } from "./posthog";

export interface StorefrontTags {
  clarity: StorefrontClarity | null;
  posthog: StorefrontPostHog | null;
}

/** The tags `/store/config` serves, from the store row's App setups: each null unless set up and on. */
export function resolveStorefrontTags(row: { clarityJson: string | null; posthogJson: string | null }): StorefrontTags {
  return { clarity: storefrontClarity(row.clarityJson), posthog: storefrontPostHog(row.posthogJson) };
}
