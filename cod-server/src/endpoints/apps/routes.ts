/**
 * The store's Apps through the merchant's API (Apps context): which it has
 * and where each stands, each App's own setup under `/api/apps/<key>`, and
 * removing one. Every App is seen and changed with its own permissions.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context, Next } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { defineRoute } from "@/lib/route-builder";
import { MessageResponseSchema } from "@/openapi/schemas";
import { hasPermission } from "../../../../cod-shared/rbac/utils";
import { APP_CATALOG, APP_CATEGORIES, isAppKey, type AppKey } from "../../../../cod-shared/apps/catalog";
import { APP_STATUSES, appStatuses, removeApp } from "../../../../cod-shared/queries/apps";
import { jsonContent, storeOf } from "./shared";
import meta from "./meta";
import dzverify from "./dzverify";
import turnstile from "./turnstile";
import sendili from "./sendili";
import whatsappButton from "./whatsapp-button";
import telegram from "./telegram";
import reviews from "./reviews";
import orderProtection from "./order-protection";
import clarity from "./clarity";
import posthog from "./posthog";
import chargily from "./chargily";

/** Apps whose removal tells an outside service, or may be refused, through their own route. */
const REMOVED_BY_THEIR_OWN_ROUTE: readonly AppKey[] = ["telegram", "chargily"];

const AppSchema = z
  .object({
    key: z.enum(APP_CATALOG.map((app) => app.key) as [AppKey, ...AppKey[]]).openapi({ description: "The App Key: its name in URLs, the API and permissions" }),
    category: z.enum(APP_CATEGORIES),
    status: z.enum(APP_STATUSES).openapi({
      description: "not_set_up | on | off | needs_attention (on, but what it sends is failing, or it cannot do what it is on for)",
    }),
  })
  .openapi("App");

async function listApps(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const statuses = await appStatuses(db, store.id);
  const scopes = c.get("user").scopes;
  const apps = APP_CATALOG.filter((app) => hasPermission(scopes, app.permissions.read)).map((app) => ({ key: app.key, category: app.category, status: statuses[app.key] }));
  return c.json({ success: true, data: apps }, 200);
}

const listRoute = defineRoute({
  method: "get",
  path: "/",
  auth: { anyOf: APP_CATALOG.map((app) => app.permissions.read) },
  tags: ["Apps"],
  summary: "List the store's Apps",
  description: "Every App the caller may see, with where it stands for this store.",
  operationId: "listApps",
  responses: {
    200: { description: "The Apps, in catalog order", content: jsonContent(z.object({ success: z.boolean(), data: z.array(AppSchema) })) },
  },
  handler: listApps,
});

type RemovableApp = Extract<(typeof APP_CATALOG)[number], { removable: true }>;

const removeRoutes = APP_CATALOG.filter((app): app is RemovableApp => app.removable && !REMOVED_BY_THEIR_OWN_ROUTE.includes(app.key)).map((app) =>
  defineRoute({
    method: "delete",
    path: `/${app.key}`,
    auth: { scope: app.permissions.manage },
    tags: ["Apps"],
    summary: `Remove the ${app.key} App`,
    description: "Forgets the App's setup and every key it holds, as if it had never been set up. Its Built-in Consumers stay, with nothing to send.",
    operationId: `remove-${app.key}-app`.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()),
    responses: { 200: { description: "Removed", content: jsonContent(MessageResponseSchema) } },
    handler: async (c: Context<AppContext>) => {
      const { db, store } = await storeOf(c);
      await removeApp(db, store.id, app.key);
      return c.json({ success: true, message: "App removed" }, 200);
    },
  }),
);

/** A test or a pairing link changes nothing; translations are recorded by their own route. */
const NOT_RECORDED_HERE = ["test", "pairing", "translations"];

/**
 * Every change to an App is recorded here, for all of them: which App, the
 * part of it that changed, and whether it was turned on or off. Never what
 * was sent, which can hold a key.
 */
async function recordAppChange(c: Context<AppContext>, next: Next) {
  await next();
  if (c.req.method === "GET" || !c.res.ok) return;
  const [key, part] = c.req.path.split("/apps/")[1]?.split("/") ?? [];
  if (!isAppKey(key ?? "") || NOT_RECORDED_HERE.includes(part ?? "")) return;
  const removed = c.req.method === "DELETE" && !part;
  const sent = c.req.method === "DELETE" ? null : await c.req.json().catch(() => null);
  const enabled = typeof sent?.enabled === "boolean" ? sent.enabled : undefined;
  await logActivity(getDb(c.env.DB), c.get("user"), removed ? ACTIONS.APP_REMOVED : ACTIONS.APP_CHANGED, { type: "app", id: key!, label: key }, { ...(part && { part }), ...(enabled !== undefined && { enabled }) });
}

const router = new OpenAPIHono<AppContext>();
router.use("*", recordAppChange);
router.openapi(listRoute.route, listRoute.handler);
for (const remove of removeRoutes) router.openapi(remove.route, remove.handler);
for (const app of [meta, dzverify, turnstile, sendili, whatsappButton, telegram, reviews, orderProtection, clarity, posthog, chargily]) router.route("/", app);

export default router;
