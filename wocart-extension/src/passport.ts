/**
 * An extension's passport (experimental): what it is, who publishes it, the
 * platform versions it works with, the permissions it adds, and everything it
 * reaches beyond its own screens: its data, the store's data, outside hosts
 * and secrets. A store's build checks every passport against its platform
 * and refuses the store if one fails; `checkPassport` without a platform
 * gives an extension's author the same refusals that hold on every platform.
 */
import { checkSettingsDeclaration, type SettingsDeclaration } from "./settings.js";
import { checkStorageDeclaration, type StorageDeclaration } from "./storage.js";
import { isRange, isVersion, satisfies } from "./versions.js";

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
  /** Its own data: collections, and the fields it searches each by. Kept in the store's database, bound to its key. */
  readonly storage?: StorageDeclaration;
  /** The platform's scopes it reads and writes store data with; a writing scope includes its reading. Some are never given. */
  readonly scopes?: readonly string[];
  /** The outside hosts it calls; any other is refused. */
  readonly hosts?: readonly string[];
  /** The secrets it needs, each with what it is for: the owner types them in the extension's form, or the store's server sets `EXT_<KEY>__<NAME>`. Never in code. */
  readonly secrets?: Readonly<Record<string, Localized>>;
  /** The choices the store's owner makes, in a form the dashboard builds; read as `ctx.settings`. */
  readonly settings?: SettingsDeclaration;
  /** The whole store database: only for an extension Wocart trusts, and shown to the owner as such. */
  readonly storeDb?: true;
  /** The store's Media Library (`ctx.media`): its images, and uploads behind the permission `<key>:<upload>`. */
  readonly media?: { readonly upload: NoInfer<Action> };
}

export const defineExtension = <const Key extends string, const Action extends string, const Settings extends SettingsDeclaration = Record<never, never>>(
  passport: ExtensionPassport<Key, Action> & { readonly settings?: Settings },
): ExtensionPassport<Key, Action> & { readonly settings?: Settings } => passport;

export const permissionsOf = (passport: ExtensionPassport): string[] =>
  Object.keys(passport.permissions).map((action) => `${passport.key}:${action}`);

/** What a store's platform adds to the check: its version, the keys it keeps, and which scopes it gives. */
export interface PlatformFacts {
  readonly version: string;
  /** Names an extension cannot take: the platform's own routes and the resource of each of its permissions. */
  readonly takenKeys: ReadonlySet<string>;
  /** Why the platform does not give this scope, or null when it does. */
  scopeProblem(scope: string): string | null;
}

export const PASSPORT_FIELDS: readonly string[] = ["key", "name", "version", "publisher", "platform", "about", "permissions", "storage", "scopes", "hosts", "secrets", "settings", "storeDb", "media"];
const FIELDS = new Set(PASSPORT_FIELDS);
const KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ACTION = /^[a-z][a-z0-9_]*$/;
const SCOPE = /^[a-z][a-z0-9_-]*:[a-z][a-z0-9_]*$/;
const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const SECRET = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

export const ACCESS_LIMITS = { hosts: 16, secrets: 16 } as const;

/** Whether `hostname` is one the extension declared: exactly, or under a `*.` host (not the bare domain). */
export function hostAllowed(hosts: readonly string[], hostname: string): boolean {
  const host = hostname.toLowerCase();
  return hosts.some((declared) => (declared.startsWith("*.") ? host.endsWith(declared.slice(1)) : host === declared));
}

/**
 * Where a declared secret is read from: `EXT_<KEY>__<NAME>`. No extension can
 * name one of the platform's secrets, nor another extension's: keys have no
 * underscores and names no double ones, so every pair gives its own name.
 */
export const secretBinding = (key: string, name: string): string => `EXT_${key.toUpperCase().replace(/-/g, "_")}__${name}`;

export interface AccessDeclaration {
  readonly scopes?: readonly string[];
  readonly hosts?: readonly string[];
  readonly secrets?: Readonly<Record<string, unknown>>;
  readonly storeDb?: unknown;
}

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const anyScope = (scope: string) => (SCOPE.test(scope) ? null : `its scope "${scope}" is not one of the platform's`);

