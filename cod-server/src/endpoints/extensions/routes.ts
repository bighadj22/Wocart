/**
 * What is built into this store (experimental): each extension's name,
 * version, publisher, who verified it and the permissions it adds, and everything it reaches:
 * the store data it reads and changes (personal data marked), the outside
 * hosts it calls, its secrets (set or not, never their values), its own data
 * and whether it holds the whole database. Whoever runs the store can always
 * see what code is in it and what that code can do. Read-only; any signed-in
 * member may read it.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { EXTENSION_PACKAGES, EXTENSIONS, type ServerExtension } from "@/extensions";
import type { Env } from "@/types/env";
import { EXTENSION_LANGUAGES, permissionsOf } from "../../../../cod-shared/extensions/passport";
import { PERSONAL_DATA_SCOPES, grantedScopes, secretBinding } from "../../../../cod-shared/extensions/access";
import { fieldsOf } from "../../../../cod-shared/extensions/storage-declaration";
import { verifiedBy, type ExtensionPackage } from "../../../../cod-shared/extensions/verified";

const LocalizedSchema = z.object(Object.fromEntries(EXTENSION_LANGUAGES.map((language) => [language, z.string()])) as Record<(typeof EXTENSION_LANGUAGES)[number], z.ZodString>);

const ExtensionSchema = z
  .object({
    key: z.string().openapi({ example: "sales-reports" }),
    name: z.string(),
    version: z.string().openapi({ example: "1.2.0" }),
    publisher: z.string(),
    verifiedBy: z.string().nullable().openapi({ description: "The publisher that verified it: installed from the npm registry under that publisher's own scope. Null for any other extension", example: "Wocart" }),
    package: z
      .object({
        name: z.string().openapi({ example: "@wocart/studio" }),
        version: z.string().openapi({ example: "0.1.1" }),
        source: z.enum(["registry", "folder", "other"]).openapi({ description: "Where it was installed from: the npm registry, a local folder, or another source" }),
      })
      .nullable()
      .openapi({ description: "Its npm package, as the build installed it; null when the build did not record it" }),
    platform: z.string().openapi({ description: "The platform versions it works with", example: ">=10.0.0 <11.0.0" }),
    about: LocalizedSchema,
    permissions: z.array(z.object({ permission: z.string().openapi({ example: "sales-reports:view" }), label: LocalizedSchema })),
    access: z.object({
      scopes: z
        .array(
          z.object({
            scope: z.string().openapi({ example: "orders:read" }),
            declared: z.boolean().openapi({ description: "False for the reading a declared write includes" }),
            personalData: z.boolean().openapi({ description: "It shows names, phone numbers, addresses or emails" }),
          }),
        )
        .openapi({ description: "The store data it reads and changes; with a member, only what that member may also do" }),
      personalData: z.boolean(),
      hosts: z.array(z.string()).openapi({ description: "The outside hosts it calls, over https", example: ["api.partner.dz"] }),
      secrets: z.array(z.object({ name: z.string(), label: LocalizedSchema, binding: z.string().openapi({ description: "Where the store sets it", example: "EXT_SALES_REPORTS__TOKEN" }), set: z.boolean() })),
      storage: z.array(z.object({ collection: z.string(), indexes: z.array(z.array(z.string())), unique: z.array(z.array(z.string())) })),
      storeDb: z.boolean().openapi({ description: "It holds the whole store database: only for an extension Wocart trusts" }),
      media: z
        .object({ upload: z.string().openapi({ example: "lookbook:edit" }) })
        .nullable()
        .openapi({ description: "The store's Media Library: its images, and uploads behind this permission; null when it does not use it" }),
    }),
    routes: z.array(z.object({ method: z.string(), path: z.string().openapi({ example: "/api/ext/sales-reports/summary" }), permission: z.string() })),
    tools: z.array(z.object({ name: z.string(), requires: z.array(z.string()), risk: z.string() })),
  })
  .openapi("Extension");

function accessOf({ passport }: ServerExtension, env: Env) {
  const declared = new Set(passport.scopes ?? []);
  const scopes = [...grantedScopes(passport.scopes ?? [])].map((scope) => ({ scope, declared: declared.has(scope), personalData: PERSONAL_DATA_SCOPES.has(scope) }));
  return {
    scopes,
    personalData: scopes.some((scope) => scope.personalData),
    hosts: [...(passport.hosts ?? [])],
    secrets: Object.entries(passport.secrets ?? {}).map(([name, label]) => {
      const binding = secretBinding(passport.key, name);
      const value = (env as unknown as Record<string, unknown>)[binding];
      return { name, label, binding, set: typeof value === "string" && value !== "" };
    }),
    storage: Object.entries(passport.storage ?? {}).map(([collection, { indexes = [], unique = [] }]) => ({
      collection,
      indexes: indexes.map((index) => [...fieldsOf(index)]),
      unique: unique.map((index) => [...fieldsOf(index)]),
    })),
    storeDb: passport.storeDb === true,
    media: passport.media ? { upload: `${passport.key}:${passport.media.upload}` } : null,
  };
}

const describe = (extension: ServerExtension, pkg: ExtensionPackage | null, env: Env) => ({
  key: extension.passport.key,
  name: extension.passport.name,
  version: extension.passport.version,
  publisher: extension.passport.publisher,
  verifiedBy: verifiedBy(pkg),
  package: pkg && { name: pkg.name, version: pkg.version, source: pkg.source },
  platform: extension.passport.platform,
  about: extension.passport.about,
  permissions: permissionsOf(extension.passport).map((permission, index) => ({ permission, label: Object.values(extension.passport.permissions)[index]! })),
  access: accessOf(extension, env),
  routes: [
    ...(extension.routes ?? []).map((route) => ({ method: route.method, path: `/api/ext/${extension.passport.key}${route.path === "/" ? "" : route.path}`, permission: route.permission })),
    ...(extension.internalRoutes ?? []).map((route) => ({
      method: route.method.toUpperCase(),
      path: `/api/ext/${extension.passport.key}${route.path === "/" ? "" : route.path}`,
      permission: typeof route.auth === "object" ? ("scope" in route.auth ? route.auth.scope : ("anyOf" in route.auth ? route.auth.anyOf : route.auth.allOf).join(", ")) : String(route.auth),
    })),
  ],
  tools: (extension.tools ?? []).map((tool) => ({ name: tool.name, requires: [...tool.requires], risk: tool.risk })),
});

export function extensionsRouter(extensions: readonly ServerExtension[], packages: ReadonlyMap<string, ExtensionPackage> = new Map()): OpenAPIHono<AppContext> {
  const listRoute = defineRoute({
    method: "get",
    path: "/",
    auth: "api-key",
    tags: ["Extensions"],
    summary: "List what is built into this store",
    description:
      "Every extension this store was built with: name, version, publisher, who verified it and its npm package, the platform versions it works with, the permissions it adds, and what it reaches: the store data it reads and changes (personal data marked), the outside hosts it calls, its secrets (set or not, never their values), its own collections, its routes and AI tools, and whether it holds the whole database. Experimental.",
    operationId: "listExtensions",
    responses: {
      200: { description: "The extensions, in build order", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.array(ExtensionSchema) }) } } },
    },
    handler: (c: Context<AppContext>) => c.json({ success: true, data: extensions.map((extension) => describe(extension, packages.get(extension.passport.key) ?? null, c.env)) }, 200),
  });
  const router = new OpenAPIHono<AppContext>();
  router.openapi(listRoute.route, listRoute.handler);
  return router;
}

export default extensionsRouter(EXTENSIONS, EXTENSION_PACKAGES);
