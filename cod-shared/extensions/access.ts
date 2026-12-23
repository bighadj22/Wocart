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

/** The scopes an extension can be given: each opens an area of `ctx.data`, or the events that carry it. No other is ever given. */
export const EXTENSION_SCOPES: readonly string[] = [
  SCOPES.ORDERS_READ,
  SCOPES.ORDERS_UPDATE,
  SCOPES.PRODUCTS_READ,
  SCOPES.CUSTOMERS_READ,
  SCOPES.REVIEWS_READ,
  SCOPES.ABANDONED_ORDERS_READ,
  SCOPES.LANDING_PAGES_READ,
  SCOPES.LANDING_PAGES_MANAGE,
];
const GIVEN: ReadonlySet<string> = new Set(EXTENSION_SCOPES);

/** Scopes that show the names, phone numbers, addresses or emails of customers. */
export const PERSONAL_DATA_SCOPES: ReadonlySet<string> = new Set([
  SCOPES.ORDERS_READ,
  SCOPES.CUSTOMERS_READ,
  SCOPES.ABANDONED_ORDERS_READ,
  SCOPES.REVIEWS_READ,
]);

const KNOWN: ReadonlySet<string> = new Set(ALL_SCOPES);

/** The scopes declared, with the reading each writing scope includes: `orders:update` includes `orders:read`. */
export function grantedScopes(declared: readonly string[]): Set<string> {
  const granted = new Set<string>();
  for (const scope of declared) {
    if (!GIVEN.has(scope)) continue;
    granted.add(scope);
    const [resource, action] = scope.split(":") as [string, string];
    const read = `${resource}:read`;
    if (!action.startsWith("read") && GIVEN.has(read)) granted.add(read);
  }
  return granted;
}

/** Whether these granted scopes show personal data, the reading a write includes counted. */
export const showsPersonalData = (granted: ReadonlySet<string>): boolean => [...granted].some((scope) => PERSONAL_DATA_SCOPES.has(scope));

export { ACCESS_LIMITS, hostAllowed, secretBinding, type AccessDeclaration } from "../../wocart-extension/src/passport";

/** Why the platform does not give this scope to an extension, or null when it does. */
export function platformScopeProblem(scope: string): string | null {
  if (!KNOWN.has(scope)) return `its scope "${scope}" is not one of the platform's`;
  return GIVEN.has(scope) ? null : `its scope "${scope}" is never given to an extension; it can have ${EXTENSION_SCOPES.join(", ")}`;
}

/** Every problem with what an extension declares it reaches, on this platform; empty when it accepts it. Labels are checked with the passport's. */
export const checkAccessDeclaration = (access: AccessDeclaration): string[] => checkDeclaredAccess(access, platformScopeProblem);
