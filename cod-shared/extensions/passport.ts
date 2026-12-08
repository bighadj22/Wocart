/**
 * An extension's passport: what it is, who publishes it, the platform
 * versions it works with, and the permissions it adds. Experimental: the
 * extension API may change in any release until it is declared stable.
 *
 * Extensions join a store only when it is built (`#extensions` in each app).
 * The build checks every passport and refuses the store if one fails.
 */
import { ALL_SCOPES } from "../rbac/scopes";
import { PLATFORM_VERSION } from "../platform/version";
import { checkAccessDeclaration } from "./access";
import { checkStorageDeclaration, type StorageDeclaration } from "./storage-declaration";
import { isRange, isVersion, satisfies } from "./versions";

/** The dashboard's languages: every label an extension shows is given in each. */
export const EXTENSION_LANGUAGES = ["ar", "en", "fr"] as const;
export type ExtensionLanguage = (typeof EXTENSION_LANGUAGES)[number];
export type Localized = Readonly<Record<ExtensionLanguage, string>>;

export interface ExtensionPassport<Key extends string = string, Action extends string = string> {
  /** Names everything the extension adds: `/api/ext/<key>`, `/ext/<key>`, `<key>:<action>`, `<key>_<tool>`. */
  readonly key: Key;
  readonly name: string;
  /** Semver. */
  readonly version: string;
  readonly publisher: string;
  /** The platform versions it works with: `^x.y.z`, or comparators such as `>=10.3.0 <11.0.0`. */
  readonly platform: string;
  /** One line on what it does, shown in the store's list of what is built into it. */
  readonly about: Localized;
  /** Each action becomes the permission `<key>:<action>`, given on the Team page. */
  readonly permissions: Readonly<Record<Action, Localized>>;
  /** Its own data: collections, and the fields it searches each by (`./storage`). Kept in the store's database, bound to its key. */
  readonly storage?: StorageDeclaration;
  /** The platform's scopes it reads and writes store data with (`./access`); a writing scope includes its reading. Some are never given. */
  readonly scopes?: readonly string[];
  /** The outside hosts it calls; any other is refused. */
  readonly hosts?: readonly string[];
  /** The secrets it needs, each with what it is for; read from `EXT_<KEY>__<NAME>`, never in code. */
  readonly secrets?: Readonly<Record<string, Localized>>;
  /** The whole store database: only for an extension Wocart trusts, and shown to the owner as such. */
  readonly storeDb?: true;
}

export const defineExtension = <const Key extends string, const Action extends string>(
  passport: ExtensionPassport<Key, Action>,
): ExtensionPassport<Key, Action> => passport;

export const permissionsOf = (passport: ExtensionPassport): string[] =>
  Object.keys(passport.permissions).map((action) => `${passport.key}:${action}`);

const FIELDS = new Set(["key", "name", "version", "publisher", "platform", "about", "permissions", "storage", "scopes", "hosts", "secrets", "storeDb"]);
const KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ACTION = /^[a-z][a-z0-9_]*$/;
const RESERVED = ["ext", "api", "auth", "store", "admin", "mcp"];

/** Names an extension cannot take: the platform's own routes, and the resource of every core permission (an App's permissions are named by its key). */
const TAKEN = new Set([...RESERVED, ...ALL_SCOPES.map((scope) => scope.split(":")[0]!)]);

function labelProblems(where: string, label: unknown): string[] {
  const given = (label ?? {}) as Partial<Record<string, unknown>>;
  return EXTENSION_LANGUAGES.filter((language) => typeof given[language] !== "string" || (given[language] as string).trim() === "").map(
    (language) => `${where} has no ${language} text`,
  );
}

/** Every reason the build refuses these extensions; empty when it accepts them. */
export function checkExtensions(passports: readonly ExtensionPassport[], platformVersion: string = PLATFORM_VERSION): string[] {
  const refusals: string[] = [];
  const seen = new Set<string>();
  for (const passport of passports) {
    const name = `Extension "${passport.key}"`;
    const refuse = (problem: string) => refusals.push(`${name}: ${problem}`);
    if (!KEY.test(passport.key) || passport.key.length < 2 || passport.key.length > 32) refuse("its key must be 2–32 lowercase letters, digits and single hyphens, starting with a letter");
    else if (TAKEN.has(passport.key)) refuse("its key is already the platform's (a route, a permission or an App); choose another");
    if (seen.has(passport.key)) refuse("two extensions have this key; each needs its own");
    seen.add(passport.key);
    for (const field of Object.keys(passport).filter((field) => !FIELDS.has(field))) {
      refuse(`its passport declares "${field}", which platform ${platformVersion} does not know; it needs a newer platform`);
    }
    if (!passport.name?.trim()) refuse("it has no name");
    if (!passport.publisher?.trim()) refuse("it has no publisher");
    if (!isVersion(passport.version ?? "")) refuse(`its version "${passport.version}" is not semver (x.y.z)`);
    if (!isRange(passport.platform ?? "")) refuse(`its platform range "${passport.platform}" is not one the platform reads (^x.y.z, or comparators such as ">=10.3.0 <11.0.0")`);
    else if (!satisfies(platformVersion, passport.platform)) refuse(`it works with platform ${passport.platform}, and this is platform ${platformVersion}; update the extension or the store`);
    for (const problem of labelProblems("its description", passport.about)) refuse(problem);
    const actions = Object.entries(passport.permissions ?? {});
    for (const [action, label] of actions) {
      if (!ACTION.test(action)) refuse(`its permission "${action}" must be lowercase letters, digits and underscores, starting with a letter`);
      for (const problem of labelProblems(`its permission "${action}"`, label)) refuse(problem);
    }
    for (const problem of checkStorageDeclaration(passport.storage)) refuse(problem);
    for (const problem of checkAccessDeclaration(passport)) refuse(problem);
    if (passport.secrets && typeof passport.secrets === "object" && !Array.isArray(passport.secrets)) {
      for (const [secret, label] of Object.entries(passport.secrets)) for (const problem of labelProblems(`its secret "${secret}"`, label)) refuse(problem);
    }
  }
  return refusals;
}

/** Throws one error naming every refusal, so a build fails with the whole list. */
export function assertExtensions(passports: readonly ExtensionPassport[], platformVersion: string = PLATFORM_VERSION): void {
  const refusals = checkExtensions(passports, platformVersion);
  if (refusals.length > 0) throw new Error(`The store's extensions were refused:\n- ${refusals.join("\n- ")}`);
}
