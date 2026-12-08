/**
 * What an extension may reach beyond its own data (experimental): the
 * platform's scopes it reads and writes store data with, the outside hosts
 * it calls, the secrets it needs, and, for an extension Wocart trusts, the
 * whole store database. The passport declares them; the build checks them
 * here; the server builds the extension's `ctx` from them and from nothing
 * else.
 */
import { ALL_SCOPES, SCOPES } from "../rbac/scopes";

/** Scopes no extension is given, whatever it declares, and why. */
export const FORBIDDEN_SCOPES: Readonly<Partial<Record<string, string>>> = {
  [SCOPES.TEAM_MANAGE]: "it manages members and what they may do",
  [SCOPES.SETTINGS_TEAM]: "it manages members and what they may do",
  [SCOPES.MCP_VIEW]: "it opens the store to AI agents",
  [SCOPES.INTEGRATIONS_MANAGE]: "it holds the keys of the services the store sends its events to",
  [SCOPES.DELIVERY_CREATE]: "it holds carrier keys",
  [SCOPES.DELIVERY_UPDATE]: "it holds carrier keys",
  [SCOPES.DELIVERY_DELETE]: "it holds carrier keys",
  [SCOPES.TELEGRAM_MANAGE]: "it holds the Telegram bot's token",
  [SCOPES.SENDILI_MANAGE]: "it holds the email service's key",
  [SCOPES.DZVERIFY_MANAGE]: "it holds the phone check's key",
  [SCOPES.TURNSTILE_MANAGE]: "it holds the bot check's secret key",
};

/** Scopes that show the names, phone numbers, addresses or emails of customers or members. */
export const PERSONAL_DATA_SCOPES: ReadonlySet<string> = new Set([
  SCOPES.ORDERS_READ,
  SCOPES.ORDERS_READ_ASSIGNED,
  SCOPES.CUSTOMERS_READ,
  SCOPES.ABANDONED_ORDERS_READ,
  SCOPES.REVIEWS_READ,
  SCOPES.TEAM_READ,
]);

const KNOWN: ReadonlySet<string> = new Set(ALL_SCOPES);

/** The scopes declared, with the reading each writing scope includes: `orders:update` includes `orders:read`. */
export function grantedScopes(declared: readonly string[]): Set<string> {
  const granted = new Set<string>();
  for (const scope of declared) {
    if (!KNOWN.has(scope) || FORBIDDEN_SCOPES[scope]) continue;
    granted.add(scope);
    const [resource, action] = scope.split(":") as [string, string];
    const read = `${resource}:read`;
    if (!action.startsWith("read") && KNOWN.has(read)) granted.add(read);
  }
  return granted;
}

/** Whether these granted scopes show personal data, the reading a write includes counted. */
export const showsPersonalData = (granted: ReadonlySet<string>): boolean => [...granted].some((scope) => PERSONAL_DATA_SCOPES.has(scope));

export const ACCESS_LIMITS = { hosts: 16, secrets: 16 } as const;

const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const SECRET = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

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

/** Every problem with what an extension declares it reaches; empty when the platform accepts it. Labels are checked with the passport's. */
export function checkAccessDeclaration(access: AccessDeclaration): string[] {
  const problems: string[] = [];
  const { scopes, hosts, secrets, storeDb } = access;
  if (scopes !== undefined) {
    if (!isList(scopes)) problems.push("its scopes are a list of the platform's scopes");
    else {
      const seen = new Set<unknown>();
      for (const scope of scopes) {
        if (typeof scope !== "string" || !KNOWN.has(scope)) problems.push(`its scope "${String(scope)}" is not one of the platform's`);
        else if (FORBIDDEN_SCOPES[scope]) problems.push(`its scope "${scope}" is never given to an extension: ${FORBIDDEN_SCOPES[scope]}`);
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
