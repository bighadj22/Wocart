/**
 * The blocks extensions show shoppers, for a theme to draw: read while the
 * page renders, and answered when a shopper posts a block's form. A block
 * that cannot be shown answers an empty list, so a page never fails with it.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { closedFailure } from "@/extensions/routes";
import type { BuiltExtension } from "@/extensions/gate";
import { actionOf, blockOf, blockProduct, describeBlock, proveOrder, readFields, type Described, type FieldProblem } from "@/extensions/storefront";
import { AppError, BusinessLogicError, NotFoundError, SystemError, ValidationError } from "@/lib/errors/classes";
import { SHOPPER_LIMIT_SECONDS, orderProofKeys, shopperMay } from "@/lib/shopper-limits";
import { storefrontClientIp } from "@/lib/storefront-client-ip";
import { defineRoute } from "@/lib/route-builder";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { BLOCK_LIMITS } from "../../../../wocart-extension/src/storefront";
import { resolveStorefrontLocale } from "./queries";

const text = z.object({ type: z.literal("text"), text: z.string(), muted: z.boolean().optional() });
const heading = z.object({ type: z.literal("heading"), text: z.string() });
const list = z.object({ type: z.literal("list"), items: z.array(z.string()), numbered: z.boolean().optional() });
const table = z.object({ type: z.literal("table"), caption: z.string().optional(), head: z.array(z.string()), rows: z.array(z.array(z.string())) });
const image = z.object({ type: z.literal("image"), image: z.object({ key: z.string(), url: z.string(), width: z.number().nullable(), height: z.number().nullable() }), alt: z.string() });
const link = z.object({ type: z.literal("link"), label: z.string(), href: z.string(), look: z.enum(["button", "text"]).optional() });
const notice = z.object({ type: z.literal("notice"), text: z.string(), tone: z.enum(["info", "success", "warning"]) });
const simple = [heading, text, list, table, image, link, notice] as const;
const details = z.object({ type: z.literal("details"), title: z.string(), content: z.array(z.discriminatedUnion("type", [...simple])) });
const form = z.object({
  type: z.literal("form"),
  action: z.string(),
  submit: z.string(),
  fields: z.array(z.object({ name: z.string(), label: z.string(), type: z.enum(["text", "phone", "email", "number"]), required: z.boolean(), maxLength: z.number().nullable() })),
});
const NodeSchema = z.discriminatedUnion("type", [...simple, details, form]).openapi("ExtensionBlockNode");
const answer = {
  200: { description: "What the theme draws, in order; empty when the block shows nothing", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.object({ nodes: z.array(NodeSchema) }) }) } } },
};

const name = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const locale = z.string().max(35).optional().openapi({ description: "The page's language; the store's primary one when it does not publish it", example: "fr" });
const product = z.string().min(1).max(128).optional().openapi({ description: "The id of the product the page shows" });

const FIELD_MESSAGES: Readonly<Record<FieldProblem, string>> = { missing: "It must be filled in", too_long: "It is too long", invalid: "It is not what the field takes", unknown: "The form has no such field" };

const valid = <T>(c: Context<AppContext>, target: "param" | "query" | "json") => (c.req as unknown as { valid: (target: string) => T }).valid(target);

export function extensionBlocksRouter(extensions: ReadonlyMap<string, BuiltExtension>): OpenAPIHono<AppContext> {
  async function asked(c: Context<AppContext>, given: { locale?: string; product?: string }) {
    const db = getDb(c.env.DB);
    const [served, shown] = await Promise.all([resolveStorefrontLocale(db, c.get("storeId")!, given.locale), blockProduct(db, given.product)]);
    if (!served) throw new NotFoundError("Store", c.get("storeId")!);
    c.header("Content-Language", served.locale);
    return { db, request: { locale: served.locale, product: shown } };
  }

  const readRoute = defineRoute({
    method: "get",
    path: "/{extension}/{block}",
    auth: "store",
    tags: ["Store API"],
    summary: "Read an extension's block for a page",
    description:
      "What an extension built into the store shows on this page, described for the theme to draw: headings, texts, lists, tables, the store's own pictures, links, notices, titles that open, and forms. Checked by the store: it holds no HTML and no script. Empty when the extension is off or not installed, when the block needs a product and the page has none, and when it failed. Experimental.",
    operationId: "getExtensionBlock",
    params: z.object({ extension: name, block: name }),
    query: z.object({ locale, product }),
    responses: answer,
    handler: async (c: Context<AppContext>) => {
      const { extension, block: blockName } = valid<{ extension: string; block: string }>(c, "param");
      const { request } = await asked(c, valid<{ locale?: string; product?: string }>(c, "query"));
      const built = extensions.get(extension);
      const block = blockOf(built, blockName);
      if (!built || !block || (block.needs === "product" && !request.product)) return c.json({ success: true, data: { nodes: [] } }, 200);
      const described = await describeBlock(c.env, built, block, `the block "${blockName}"`, (ctx) => block.render(request, ctx));
      return c.json({ success: true, data: { nodes: described.ok ? [...described.nodes] : [] } }, 200);
    },
  });

  const failed = (built: BuiltExtension, described: Exclude<Described, { ok: true }>): AppError => {
    if (!("closed" in described)) return new SystemError("The extension failed", ERROR_CODES.EXTENSION_FAILED);
    const { status, code, category, message } = closedFailure(built.passport, described.closed);
    return new AppError(message, code as typeof ERROR_CODES.EXTENSION_OFF, category, status);
  };

  const actRoute = defineRoute({
    method: "post",
    path: "/{extension}/{block}/{action}",
    auth: "store",
    tags: ["Store API"],
    summary: "Send a block's form to its extension",
    description:
      "What a shopper typed in a form of the block; the answer is drawn in the form's place. A form that asks for an order number and its phone runs only when they match: a wrong number and a wrong phone both answer 404 ORDER_NOT_FOUND, and tries are limited together with `POST /store/orders/status`. Experimental.",
    operationId: "runExtensionBlockAction",
    params: z.object({ extension: name, block: name, action: name }),
    query: z.object({ locale }),
    body: z
      .object({
        product,
        fields: z.record(z.string().max(48), z.string().max(BLOCK_LIMITS.fieldText)).refine((fields) => Object.keys(fields).length <= BLOCK_LIMITS.fields + 2, "Too many fields").openapi({ description: "Each field's value as typed, by name", example: { orderNumber: "ORD-20261016-1234", phone: "0551 23 45 67" } }),
      })
      .strict(),
    responses: {
      ...answer,
      400: { description: "A field is missing or not what it should be (VALIDATION_FAILED); `context.fields` lists each `path` with a `code`: missing, too_long, invalid or unknown" },
      404: { description: "The store has no such block (EXTENSION_BLOCK_NOT_FOUND), or no order has this number and phone (ORDER_NOT_FOUND)" },
      409: { description: "The extension is off (EXTENSION_OFF)" },
      422: { description: "Too many tries (EXTENSION_RATE_LIMITED, ORDER_LOOKUP_RATE_LIMITED), with `context.windowSeconds`" },
      500: { description: "The extension failed (EXTENSION_FAILED)" },
    },
    handler: async (c: Context<AppContext>) => {
      const names = valid<{ extension: string; block: string; action: string }>(c, "param");
      const body = valid<{ product?: string; fields: Record<string, string> }>(c, "json");
      const built = extensions.get(names.extension);
      const block = blockOf(built, names.block);
      const action = block && actionOf(block, names.action);
      if (!built || !block || !action) throw new AppError("The store has no such block", ERROR_CODES.EXTENSION_BLOCK_NOT_FOUND, "BUSINESS_LOGIC", 404);

      const read = readFields(action, body.fields);
      if (!read.ok) throw new ValidationError("Some fields need another look", ERROR_CODES.VALIDATION_FAILED, { fields: Object.entries(read.problems).map(([path, code]) => ({ path, code, message: FIELD_MESSAGES[code] })) });
      const ip = storefrontClientIp(c);
      if (ip && !(await shopperMay(c, [`ext:${names.extension}:${ip}`]))) throw new BusinessLogicError("Too many tries — try again in a minute", ERROR_CODES.EXTENSION_RATE_LIMITED, { windowSeconds: SHOPPER_LIMIT_SECONDS });

      const { db, request } = await asked(c, { ...valid<{ locale?: string }>(c, "query"), product: body.product });
      let order = null;
      if (action.proof === "order") {
        const { orderNumber = "", phone = "" } = read.fields;
        if (!(await shopperMay(c, orderProofKeys(c, orderNumber)))) throw new BusinessLogicError("Too many look-ups — try again in a minute", ERROR_CODES.ORDER_LOOKUP_RATE_LIMITED, { windowSeconds: SHOPPER_LIMIT_SECONDS });
        order = await proveOrder(db, { orderNumber, phone });
        if (!order) throw new NotFoundError("Order");
      }
      const described = await describeBlock(c.env, built, block, `the action "${names.action}" of the block "${names.block}"`, (ctx) => action.run({ ...request, fields: read.fields, order }, ctx));
      if (!described.ok) throw failed(built, described);
      return c.json({ success: true, data: { nodes: [...described.nodes] } }, 200);
    },
  });

  const router = new OpenAPIHono<AppContext>();
  router.openapi(readRoute.route, readRoute.handler);
  router.openapi(actRoute.route, actRoute.handler, actRoute.validationHook);
  return router;
}
