/**
 * The Chargily App: shoppers pay online with Edahabia or CIB. Its secret key
 * is the merchant's own and never leaves the server. Who pays Chargily's fee
 * is the merchant's choice: none is made for them.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { AppError, ExternalApiError, ValidationError } from "@/lib/errors/classes";
import { maskApiKey } from "@/lib/mask";
import { MessageResponseSchema } from "@/openapi/schemas";
import { assertNobodyIsPaying, noWayToPay } from "@/payments/checkout";
import { ERROR_CATEGORIES, ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { FEE_PAYERS } from "../../../../cod-shared/payments/model";
import { PaymentProviderError } from "../../../../cod-shared/payments/provider";
import { chargily, isChargilySecretKey, isLiveChargilyKey } from "../../../../cod-shared/payments/providers/chargily";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { removeApp } from "../../../../cod-shared/queries/apps";
import { NoWayToPayError } from "../../../../cod-shared/queries/cash-on-delivery";
import { getChargilyConfig, saveChargilyConfig } from "../../../../cod-shared/queries/chargily-config";
import { bodyOf, jsonContent, storeOf } from "./shared";

const secretKeyField = z.string().trim().max(200);

export const chargilySetupSchema = z.object({
  secretKey: secretKeyField.default("").openapi({ description: "Chargily's secret key, `test_sk_…` or `live_sk_…`. Empty keeps the stored one (it is never sent back)." }),
  feePayer: z.enum(FEE_PAYERS).openapi({ description: "Who pays Chargily's fee: the `store`, the `shopper`, or both (`shared`). Always chosen by the merchant." }),
  enabled: z.boolean().default(true),
  confirmPaidOrders: z.boolean().optional().openapi({ description: "An order paid online is confirmed by itself, without a call. Kept as it is when absent." }),
});

export const chargilyTestSchema = z.object({ secretKey: secretKeyField.optional().openapi({ description: "Test this key instead of the stored one (before saving it)." }) });

const SetupSchema = z
  .object({
    secretKeyMasked: z.string().openapi({ example: "••••a9f2" }),
    live: z.boolean().openapi({ description: "False with a test key: shoppers can go through the payment, and no money moves" }),
    feePayer: z.enum(FEE_PAYERS),
    enabled: z.boolean(),
    confirmPaidOrders: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("ChargilySetup");

const ResponseSchema = z.object({ success: z.boolean(), data: SetupSchema.nullable() });

async function setupOf(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const config = await getChargilyConfig(db, store.id);
  return (
    config && {
      secretKeyMasked: maskApiKey(config.secretKey),
      live: isLiveChargilyKey(config.secretKey),
      feePayer: config.feePayer,
      enabled: config.enabled,
      confirmPaidOrders: store.confirmPaidOrders,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    }
  );
}

const getChargily = async (c: Context<AppContext>) => c.json({ success: true, data: await setupOf(c) }, 200);

/** What Chargily says of a key: null when it works. Unreachable is an error: nothing is known of the key. */
async function refusalOf(secretKey: string): Promise<"invalid_key" | null> {
  if (!isChargilySecretKey(secretKey)) return "invalid_key";
  try {
    await chargily(secretKey).test();
    return null;
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    if (error.problem === "credentials") return "invalid_key";
    throw new ExternalApiError("chargily", error.message);
  }
}

/** Chargily cannot be turned off, nor go, while it is the store's only way to be paid. */
const keepingAWayToPay = (error: unknown): never => {
  throw error instanceof NoWayToPayError ? noWayToPay() : error;
};

async function saveChargily(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const { secretKey: submitted, ...choices } = bodyOf<typeof chargilySetupSchema>(c);
  const stored = (await getChargilyConfig(db, store.id))?.secretKey ?? "";
  const secretKey = submitted || stored;
  if (!secretKey) throw new ValidationError("Chargily's secret key is required to set it up", ERROR_CODES.REQUIRED_FIELD_MISSING, { field: "secretKey" });
  if (secretKey !== stored) {
    if (await refusalOf(secretKey)) throw new AppError("Chargily does not accept this secret key", ERROR_CODES.PAYMENT_KEY_REFUSED, ERROR_CATEGORIES.VALIDATION, 400, { field: "secretKey" });
    if (stored) await assertNobodyIsPaying(db, "chargily");
  }
  await saveChargilyConfig(db, store.id, { secretKey, ...choices }).catch(keepingAWayToPay);
  return c.json({ success: true, data: await setupOf(c) }, 200);
}

