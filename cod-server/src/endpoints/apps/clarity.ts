/**
 * The Clarity App: Microsoft Clarity's recordings and heatmaps on the
 * storefront (a Storefront Tag). The project id is public by design; the
 * storefront reads it as `tags.clarity` in `/store/config`.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { ValidationError } from "@/lib/errors/classes";
import { StoreClarityTagSchema } from "@/openapi/schemas";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { parseClaritySetup, serializeClaritySetup, storefrontClarity, validateClarityInput, type ClaritySetup } from "../../../../cod-shared/tags/clarity";
import { saveClaritySetup } from "../../../../cod-shared/queries/storefront-tags";
import { getStore } from "../../../../cod-shared/queries/stores";
import { jsonContent, storeOf } from "./shared";

/** The setup, and exactly what `/store/config` serves from it (the same function). */
function payload(setup: ClaritySetup | null) {
  return { setup, preview: setup ? storefrontClarity(serializeClaritySetup(setup)) : null };
}

async function getClarity(c: Context<AppContext>) {
  const { store } = await storeOf(c);
  return c.json({ success: true, data: payload(parseClaritySetup(store.clarityJson)) }, 200);
}

async function saveClarity(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const result = validateClarityInput((c.req as any).valid("json"));
  if (!result.ok) throw new ValidationError(result.issues[0]!.message, ERROR_CODES.VALIDATION_FAILED, { issues: result.issues });
  await saveClaritySetup(db, store.id, result.setup);
  const saved = await getStore(db);
  return c.json({ success: true, data: payload(parseClaritySetup(saved?.clarityJson)) }, 200);
}

const SetupSchema = z
  .object({
    enabled: z.boolean(),
    projectId: z.string().openapi({ example: "3t0wlogvdz" }),
  })
  .openapi("ClaritySetup");

const ResponseSchema = z.object({
  success: z.boolean().openapi({ example: true }),
  data: z.object({
    setup: SetupSchema.nullable().openapi({ description: "Null when Clarity is not set up." }),
    preview: StoreClarityTagSchema.nullable().openapi({
      description: "Exactly what `/store/config` serves as `tags.clarity` for this setup, or null when no page loads Clarity.",
    }),
  }),
});

const InputSchema = z.record(z.string(), z.unknown()).openapi("ClaritySetupInput", {
  description:
    "`projectId` (required): the id, Clarity's whole tracking code or its `clarity.ms/tag/<id>` address; the id is taken from it. " +
    "`enabled` (default true). Unknown keys are refused; every problem is listed in `context.issues`.",
  example: { projectId: "3t0wlogvdz", enabled: true },
});

const getRoute = defineRoute({
  method: "get",
  path: "/clarity",
  auth: { scope: SCOPES.CLARITY_READ },
  tags: ["Apps"],
  summary: "Get the Clarity App",
  description: "The store's Clarity setup, or `null` when it is not set up, with what the storefront gets from it.",
  operationId: "getClarityApp",
  responses: { 200: { description: "The Clarity App's setup", content: jsonContent(ResponseSchema) } },
  handler: getClarity,
});

const saveRoute = defineRoute({
  method: "put",
  path: "/clarity",
  auth: { scope: SCOPES.CLARITY_MANAGE },
  tags: ["Apps"],
  summary: "Set up the Clarity App",
  description:
    "Sets up Clarity, or turns it on or off (`enabled`). Masking is chosen in Clarity itself; Clarity always hides what shoppers type. " +
    "Storefronts pick the change up with their next `/store/config`.",
  operationId: "saveClarityApp",
  body: InputSchema,
  responses: {
    200: { description: "The Clarity App's setup", content: jsonContent(ResponseSchema) },
    400: { description: "The setup was refused — see `context.issues`" },
  },
  handler: saveClarity,
});

const router = new OpenAPIHono<AppContext>();
router.openapi(getRoute.route, getRoute.handler);
router.openapi(saveRoute.route, saveRoute.handler);

export default router;