/** Every problem with what an extension declares it reaches; empty when it is accepted. Labels are checked with the passport's. */
export function checkAccessDeclaration(access: AccessDeclaration, scopeProblem: (scope: string) => string | null = anyScope): string[] {
  const problems: string[] = [];
  const { scopes, hosts, secrets, storeDb } = access;
  if (scopes !== undefined) {
    if (!isList(scopes)) problems.push("its scopes are a list of the platform's scopes");
    else {
      const seen = new Set<unknown>();
      for (const scope of scopes) {
        const problem = typeof scope === "string" ? scopeProblem(scope) : `its scope "${String(scope)}" is not one of the platform's`;
        if (problem) problems.push(problem);
        if (seen.has(scope)) problems.push(`its scope "${String(scope)}" is listed twice`);
        seen.add(scope);
      }
    }
  }
  if (hosts !== undefined) {
    if (!isList(hosts)) problems.push("its hosts are a list of host names");
    else {
      if (hosts.length > ACCESS_LIMITS.hosts) problems.push(`it declares ${hosts.length} hosts; at most ${ACCESS_LIMITS.hosts}`);
      const seen = new Set<unknown>();
      for (const host of hosts) {
        if (typeof host !== "string" || host.length > 253 || !HOST.test(host)) problems.push(`its host "${String(host)}" is not a host name: lowercase, no scheme, port, path or IP address, "*." only in front`);
        if (seen.has(host)) problems.push(`its host "${String(host)}" is listed twice`);
        seen.add(host);
      }
    }
  }
  if (secrets !== undefined) {
    if (!isRecord(secrets)) problems.push("its secrets are { NAME: what it is for, in each language }");
    else {
      const names = Object.keys(secrets);
      if (names.length > ACCESS_LIMITS.secrets) problems.push(`it declares ${names.length} secrets; at most ${ACCESS_LIMITS.secrets}`);
      for (const name of names) {
        if (name.length > 48 || !SECRET.test(name)) problems.push(`its secret "${name}" must be 1–48 uppercase letters and digits, single underscores between them`);
      }
    }
  }
  if (storeDb !== undefined && storeDb !== true) problems.push("its storeDb is true or left out");
  return problems;
}

/** The problems with a label that must be given in every dashboard language. */
export function labelProblems(where: string, label: unknown): string[] {
  const given = (label ?? {}) as Partial<Record<string, unknown>>;
  return EXTENSION_LANGUAGES.filter((language) => typeof given[language] !== "string" || (given[language] as string).trim() === "").map(
    (language) => `${where} has no ${language} text`,
  );
}

/**
 * Every reason a passport is refused, each naming the extension; empty when
 * it is accepted. With a platform's facts, also what that platform refuses:
 * a key it keeps, a scope it does not give, a range it is outside.
 */
export function checkPassport(passport: ExtensionPassport, platform?: PlatformFacts): string[] {
  const refusals: string[] = [];
  const refuse = (problem: string) => refusals.push(`Extension "${passport.key}": ${problem}`);
  if (typeof passport.key !== "string" || !KEY.test(passport.key) || passport.key.length < 2 || passport.key.length > 32) refuse("its key must be 2–32 lowercase letters, digits and single hyphens, starting with a letter");
  else if (platform?.takenKeys.has(passport.key)) refuse("its key is already the platform's (a route, a permission or an App); choose another");
  for (const field of Object.keys(passport).filter((field) => !FIELDS.has(field))) {
    refuse(platform ? `its passport declares "${field}", which platform ${platform.version} does not know; it needs a newer platform` : `its passport declares "${field}", which is not a passport field`);
  }
  if (typeof passport.name !== "string" || !passport.name.trim()) refuse("it has no name");
  if (typeof passport.publisher !== "string" || !passport.publisher.trim()) refuse("it has no publisher");
  if (!isVersion(String(passport.version ?? ""))) refuse(`its version "${passport.version}" is not semver (x.y.z)`);
  if (!isRange(String(passport.platform ?? ""))) refuse(`its platform range "${passport.platform}" is not one the platform reads (^x.y.z, or comparators such as ">=10.3.0 <11.0.0")`);
  else if (platform && !satisfies(platform.version, passport.platform)) refuse(`it works with platform ${passport.platform}, and this is platform ${platform.version}; update the extension or the store`);
  for (const problem of labelProblems("its description", passport.about)) refuse(problem);
  for (const [action, label] of Object.entries(passport.permissions ?? {})) {
    if (!ACTION.test(action)) refuse(`its permission "${action}" must be lowercase letters, digits and underscores, starting with a letter`);
    for (const problem of labelProblems(`its permission "${action}"`, label)) refuse(problem);
  }
  for (const problem of checkStorageDeclaration(passport.storage)) refuse(problem);
  for (const problem of checkAccessDeclaration(passport, platform ? (scope) => platform.scopeProblem(scope) : undefined)) refuse(problem);
  if (isRecord(passport.secrets)) {
    for (const [secret, label] of Object.entries(passport.secrets)) for (const problem of labelProblems(`its secret "${secret}"`, label)) refuse(problem);
  }
  for (const problem of checkSettingsDeclaration(passport.settings)) refuse(problem);
  const media: unknown = passport.media;
  if (media !== undefined) {
    if (!isRecord(media) || Object.keys(media).some((field) => field !== "upload")) refuse('its media is { upload: "<one of its permissions>" }');
    else if (typeof media.upload !== "string" || !Object.hasOwn(passport.permissions ?? {}, media.upload)) refuse(`its media uploads behind "${String(media.upload)}", which is not one of its permissions`);
  }
  return refusals;
}
