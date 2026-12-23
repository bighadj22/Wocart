/**
 * What is built into this store (experimental): each extension's name,
 * version, publisher, who verified it and the permissions it adds, and everything it reaches:
 * the store data it reads and changes (personal data marked), the outside
 * hosts it calls, its secrets (set or not, never their values), its own data
 * and whether it holds the whole database, and its AI tools with the owner's
 * switch for them. Whoever runs the store can always see what code is in it
 * and what that code can do. Any signed-in member may read it; only an admin
 * turns an extension or its tools on or off, fills in its settings and
 * secrets, and deletes its data.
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
import { builtExtension, openExtension, ownerSecrets, type BuiltExtension } from "@/extensions/gate";
import { decideExtension, newGrants, readExtensionState, readExtensionStates, resetExtensionState, saveExtensionForm, standingOf, stoppedExtensions, NO_STATE, type ExtensionState } from "../../../../cod-shared/extensions/state";
import { readSchedules, type ScheduleState } from "../../../../cod-shared/extensions/schedules";
import { deleteExtensionData } from "../../../../cod-shared/extensions/storage";
import { SECRET_MAX_CHARS, sealSecret } from "../../../../cod-shared/extensions/secrets";
import { SETTING_TYPES, resolveSettings, settingProblem } from "../../../../wocart-extension/src/settings";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { readToolSettings, toolsState, writeToolSetting, type ToolSetting, type ToolsState } from "../../../../cod-shared/extensions/tool-settings";
import type { Standing } from "../../../../cod-shared/extensions/state";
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

const STANDINGS = ["on", "off", "not-turned-on", "asks-more"] as const satisfies readonly Standing[];

const StateSchema = z
  .object({
    standing: z.enum(STANDINGS).openapi({ description: "on; off (an admin turned it off); not-turned-on (an admin must turn it on, agreeing to its access); asks-more (this version asks for access nobody agreed to, and is off until an admin agrees)" }),
    grants: z.array(z.string()).openapi({ description: "Everything it reaches, one entry each: what an admin agrees to", example: ["host:api.partner.dz", "scope:orders:read"] }),
    newGrants: z.array(z.string()).openapi({ description: "Of those, the ones nobody agreed to yet" }),
    problem: z.string().nullable().openapi({ description: "Why the platform could not prepare it, or null" }),
    eventsStopped: z.boolean().openapi({ description: "Its event handlers failed for three days, so the store stopped sending it events; turning it on again starts them from now" }),
  })
  .openapi("ExtensionState");

const SettingSchema = z
  .object({
    name: z.string().openapi({ example: "pointsPerOrder" }),
    type: z.enum(SETTING_TYPES),
    label: LocalizedSchema,
    hint: LocalizedSchema.nullable(),
    multiline: z.boolean(),
    maxLength: z.number().nullable(),
    min: z.number().nullable(),
    max: z.number().nullable(),
    integer: z.boolean(),
    options: z.array(z.object({ value: z.string(), label: LocalizedSchema })),
    value: z.union([z.string(), z.number(), z.boolean()]).nullable().openapi({ description: "The value now, the default until an admin changes it; null for a member who is not an admin" }),
  })
  .openapi("ExtensionSetting");

const BlockSchema = z
  .object({
    block: z.string().openapi({ description: "What a theme's block field keeps: `<extension>/<block>`", example: "loyalty/points" }),
    label: LocalizedSchema,
    about: LocalizedSchema.nullable(),
    needsProduct: z.boolean().openapi({ description: "It shows only on a page with a product" }),
  })
  .openapi("ExtensionBlock");

const blocksOf = ({ passport, storefront }: ServerExtension) =>
  Object.entries(storefront ?? {}).map(([name, { label, about, needs }]) => ({ block: `${passport.key}/${name}`, label, about: about ?? null, needsProduct: needs === "product" }));

const ExtensionSchema = z
  .object({
    state: StateSchema,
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
      secrets: z.array(z.object({ name: z.string(), label: LocalizedSchema, binding: z.string().openapi({ description: "Where the store sets it", example: "EXT_SALES_REPORTS__TOKEN" }), set: z.boolean(), byServer: z.boolean().openapi({ description: "Set in the server's configuration, which wins over one typed in the form" }) })),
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
    storefront: z.array(BlockSchema).openapi({ description: "The blocks it can show shoppers; the merchant places them in Studio" }),
    settings: z.array(SettingSchema).openapi({ description: "The choices the owner makes, for the dashboard's form" }),
    events: z.array(z.string()).openapi({ description: "What it is told about when it happens in the store", example: ["order.created"] }),
    schedules: z
      .array(
        z.object({
          name: z.string().openapi({ example: "daily-report" }),
          every: z.string().openapi({ example: "day" }),
          at: z.string().nullable().openapi({ description: "The time in Algeria, for one that runs each day or week", example: "08:00" }),
          on: z.string().nullable().openapi({ example: "sunday" }),
          nextRunAt: z.string().nullable(),
          lastFinishedAt: z.string().nullable(),
          lastError: z.string().nullable(),
        }),
      )
      .openapi({ description: "The jobs the store runs for it" }),
    mcp: McpSwitchSchema.nullable().openapi({ description: "The owner's switch for its tools; null when it has none" }),
  })
  .openapi("Extension");

function accessOf({ passport }: BuiltExtension, env: Env, secrets: ReadonlyMap<string, string>) {
  const declared = new Set(passport.scopes ?? []);
  const scopes = [...grantedScopes(passport.scopes ?? [])].map((scope) => ({ scope, declared: declared.has(scope), personalData: PERSONAL_DATA_SCOPES.has(scope) }));
  return {
    scopes,
    personalData: scopes.some((scope) => scope.personalData),
    hosts: [...(passport.hosts ?? [])],
    secrets: Object.entries(passport.secrets ?? {}).map(([name, label]) => {
      const binding = secretBinding(passport.key, name);
      return { name, label, binding, set: secrets.has(name), byServer: Boolean((env as unknown as Record<string, unknown>)[binding]) };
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

const settingsOf = ({ passport }: BuiltExtension, state: ExtensionState, admin: boolean) => {
  const values = resolveSettings(passport.settings, state.settings);
  return Object.entries(passport.settings ?? {}).map(([name, field]) => ({
    name,
    type: field.type,
    label: field.label,
    hint: field.hint ?? null,
    multiline: field.type === "text" && field.multiline === true,
    maxLength: "maxLength" in field ? (field.maxLength ?? null) : null,
    min: field.type === "number" ? (field.min ?? null) : null,
    max: field.type === "number" ? (field.max ?? null) : null,
    integer: field.type === "number" && field.integer === true,
    options: field.type === "choice" ? field.options.map(({ value, label }) => ({ value, label })) : [],
    value: admin ? values[name]! : null,
  }));
};

const stateOf = (built: BuiltExtension, state: ExtensionState, eventsStopped = false) => ({
  standing: standingOf(state, built.verified, built.grants),
  grants: [...built.grants],
  newGrants: newGrants(state.agreed, built.grants),
  problem: state.problem,
  eventsStopped,
});

interface Described {
  readonly extension: ServerExtension;
  readonly built: BuiltExtension;
  readonly env: Env;
  readonly prepared: PreparedExtension | undefined;
  readonly setting: ToolSetting | null;
  readonly state: ExtensionState;
  readonly schedules: readonly ScheduleState[];
  readonly eventsStopped: boolean;
  readonly admin: boolean;
}

const describe = async ({ extension, built, env, prepared, setting, state, schedules, eventsStopped, admin }: Described) => ({
  state: stateOf(built, state, eventsStopped),
  key: extension.passport.key,
  name: extension.passport.name,
  version: extension.passport.version,
  publisher: extension.passport.publisher,
  verifiedBy: verifiedBy(built.package),
  package: built.package && { name: built.package.name, version: built.package.version, source: built.package.source },
  platform: extension.passport.platform,
  about: extension.passport.about,
  permissions: permissionsOf(extension.passport).map((permission, index) => ({ permission, label: Object.values(extension.passport.permissions)[index]! })),
  access: accessOf(built, env, await ownerSecrets(built.passport, env, state)),
  routes: [
    ...(extension.routes ?? []).map((route) => ({ method: route.method, path: `/api/ext/${extension.passport.key}${route.path === "/" ? "" : route.path}`, permission: route.permission })),
    ...(extension.internalRoutes ?? []).map((route) => ({
      method: route.method.toUpperCase(),
      path: `/api/ext/${extension.passport.key}${route.path === "/" ? "" : route.path}`,
      permission: typeof route.auth === "object" ? ("scope" in route.auth ? route.auth.scope : ("anyOf" in route.auth ? route.auth.anyOf : route.auth.allOf).join(", ")) : String(route.auth),
    })),
  ],
  tools: (prepared?.tools ?? []).map((tool) => ({ name: tool.name, title: tool.title, route: `${tool.method} /api/ext/${extension.passport.key}${tool.path}`, permission: tool.permission, risk: tool.risk })),
  storefront: blocksOf(extension),
  settings: settingsOf(built, state, admin),
  events: [...built.declaration.events],
  schedules: Object.entries(built.declaration.schedules).map(([name, timing]) => {
    const row = schedules.find((schedule) => schedule.extension === built.passport.key && schedule.name === name);
    return {
      name,
      every: timing.every,
      at: "at" in timing ? timing.at : null,
      on: "on" in timing ? timing.on : null,
      nextRunAt: row?.nextRunAt ?? null,
      lastFinishedAt: row?.lastFinishedAt ?? null,
      lastError: row?.lastError ?? null,
    };
  }),
  mcp: await switchOf(prepared, built.package, setting),
});

export function extensionsRouter(
  extensions: readonly ServerExtension[],
  packages: ReadonlyMap<string, ExtensionPackage> = new Map(),
  prepared: readonly PreparedExtension[] = prepareExtensionTools(extensions, packages),
): OpenAPIHono<AppContext> {
  const preparedOf = new Map(prepared.map((entry) => [entry.passport.key, entry]));
  const builtOf = new Map(extensions.map((extension) => [extension.passport.key, builtExtension(extension, packages.get(extension.passport.key))]));
  const toolSettingsOf = async (env: Env) => (prepared.length === 0 ? new Map<string, ToolSetting>() : await readToolSettings(env.DB));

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
      if (extensions.length === 0) return c.json({ success: true, data: [] }, 200);
      const [settings, states, schedules, stopped] = await Promise.all([toolSettingsOf(c.env), readExtensionStates(c.env.DB), readSchedules(c.env.DB), stoppedExtensions(c.env.DB)]);
      const admin = c.get("user")?.role === "admin";
      const data = await Promise.all(
        extensions.map((extension) => {
          const key = extension.passport.key;
          return describe({ extension, built: builtOf.get(key)!, env: c.env, prepared: preparedOf.get(key), setting: settings.get(key) ?? null, state: states.get(key) ?? NO_STATE, schedules, eventsStopped: stopped.has(key), admin });
        }),
      );
      return c.json({ success: true, data }, 200);
    },
  });

  const found = (key: string): BuiltExtension => {
    const built = builtOf.get(key);
    if (!built) throw new NotFoundError("Extension", key);
    return built;
  };
  const KeySchema = z.object({ key: z.string().openapi({ example: "sales-reports" }) });
  const keyOf = (c: Context<AppContext>) => (c.req as unknown as { valid: (target: "param") => { key: string } }).valid("param").key;
  const bodyOf = <T>(c: Context<AppContext>) => (c.req as unknown as { valid: (target: "json") => T }).valid("json");
  const record = (c: Context<AppContext>, action: (typeof ACTIONS)[keyof typeof ACTIONS], built: BuiltExtension, details: Record<string, unknown>) =>
    logActivity(getDb(c.env.DB), c.get("user")!, action, { type: "extension", id: built.passport.key, label: built.passport.name }, details);

  const on = async (env: Env): Promise<BuiltExtension[]> => {
    if (extensions.length === 0) return [];
    const states = await readExtensionStates(env.DB);
    return [...builtOf.values()].filter((built) => standingOf(states.get(built.passport.key) ?? NO_STATE, built.verified, built.grants) === "on");
  };

  const blocksRoute = defineRoute({
    method: "get",
    path: "/blocks",
    auth: "api-key",
    tags: ["Extensions"],
    summary: "List the blocks a theme can show from extensions",
    description: "The storefront blocks of the extensions that are on in this store: what an editor offers where a theme takes an extension's block. Experimental.",
    operationId: "listExtensionBlocks",
    responses: { 200: { description: "The blocks, by extension", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.array(BlockSchema.extend({ extension: z.string().openapi({ description: "The extension's name" }) })) }) } } } },
    handler: async (c: Context<AppContext>) => {
      const open = new Set((await on(c.env)).map((built) => built.passport.key));
      const data = extensions.filter(({ passport }) => open.has(passport.key)).flatMap((extension) => blocksOf(extension).map((block) => ({ ...block, extension: extension.passport.name })));
      return c.json({ success: true, data }, 200);
    },
  });

  const activeRoute = defineRoute({
    method: "get",
    path: "/active",
    auth: "api-key",
    tags: ["Extensions"],
    summary: "List the extensions that are on",
    description: "The keys of the extensions that are on in this store: the ones whose pages, links and panels the dashboard shows. Experimental.",
    operationId: "listActiveExtensions",
    responses: { 200: { description: "Their keys", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.array(z.string()) }) } } } },
    handler: async (c: Context<AppContext>) => {
      const data = (await on(c.env)).map((built) => built.passport.key);
      return c.json({ success: true, data }, 200);
    },
  });

  const stateRoute = defineRoute({
    method: "put",
    path: "/{key}/state",
    auth: "admin",
    tags: ["Extensions"],
    summary: "Turn an extension on or off",
    description:
      "Turning an extension on agrees to everything it reaches: send the `grants` that `GET /api/extensions` gave, exactly as shown. Turning it off stops its pages, routes, AI tools, events and jobs at once and keeps its data; events it missed while off are not sent later. Experimental.",
    operationId: "switchExtension",
    params: KeySchema,
    body: z
      .object({
        enabled: z.boolean(),
        grants: z.array(z.string().max(300)).max(200).optional().openapi({ description: "Required to turn it on: the access you were shown" }),
      })
      .strict(),
    responses: { 200: { description: "Its state now", content: { "application/json": { schema: z.object({ success: z.boolean(), data: StateSchema.extend({ key: z.string() }) }) } } } },
    handler: async (c: Context<AppContext>) => {
      const built = found(keyOf(c));
      const { enabled, grants } = bodyOf<{ enabled: boolean; grants?: string[] }>(c);
      const key = built.passport.key;
      if (enabled && !grants) throw new ValidationError("Send the access you were shown to turn it on");
      if (enabled && JSON.stringify([...new Set(grants)].sort()) !== JSON.stringify(built.grants)) {
        throw new ConflictError("What the extension asks for changed since you read it: read it again before turning it on", ERROR_CODES.EXTENSION_ACCESS_CHANGED);
      }
      await decideExtension(c.env.DB, { key, enabled, agreed: built.grants, changedBy: c.get("user")!.id, at: new Date() });
      await record(c, enabled ? ACTIONS.EXTENSION_ENABLED : ACTIONS.EXTENSION_DISABLED, built, { version: built.passport.version, ...(enabled ? { access: built.grants } : {}) });
      if (enabled) await openExtension(built, c.env);
      return c.json({ success: true, data: { key, ...stateOf(built, await readExtensionState(c.env.DB, key)) } }, 200);
    },
  });

  const formRoute = defineRoute({
    method: "put",
    path: "/{key}/settings",
    auth: "admin",
    tags: ["Extensions"],
    summary: "Save an extension's settings and secrets",
    description:
      "Saves the settings given and keeps the others. A secret is kept encrypted and never shown again; null removes it. One set in the server's configuration wins over one saved here. Experimental.",
    operationId: "saveExtensionSettings",
    params: KeySchema,
    body: z
      .object({
        settings: z.record(z.string(), z.unknown()).optional(),
        secrets: z.record(z.string(), z.string().min(1).max(SECRET_MAX_CHARS).nullable()).optional(),
      })
      .strict(),
    responses: {
      200: { description: "Its settings now", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.object({ key: z.string(), settings: z.array(SettingSchema) }) }) } } },
      400: { description: "A value its field does not take (VALIDATION_FAILED)" },
    },
    handler: async (c: Context<AppContext>) => {
      const built = found(keyOf(c));
      const { passport } = built;
      const { settings = {}, secrets = {} } = bodyOf<{ settings?: Record<string, unknown>; secrets?: Record<string, string | null> }>(c);
      const declared = passport.settings ?? {};
      for (const [name, value] of Object.entries(settings)) {
        const field = Object.hasOwn(declared, name) ? declared[name]! : null;
        const problem = field ? settingProblem(field, value) : "is not one of its settings";
        if (problem) throw new ValidationError(`"${name}" ${problem}`);
      }
      for (const name of Object.keys(secrets)) if (!Object.hasOwn(passport.secrets ?? {}, name)) throw new ValidationError(`"${name}" is not one of its secrets`);
      const storeSecret = c.env.BETTER_AUTH_SECRET;
      const typed = Object.entries(secrets);
      if (typed.some(([, value]) => value !== null) && !storeSecret) throw new Error("BETTER_AUTH_SECRET is not set, so an extension's secret cannot be kept");
      const sealed = Object.fromEntries(await Promise.all(typed.map(async ([name, value]) => [name, value === null ? null : await sealSecret(storeSecret!, passport.key, name, value)] as const)));
      await saveExtensionForm(c.env.DB, passport.key, { settings, secrets: sealed });
      await record(c, ACTIONS.EXTENSION_SETTINGS_SAVED, built, { settings: Object.keys(settings), secrets: Object.keys(secrets) });
      return c.json({ success: true, data: { key: passport.key, settings: settingsOf(built, await readExtensionState(c.env.DB, passport.key), true) } }, 200);
    },
  });

  const deleteDataRoute = defineRoute({
    method: "delete",
    path: "/{key}/data",
    auth: "admin",
    tags: ["Extensions"],
    summary: "Delete an extension's data",
    description: "Deletes everything the extension kept in this store, its settings and its secrets, for good. The extension must be off first. Experimental.",
    operationId: "deleteExtensionData",
    params: KeySchema,
    responses: {
      200: { description: "How many documents were deleted", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.object({ key: z.string(), documents: z.number().int() }) }) } } },
      409: { description: "The extension is on (EXTENSION_ON)" },
    },
    handler: async (c: Context<AppContext>) => {
      const built = found(keyOf(c));
      const key = built.passport.key;
      const state = await readExtensionState(c.env.DB, key);
      if (standingOf(state, built.verified, built.grants) === "on") throw new ConflictError("Turn the extension off before deleting its data", ERROR_CODES.EXTENSION_ON);
      const { documents } = await deleteExtensionData(c.env.DB, key);
      await resetExtensionState(c.env.DB, key);
      await record(c, ACTIONS.EXTENSION_DATA_DELETED, built, { documents });
      return c.json({ success: true, data: { key, documents } }, 200);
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
  router.openapi(blocksRoute.route, blocksRoute.handler);
  router.openapi(activeRoute.route, activeRoute.handler);
  router.openapi(stateRoute.route, stateRoute.handler, stateRoute.validationHook);
  router.openapi(formRoute.route, formRoute.handler, formRoute.validationHook);
  router.openapi(deleteDataRoute.route, deleteDataRoute.handler, deleteDataRoute.validationHook);
  router.openapi(switchRoute.route, switchRoute.handler);
  return router;
}

export default extensionsRouter(EXTENSIONS, EXTENSION_PACKAGES, EXTENSION_AGENT_TOOLS);
