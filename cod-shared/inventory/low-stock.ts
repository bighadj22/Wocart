/**
 * Telling when an order leaves little of something: one `stock.low` for each
 * product or variant the order took from above its low stock level to it or
 * under, or down to none. An order that takes more of what was already low
 * says nothing new. It reads the order's own stock movements, so a change that
 * was refused, or that only gave stock back, says nothing.
 */

import { sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import type { Author } from "../events/actor";
import { recordEventForEach } from "../events/record";
import { orderSnapshot, SqlJson } from "../events/snapshots";

/** The statement that records them, for the batch that moves the order's stock at `now`, after its movements. */
export function recordLowStock(db: AppDb, orderId: string, now: string, author: Author) {
  const moved = (quantity: SQL) => sql`(select ${quantity} from stock_movements m
    where m.product_id = op.product_id and m.variant_id is op.variant_id and m.created_at = ${now} and m.reference = ${orderId})`;
  const taken = sql`(
    select t.*, coalesce(v.low_stock_threshold, p.low_stock_threshold) as threshold
    from (
      select op.product_id, op.variant_id, max(op.product_name) as name, max(op.variant_label) as label, max(op.sku) as sku,
        ${moved(sql`max(m.qty_before)`)} as had, ${moved(sql`min(m.qty_after)`)} as has
      from order_products op where op.order_id = ${orderId} and op.product_id is not null
      group by op.product_id, op.variant_id
    ) t
    join products p on p.id = t.product_id
    left join product_variants v on v.id = t.variant_id
  ) as taken`;
  return recordEventForEach(
    db,
    {
      type: "stock.low",
      subjectId: sql`coalesce(taken.variant_id, taken.product_id)`,
      orderId,
      occurredAt: now,
      ...author,
      data: {
        stock: new SqlJson(sql`json_object('productId', taken.product_id, 'variantId', taken.variant_id, 'name', taken.name, 'variantLabel', taken.label, 'sku', taken.sku, 'inventory', taken.has, 'lowStockThreshold', taken.threshold)`),
        order: orderSnapshot(orderId),
      },
    },
    taken,
    sql`(taken.had > taken.threshold and taken.has <= taken.threshold) or (taken.had > 0 and taken.has <= 0)`,
  );
}
