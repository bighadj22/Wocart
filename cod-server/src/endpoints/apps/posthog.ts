/**
 * The PostHog App: PostHog's analytics and session recordings on the
 * storefront (a Storefront Tag). The merchant chooses the region their
 * project keeps its data in and everything it records; the project key is
 * public by design. The storefront reads it as `tags.posthog` in
 * `/store/config`.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { ValidationError } from "@/lib/errors/classes";
import { StorePostHogTagSchema } from "@/openapi/schemas";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import {
  POSTHOG_DEFAULTS,
  POSTHOG_RECORD_SHARES,
  POSTHOG_REGIONS,
  parsePostHogSetup,
  serializePostHogSetup,
  storefrontPostHog,
  validatePostHogInput,
  type PostHogSetup,
} from "../../../../cod-shared/tags/posthog";
import { savePostHogSetup } from "../../../../cod-shared/queries/storefront-tags";
import { getStore } from "../../../../cod-shared/queries/stores";
import { jsonContent, storeOf } from "./shared";

/** The server's choices, so the dashboard renders them rather than keeping a copy. */
const CHOICES = { regions: POSTHOG_REGIONS, recordShares: POSTHOG_RECORD_SHARES, defaults: POSTHOG_DEFAULTS } as const;

/** The setup, and exactly what `/store/config` serves from it (the same function). */
function payload(setup: PostHogSetup | null) {
  return { setup, preview: setup ? storefrontPostHog(serializePostHogSetup(setup)) : null, choices: CHOICES };
}

async function getPostHog(c: Context<AppContext>) {
  const { store } = await storeOf(c);
  return c.json({ success: true, data: payload(parsePostHogSetup(store.posthogJson)) }, 200);
}

async function savePostHog(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const result = validatePostHogInput((c.req as any).valid("json"));
  if (!result.ok) throw new ValidationError(result.issues[0]!.message, ERROR_CODES.VALIDATION_FAILED, { issues: result.issues });
  await savePostHogSetup(db, store.id, result.setup);
  const saved = await getStore(db);
  return c.json({ success: true, data: payload(parsePostHogSetup(saved?.posthogJson)) }, 200);
}

const ShareSchema = z.union([z.literal(1), z.literal(0.5), z.literal(0.25), z.literal(0.1)]);

const SetupSchema = z
  .object({
    enabled: z.boolean(),
    projectKey: z.string().openapi({ example: "phc_xxxxxxxxxxxxxxxxxxxxxxxx" }),
    region: z.enum(POSTHOG_REGIONS),
    recordSessions: z.boolean(),
    recordShare: ShareSchema,
    recordTypedText: z.boolean(),
    captureClicks: z.boolean(),
  })
  .openapi("PostHogSetup");

const ResponseSchema = z.object({
  success: z.boolean().openapi({ example: true }),
  data: z.object({
    setup: SetupSchema.nullable().openapi({ description: "Null when PostHog is not set up." }),
    preview: StorePostHogTagSchema.nullable().openapi({
      description: "Exactly what `/store/config` serves as `tags.posthog` for this setup, or null when no page loads PostHog.",
    }),
    choices: z
      .object({
        regions: z.array(z.enum(POSTHOG_REGIONS)),
        recordShares: z.array(ShareSchema),
        defaults: z.object({ enabled: z.boolean(), recordSessions: z.boolean(), recordShare: ShareSchema, recordTypedText: z.boolean(), captureClicks: z.boolean() }),
      })
      .openapi({ description: "The regions, the shares a store can record and the switches' defaults: the dashboard renders its form from these." }),
  }),
});

const InputSchema = z.record(z.string(), z.unknown()).openapi("PostHogSetupInput", {
  description:
    "`projectKey` (required): the key, or PostHog's whole install snippet, from which the key is taken. " +
    "`region` (required, `eu` or `us`): where the PostHog project keeps its data; taken from a pasted snippet's `api_host` when omitted, and refused when it contradicts it. " +
    "`enabled`, `recordSessions`, `recordShare` (1, 0.5, 0.25 or 0.1), `recordTypedText`, `captureClicks`: an omitted one takes its default (see `choices.defaults`). " +
    "Unknown keys are refused; every problem is listed in `context.issues`.",
  example: { projectKey: "phc_xxxxxxxxxxxxxxxxxxxxxxxx", region: "eu", recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true },
});

const getRoute = defineRoute({
  method: "get",
  path: "/posthog",
  auth: { scope: SCOPES.POSTHOG_READ },
  tags: ["Apps"],
  summary: "Get the PostHog App",
  description: "The store's PostHog setup, or `null` when it is not set up, with what the storefront gets from it and the choices it offers.",
  operationId: "getPostHogApp",
  responses: { 200: { description: "The PostHog App's setup", content: jsonContent(ResponseSchema) } },
  handler: getPostHog,
});

const saveRoute = defineRoute({
  method: "put",
  path: "/posthog",
  auth: { scope: SCOPES.POSTHOG_MANAGE },
  tags: ["Apps"],
  summary: "Set up the PostHog App",
  description:
    "Replaces the whole setup: a switch you omit takes its default, so what the screen sends is what the store gets. " +
    "The region is never assumed. Storefronts pick the change up with their next `/store/config`.",
  operationId: "savePostHogApp",
  body: InputSchema,
  responses: {
    200: { description: "The PostHog App's setup", content: jsonContent(ResponseSchema) },
    400: { description: "The setup was refused — see `context.issues`" },
  },
  handler: savePostHog,
});

const router = new OpenAPIHono<AppContext>();
router.openapi(getRoute.route, getRoute.handler);
router.openapi(saveRoute.route, saveRoute.handler);

export default router;
