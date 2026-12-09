/**
 * What an extension may reach beyond its own data (experimental): the
 * platform's scopes it reads and writes store data with, the outside hosts
 * it calls, the secrets it needs, and, for an extension Wocart trusts, the
 * whole store database. The passport declares them; the build checks them
 * here; the server builds the extension's `ctx` from them and from nothing
 * else.
 */
import { ALL_SCOPES, SCOPES } from "../rbac/scopes";
import { checkAccessDeclaration as checkDeclaredAccess, type AccessDeclaration } from "../../wocart-extension/src/passport";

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

export { ACCESS_LIMITS, hostAllowed, secretBinding, type AccessDeclaration } from "../../wocart-extension/src/passport";

/** Why the platform does not give this scope to an extension, or null when it does. */
export function platformScopeProblem(scope: string): string | null {
  if (!KNOWN.has(scope)) return `its scope "${scope}" is not one of the platform's`;
  const forbidden = FORBIDDEN_SCOPES[scope];
  return forbidden ? `its scope "${scope}" is never given to an extension: ${forbidden}` : null;
}

/** Every problem with what an extension declares it reaches, on this platform; empty when it accepts it. Labels are checked with the passport's. */
export const checkAccessDeclaration = (access: AccessDeclaration): string[] => checkDeclaredAccess(access, platformScopeProblem);
