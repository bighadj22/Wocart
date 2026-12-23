import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { mediaDeliveryOf } from "@/lib/media";
import { ownOrdersOf } from "@/lib/order-visibility";
import { quickSearch } from "../../../../cod-shared/queries/quick-search";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { hasAnyPermission, hasPermission } from "../../../../cod-shared/rbac/utils";

export async function search(c: Context<AppContext>) {
  const { q } = c.req.valid("query" as never) as { q: string };
  const { role, scopes } = c.get("user");
  const held = role === "admin" ? [SCOPES.ALL] : scopes;
  const reach = {
    orders: hasAnyPermission(held, [SCOPES.ORDERS_READ, SCOPES.ORDERS_READ_ASSIGNED]) ? { assigneeId: ownOrdersOf(c) } : undefined,
    customers: hasPermission(held, SCOPES.CUSTOMERS_READ),
    products: hasPermission(held, SCOPES.PRODUCTS_READ),
  };
  return c.json({ success: true, data: await quickSearch(getDb(c.env.DB), q, reach, mediaDeliveryOf(c.env)) }, 200);
}
