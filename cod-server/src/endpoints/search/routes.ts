/**
 * The dashboard's search bar: a few orders, customers and products at once,
 * as a member types. Open to every signed-in member; each kind is there only
 * with the permission to read it.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { SuccessResponseSchema } from "@/openapi/schemas";
import { MediaImageSchema } from "@/openapi/schemas/media";
import { ORDER_STAGES } from "../../../../cod-shared/orders/stage";
import { QUICK_SEARCH_SHOWN, type QuickSearchAnswer } from "../../../../cod-shared/queries/quick-search";
import * as handlers from "./handlers";
import { quickSearchSchema } from "./validation";

const foundOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), more: z.boolean().openapi({ description: "Others match too: the matching list shows them all" }) }).optional();

const QuickSearchSchema = z
  .object({
    orders: foundOf(z.object({ id: z.string(), orderNumber: z.string(), customerName: z.string(), phone: z.string(), stage: z.enum(ORDER_STAGES), unansweredCalls: z.number().int() })),
    customers: foundOf(z.object({ id: z.string(), name: z.string(), phone: z.string(), wilayaId: z.number().int().nullable(), wilaya: z.string() })),
    products: foundOf(z.object({ id: z.string(), name: z.string(), sku: z.string().nullable(), status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]), image: MediaImageSchema.nullable() })),
  })
  .openapi("QuickSearch") satisfies z.ZodType<QuickSearchAnswer>;

const router = new OpenAPIHono<AppContext>();
const route = defineRoute({
  method: "get",
  path: "/",
  auth: "api-key",
  tags: ["Search"],
  summary: "Search orders, customers and products at once",
  description: `Up to ${QUICK_SEARCH_SHOWN} of each kind that match, the newest first, products on sale before the others. A kind the caller may not read is absent, and a member who sees only their own orders finds only those.`,
  operationId: "quickSearch",
  query: quickSearchSchema,
  responses: { 200: { description: "What matches", content: { "application/json": { schema: SuccessResponseSchema(QuickSearchSchema) } } } },
  handler: handlers.search,
});
router.openapi(route.route, route.handler);

export default router;