async function testChargily(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  const secretKey = bodyOf<typeof chargilyTestSchema>(c).secretKey || (await getChargilyConfig(db, store.id))?.secretKey;
  if (!secretKey) throw new ValidationError("Enter Chargily's secret key first", ERROR_CODES.REQUIRED_FIELD_MISSING, { field: "secretKey" });
  const reason = await refusalOf(secretKey);
  return c.json({ success: true, data: reason ? { ok: false, reason } : { ok: true, live: isLiveChargilyKey(secretKey) } }, 200);
}

async function removeChargily(c: Context<AppContext>) {
  const { db, store } = await storeOf(c);
  await assertNobodyIsPaying(db, "chargily");
  await removeApp(db, store.id, "chargily").catch(keepingAWayToPay);
  return c.json({ success: true, message: "App removed" }, 200);
}

const getRoute = defineRoute({
  method: "get",
  path: "/chargily",
  auth: { scope: SCOPES.CHARGILY_READ },
  tags: ["Apps"],
  summary: "Get the Chargily App",
  description: "The store's Chargily setup, or `null` when it is not set up. The secret key is never returned — only a masked hint.",
  operationId: "getChargilyApp",
  responses: { 200: { description: "The Chargily App's setup (null when not set up)", content: jsonContent(ResponseSchema) } },
  handler: getChargily,
});

const saveRoute = defineRoute({
  method: "put",
  path: "/chargily",
  auth: { scope: SCOPES.CHARGILY_MANAGE },
  tags: ["Apps"],
  summary: "Set up the Chargily App",
  description:
    "Sets up Chargily, or changes its setup. A new key is tried at Chargily first, and cannot replace the stored one while shoppers are paying with it. Turned off, shoppers no longer choose it, and those already paying can finish.",
  operationId: "saveChargilyApp",
  body: chargilySetupSchema,
  responses: {
    200: { description: "The Chargily App's setup", content: jsonContent(ResponseSchema) },
    400: { description: "No key stored or sent (REQUIRED_FIELD_MISSING), or Chargily refuses it (PAYMENT_KEY_REFUSED)" },
    409: { description: "Shoppers are paying with the stored key right now (PAYMENTS_WAITING, with `waiting`), or it is turned off in a store that takes no cash on delivery (NO_WAY_TO_PAY)" },
    502: { description: "Chargily unreachable (EXTERNAL_API_FAILURE)" },
  },
  handler: saveChargily,
});

const testRoute = defineRoute({
  method: "post",
  path: "/chargily/test",
  auth: { scope: SCOPES.CHARGILY_MANAGE },
  tags: ["Apps"],
  summary: "Test the Chargily key",
  description: "Tries the stored (or sent) secret key at Chargily, without making a payment. A key it refuses is a 200 with `ok: false` — the check itself worked.",
  operationId: "testChargilyApp",
  body: chargilyTestSchema,
  responses: {
    200: {
      description: "What Chargily answered",
      content: jsonContent(z.object({ success: z.boolean(), data: z.object({ ok: z.boolean(), live: z.boolean().optional(), reason: z.enum(["invalid_key"]).optional() }) })),
    },
    400: { description: "No key stored or sent (REQUIRED_FIELD_MISSING)" },
    502: { description: "Chargily unreachable (EXTERNAL_API_FAILURE)" },
  },
  handler: testChargily,
});

const removeRoute = defineRoute({
  method: "delete",
  path: "/chargily",
  auth: { scope: SCOPES.CHARGILY_MANAGE },
  tags: ["Apps"],
  summary: "Remove the Chargily App",
  description: "Forgets the setup and its key. Orders already paid keep their payments. **409 PAYMENTS_WAITING** while shoppers are paying, **NO_WAY_TO_PAY** in a store that takes no cash on delivery.",
  operationId: "removeChargilyApp",
  responses: {
    200: { description: "Removed", content: jsonContent(MessageResponseSchema) },
    409: { description: "Shoppers are paying right now (PAYMENTS_WAITING, with `waiting`), or the store has no other way to be paid (NO_WAY_TO_PAY)" },
  },
  handler: removeChargily,
});

const router = new OpenAPIHono<AppContext>();
router.openapi(getRoute.route, getRoute.handler);
router.openapi(saveRoute.route, saveRoute.handler);
router.openapi(testRoute.route, testRoute.handler);
router.openapi(removeRoute.route, removeRoute.handler);

export default router;
