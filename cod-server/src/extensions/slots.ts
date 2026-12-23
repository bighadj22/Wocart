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
import { MEDIA_RELAY_PATH, checkRoutes, gated, mediaRelayRoute, platformRoute, type ExtensionRoute } from "./routes";
import { builtExtension } from "./gate";
import { grantedScopes } from "../../../cod-shared/extensions/access";
import { mayHoldDatabase, type ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { checkEventHandlers, type EventHandlers } from "../../../wocart-extension/src/events";
import { checkStorefrontBlocks, type StorefrontBlocks } from "../../../wocart-extension/src/storefront";
import { checkSchedules, type ExtensionSchedules } from "../../../wocart-extension/src/schedules";

export interface ServerExtension {
  readonly passport: ExtensionPassport;
  /** Mounted under `/api/ext/<key>`, framework-free; each requires a permission and gets the extension's `ctx`. */
  readonly routes?: readonly ExtensionRoute[];
  /** Hono routes of Wocart's own extensions, until they move onto `routes`; mounted beside them, each requiring a permission. */
  readonly internalRoutes?: readonly RouteDefinition[];
  /** Offered to AI agents through the store's MCP; each runs one of `routes` and needs its permission. */
  readonly tools?: readonly ExtensionTool[];
  /** Run by the event drain, after the platform's own deliveries. */
  readonly events?: EventHandlers;
  /** Run from the store's five-minute schedule. */
  readonly schedules?: ExtensionSchedules;
  /** Shown to shoppers where the merchant places them; answered under `/store/extension-blocks`. */
  readonly storefront?: StorefrontBlocks;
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

/** Every reason these extensions' event handlers, schedules and storefront blocks are refused. */
export const checkExtensionWork = (extensions: readonly ServerExtension[]): string[] =>
  extensions.flatMap(({ passport, events, schedules, storefront }) =>
    [...checkEventHandlers(events, grantedScopes(Array.isArray(passport.scopes) ? passport.scopes : [])), ...checkSchedules(schedules), ...checkStorefrontBlocks(storefront)].map((problem) => `Extension "${passport.key}": ${problem}`),
  );

/** An extension holding the whole database that is neither verified nor trusted by name by whoever builds the store. */
export const checkTrust = (extensions: readonly ServerExtension[], packages: ReadonlyMap<string, ExtensionPackage>): string[] =>
  extensions
    .filter(({ passport }) => passport.storeDb === true && !mayHoldDatabase(packages.get(passport.key)))
    .map(({ passport }) => `Extension "${passport.key}": it asks for the whole store database, customers, members and keys included. Only a verified extension is given it; if you wrote this one or trust whoever did, run npm run extensions -- trust ${packages.get(passport.key)?.name ?? "<its package>"}`);

/** Every reason the server refuses these extensions: their passports, routes, tools, event handlers, schedules and storefront blocks. */
export const checkServerExtensions = (extensions: readonly ServerExtension[]): string[] => [
  ...checkExtensions(extensions.map((extension) => extension.passport)),
  ...checkExtensionRoutes(extensions),
  ...checkExtensionTools(extensions),
  ...checkExtensionWork(extensions),
];

/** Throws one error naming every refusal, so the server does not start with an extension it refuses. */
export function assertServerExtensions(extensions: readonly ServerExtension[], packages?: ReadonlyMap<string, ExtensionPackage>): void {
  const refusals = [...checkServerExtensions(extensions), ...(packages ? checkTrust(extensions, packages) : [])];
  if (refusals.length > 0) throw new Error(`The store's extensions were refused:\n- ${refusals.join("\n- ")}`);
}

/** Mounts checked extensions' routes on the signed-in API (`assertServerExtensions` first). */
export function mountExtensionRoutes(app: OpenAPIHono<AppContext>, extensions: readonly ServerExtension[], packages: ReadonlyMap<string, ExtensionPackage> = new Map()): void {
  for (const extension of extensions) {
    const { passport, routes = [], internalRoutes = [] } = extension;
    const built = builtExtension(extension, packages.get(passport.key));
    const relay = mediaRelayRoute(passport);
    if (routes.length === 0 && internalRoutes.length === 0 && !relay) continue;
    const router = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
    for (const definition of [...routes.map((route) => platformRoute(built, route)), ...[...internalRoutes, ...(relay ? [relay] : [])].map((route) => gated(built, route))]) {
      const built = defineRoute({ ...definition, tags: definition.tags ?? [passport.name] });
      router.openapi(built.route, built.handler, built.validationHook);
    }
    app.route(`/api/ext/${passport.key}`, router);
  }
}
