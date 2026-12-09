/**
 * An extension's passport, on this platform. The passport's shape and the
 * rules that hold on every platform are the extension contract's
 * (`wocart-extension`); this adds what this platform refuses: a key it
 * keeps, a scope it does not give, a range it is outside, two extensions with
 * one key.
 *
 * Extensions join a store only when it is built (`#extensions` in each app).
 * The build checks every passport and refuses the store if one fails.
 */
import { ALL_SCOPES } from "../rbac/scopes";
import { PLATFORM_VERSION } from "../platform/version";
import { checkPassport, type PlatformFacts } from "../../wocart-extension/src/passport";
import { platformScopeProblem } from "./access";

export {
  EXTENSION_LANGUAGES,
  defineExtension,
  permissionsOf,
  type ExtensionLanguage,
  type ExtensionPassport,
  type Localized,
} from "../../wocart-extension/src/passport";
import type { ExtensionPassport } from "../../wocart-extension/src/passport";

const RESERVED = ["ext", "api", "auth", "store", "admin", "mcp"];

/** Names an extension cannot take: the platform's own routes, and the resource of every core permission (an App's permissions are named by its key). */
const TAKEN: ReadonlySet<string> = new Set([...RESERVED, ...ALL_SCOPES.map((scope) => scope.split(":")[0]!)]);

/** What this platform adds to the contract's check. */
export const platformFacts = (version: string = PLATFORM_VERSION): PlatformFacts => ({ version, takenKeys: TAKEN, scopeProblem: platformScopeProblem });

/** Every reason the build refuses these extensions; empty when it accepts them. */
export function checkExtensions(passports: readonly ExtensionPassport[], platformVersion: string = PLATFORM_VERSION): string[] {
  const refusals: string[] = [];
  const facts = platformFacts(platformVersion);
  const seen = new Set<string>();
  for (const passport of passports) {
    refusals.push(...checkPassport(passport, facts));
    if (seen.has(passport.key)) refusals.push(`Extension "${passport.key}": two extensions have this key; each needs its own`);
    seen.add(passport.key);
  }
  return refusals;
}

/** Throws one error naming every refusal, so a build fails with the whole list. */
export function assertExtensions(passports: readonly ExtensionPassport[], platformVersion: string = PLATFORM_VERSION): void {
  const refusals = checkExtensions(passports, platformVersion);
  if (refusals.length > 0) throw new Error(`The store's extensions were refused:\n- ${refusals.join("\n- ")}`);
}
