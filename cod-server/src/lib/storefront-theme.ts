/**
 * What the store's live theme says it can do, read from the file every theme
 * serves about itself (`/wocart-theme.json`, `abilities`). Asked when a
 * merchant turns on something an older theme cannot show; never on a
 * shopper's request, and never stored: the answer is the site's of today.
 */
import type { AppDb } from "@/db";
import { resolveStorefrontBaseUrl } from "../../../cod-shared/queries/landing-pages";

/** `online-only`: its order forms work in a store that takes no cash on delivery. */
export type StorefrontAbility = "online-only";

const TIMEOUT_MS = 6_000;

const addressOf = (base: string) => new URL("/wocart-theme.json", /^https:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base) ? base.replace("https:", "http:") : base);

/** Null when the site cannot be asked, or is no theme that says. */
export async function storefrontCan(db: AppDb, fallbackUrl: string | undefined, ability: StorefrontAbility): Promise<boolean | null> {
  const base = await resolveStorefrontBaseUrl(db, fallbackUrl);
  if (!base) return null;
  try {
    const response = await fetch(addressOf(base), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const theme = (await response.json()) as { contractVersion?: unknown; abilities?: unknown } | null;
    if (typeof theme?.contractVersion !== "number") return null;
    return Array.isArray(theme.abilities) && theme.abilities.includes(ability);
  } catch {
    return null;
  }
}
