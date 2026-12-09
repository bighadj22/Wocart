/**
 * What is built into this store (experimental): each extension's name,
 * version, publisher, who verified it and the permissions it adds, and everything it reaches:
 * the store data it reads and changes (personal data marked), the outside
 * hosts it calls, its secrets (set or not, never their values), its own data
 * and whether it holds the whole database, and its AI tools with the owner's
 * switch for them. Whoever runs the store can always see what code is in it
 * and what that code can do. Any signed-in member may read it; only an admin
 * turns an extension's tools on or off.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { EXTENSION_AGENT_TOOLS, EXTENSION_PACKAGES, EXTENSIONS, type ServerExtension } from "@/extensions";
import { prepareExtensionTools, type PreparedExtension } from "@/extensions/tools";
import type { Env } from "@/types/env";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { readToolSettings, toolsState, writeToolSetting, type ToolSetting, type ToolsState } from "../../../../cod-shared/extensions/tool-settings";
import { EXTENSION_LANGUAGES, permissionsOf } from "../../../../cod-shared/extensions/passport";
import { PERSONAL_DATA_SCOPES, grantedScopes, secretBinding } from "../../../../cod-shared/extensions/access";
import { fieldsOf } from "../../../../cod-shared/extensions/storage-declaration";
import { verifiedBy, type ExtensionPackage } from "../../../../cod-shared/extensions/verified";

const LocalizedSchema = z.object(Object.fromEntries(EXTENSION_LANGUAGES.map((language) => [language, z.string()])) as Record<(typeof EXTENSION_LANGUAGES)[number], z.ZodString>);

const STATES = ["on", "off", "not-turned-on", "changed"] as const satisfies readonly ToolsState[];

const McpSwitchSchema = z
  .object({
    state: z.enum(STATES).openapi({ description: "on; off (an admin turned them off); not-turned-on (an admin must turn them on); changed (the tools changed since an admin turned them on, and are off until turned on again)" }),
    fingerprint: z.string().openapi({ description: "The fingerprint of its tools as built now: what an admin consents to", example: "sha256:9f2c…" }),
  })
  .openapi("ExtensionMcpSwitch");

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
    tools: z.array(
      z.object({
        name: z.string().openapi({ description: "Its name over MCP", example: "sales-reports_summary" }),
        title: z.string(),
        route: z.string().openapi({ description: "The route it runs", example: "POST /api/ext/sales-reports/summary" }),
        permission: z.string().openapi({ description: "The route's permission, which the agent's connection must hold", example: "sales-reports:view" }),
        risk: z.enum(["read", "write", "destructive"]),
      }),
    ),
    mcp: McpSwitchSchema.nullable().openapi({ description: "The owner's switch for its tools; null when it has none" }),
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

async function switchOf(prepared: PreparedExtension | undefined, pkg: ExtensionPackage | null, setting: ToolSetting | null) {
  if (!prepared) return null;
  const fingerprint = await prepared.fingerprint();
  return { state: toolsState({ verified: verifiedBy(pkg) !== null, setting, fingerprint }), fingerprint };
}

const describe = async (extension: ServerExtension, pkg: ExtensionPackage | null, env: Env, prepared: PreparedExtension | undefined, setting: ToolSetting | null) => ({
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
  tools: (prepared?.tools ?? []).map((tool) => ({ name: tool.name, title: tool.title, route: `${tool.method} /api/ext/${extension.passport.key}${tool.path}`, permission: tool.permission, risk: tool.risk })),
  mcp: await switchOf(prepared, pkg, setting),
});

export function extensionsRouter(
  extensions: readonly ServerExtension[],
  packages: ReadonlyMap<string, ExtensionPackage> = new Map(),
  prepared: readonly PreparedExtension[] = prepareExtensionTools(extensions),
): OpenAPIHono<AppContext> {
  const preparedOf = new Map(prepared.map((entry) => [entry.passport.key, entry]));
  const settingsOf = async (env: Env) => (prepared.length === 0 ? new Map<string, ToolSetting>() : await readToolSettings(env.DB));

  const listRoute = defineRoute({
    method: "get",
    path: "/",
    auth: "api-key",
    tags: ["Extensions"],
    summary: "List what is built into this store",
    description:
      "Every extension this store was built with: name, version, publisher, who verified it and its npm package, the platform versions it works with, the permissions it adds, and what it reaches: the store data it reads and changes (personal data marked), the outside hosts it calls, its secrets (set or not, never their values), its own collections, its routes and AI tools, whether its tools are on, and whether it holds the whole database. Experimental.",
    operationId: "listExtensions",
    responses: {
      200: { description: "The extensions, in build order", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.array(ExtensionSchema) }) } } },
    },
    handler: async (c: Context<AppContext>) => {
      const settings = await settingsOf(c.env);
      const data = await Promise.all(
        extensions.map((extension) => {
          const key = extension.passport.key;
          return describe(extension, packages.get(key) ?? null, c.env, preparedOf.get(key), settings.get(key) ?? null);
        }),
      );
      return c.json({ success: true, data }, 200);
    },
  });

  const switchRoute = defineRoute({
    method: "put",
    path: "/{key}/mcp",
    auth: "admin",
    tags: ["Extensions"],
    summary: "Turn an extension's AI tools on or off",
    description:
      "Turns the extension's MCP tools on or off for every agent connected to this store. Turning them on consents to its tools exactly as listed: send the `fingerprint` that `GET /api/extensions` gave. When the extension's tools change, they are off until an admin turns them on again; a verified extension's tools are on until an admin turns them off. Each agent still sees only the tools whose permission its connection holds. Experimental.",
    operationId: "switchExtensionTools",
    params: z.object({ key: z.string().openapi({ example: "sales-reports" }) }),
    body: z
      .object({
        enabled: z.boolean(),
        fingerprint: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional().openapi({ description: "Required to turn them on: the fingerprint of the tools you were shown" }),
      })
      .strict(),
    responses: {
      200: { description: "The switch as it stands now", content: { "application/json": { schema: z.object({ success: z.boolean(), data: McpSwitchSchema.extend({ key: z.string() }) }) } } },
    },
    handler: async (c: Context<AppContext>) => {
      const { key } = (c.req as unknown as { valid: (target: "param") => { key: string } }).valid("param");
      const { enabled, fingerprint } = (c.req as unknown as { valid: (target: "json") => { enabled: boolean; fingerprint?: string } }).valid("json");
      const extension = preparedOf.get(key);
      if (!extension) throw new NotFoundError("Extension", key);
      const current = await extension.fingerprint();
      if (enabled && fingerprint === undefined) throw new ValidationError("Send the fingerprint of the tools you were shown to turn them on");
      if (enabled && fingerprint !== current) {
        throw new ConflictError("The extension's tools changed since you read them: read them again before turning them on", ERROR_CODES.EXTENSION_TOOLS_CHANGED);
      }
      const before = (await readToolSettings(c.env.DB)).get(key) ?? null;
      const actor = c.get("user")!;
      const setting: ToolSetting = { enabled, consent: enabled ? current : (before?.consent ?? null) };
      await writeToolSetting(c.env.DB, { key, enabled: setting.enabled, consent: setting.consent, changedBy: actor.id });
      await logActivity(
        getDb(c.env.DB),
        actor,
        enabled ? ACTIONS.EXTENSION_TOOLS_ENABLED : ACTIONS.EXTENSION_TOOLS_DISABLED,
        { type: "extension", id: key, label: extension.passport.name },
        { fingerprint: current, tools: extension.tools.map((tool) => tool.name) },
      );
      const state = await switchOf(extension, packages.get(key) ?? null, setting);
      return c.json({ success: true, data: { key, ...state! } }, 200);
    },
  });

  const router = new OpenAPIHono<AppContext>();
  router.openapi(listRoute.route, listRoute.handler);
  router.openapi(switchRoute.route, switchRoute.handler);
  return router;
}

export default extensionsRouter(EXTENSIONS, EXTENSION_PACKAGES, EXTENSION_AGENT_TOOLS);
