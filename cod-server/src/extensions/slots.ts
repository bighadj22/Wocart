/**
 * Where an extension's server code joins the store (experimental). Each
 * extension's routes live under `/api/ext/<key>/`, behind the API's sign-in,
 * and each route requires a permission: the platform's own or one the
 * extension's passport declares. A route that does not is refused when the
 * server starts, which fails the deploy rather than a request.
 */
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { defineRoute, type AuthStrategy, type RouteDefinition } from "@/lib/route-builder";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { checkExtensions, permissionsOf, type ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { checkExtensionTools, type ExtensionTool } from "./tools";
import { MEDIA_RELAY_PATH, checkRoutes, mediaRelayRoute, platformRoute, type ExtensionRoute } from "./routes";

export interface ServerExtension {
  readonly passport: ExtensionPassport;
  /** Mounted under `/api/ext/<key>`, framework-free; each requires a permission and gets the extension's `ctx`. */
  readonly routes?: readonly ExtensionRoute[];
  /** Hono routes of Wocart's own extensions, until they move onto `routes`; mounted beside them, each requiring a permission. */
  readonly internalRoutes?: readonly RouteDefinition[];
  /** Offered to AI agents through the store's MCP; each runs one of `routes` and needs its permission. */
  readonly tools?: readonly ExtensionTool[];
}

/** The permissions a member can be given: the platform's, then each extension's. */
export const permissionCatalog = (extensions: readonly ServerExtension[]): [string, ...string[]] =>
  [...ALL_SCOPES, ...extensions.flatMap((extension) => permissionsOf(extension.passport))] as [string, ...string[]];

function requiredPermissions(auth: AuthStrategy): readonly string[] {
  if (typeof auth !== "object") return [];
  if ("scope" in auth) return [auth.scope];
  return "anyOf" in auth ? auth.anyOf : auth.allOf;
}

const shapeOf = (method: string, path: string) => `${method.toUpperCase()} ${path.replace(/:[a-zA-Z0-9]+|\{[a-zA-Z0-9]+\}/g, ":")}`;

/** Every reason these routes are refused; empty when the server accepts them. */
export function checkExtensionRoutes(extensions: readonly ServerExtension[]): string[] {
  const refusals: string[] = [];
  for (const { passport, routes = [], internalRoutes = [] } of extensions) {
    const allowed = new Set<string>([...ALL_SCOPES, ...permissionsOf(passport)]);
    refusals.push(...checkRoutes(passport, routes, ALL_SCOPES));
    const taken = new Set(routes.map((route) => shapeOf(String(route.method), String(route.path))));
    if (passport.media && taken.has(shapeOf("put", MEDIA_RELAY_PATH))) refusals.push(`Extension "${passport.key}", PUT ${MEDIA_RELAY_PATH}: the platform mounts this route for an extension that declares media; choose another path`);
    for (const route of internalRoutes) {
      const name = `Extension "${passport.key}", ${route.method.toUpperCase()} ${route.path}`;
      const required = requiredPermissions(route.auth);
      if (!route.path.startsWith("/")) refusals.push(`${name}: its path must start with "/"`);
      if (taken.has(shapeOf(route.method, route.path))) refusals.push(`${name}: another route has this method and path`);
      if (required.length === 0) {
        refusals.push(`${name}: it must require a permission ({ scope }, { anyOf } or { allOf }), not ${JSON.stringify(route.auth)}`);
        continue;
      }
      for (const permission of required.filter((permission) => !allowed.has(permission))) {
        refusals.push(`${name}: "${permission}" is neither the platform's nor one this extension declares`);
      }
    }
  }
  return refusals;
}

/** Every reason the server refuses these extensions: their passports, routes and tools. */
export const checkServerExtensions = (extensions: readonly ServerExtension[]): string[] => [
  ...checkExtensions(extensions.map((extension) => extension.passport)),
  ...checkExtensionRoutes(extensions),
  ...checkExtensionTools(extensions),
];

/** Throws one error naming every refusal, so the server does not start with an extension it refuses. */
export function assertServerExtensions(extensions: readonly ServerExtension[]): void {
  const refusals = checkServerExtensions(extensions);
  if (refusals.length > 0) throw new Error(`The store's extensions were refused:\n- ${refusals.join("\n- ")}`);
}

/** Mounts checked extensions' routes on the signed-in API (`assertServerExtensions` first). */
export function mountExtensionRoutes(app: OpenAPIHono<AppContext>, extensions: readonly ServerExtension[]): void {
  for (const { passport, routes = [], internalRoutes = [] } of extensions) {
    const relay = mediaRelayRoute(passport);
    if (routes.length === 0 && internalRoutes.length === 0 && !relay) continue;
    const router = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
    for (const definition of [...routes.map((route) => platformRoute(passport, route)), ...internalRoutes, ...(relay ? [relay] : [])]) {
      const built = defineRoute({ ...definition, tags: definition.tags ?? [passport.name] });
      router.openapi(built.route, built.handler, built.validationHook);
    }
    app.route(`/api/ext/${passport.key}`, router);
  }
}
