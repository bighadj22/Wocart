/**
 * Writing down a count: what is on the shelf replaces what the store said,
 * for many products at once. Each quantity is written only over the one the
 * member was looking at: a sale made meanwhile keeps its place, and the
 * quantity it left is given back to be counted again.
 */
import { sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { products, productVariants, stockMovements } from "../db/schema";
import { trackedSkuSql, variantLabelOf } from "./stock";

export interface StockCount {
  productId: string;
  variantId: string | null;
  /** The stock the member saw when they counted. */
  seen: number;
  counted: number;
}

export interface StockCountResult {
  /** What changed, with its Stock Movement's numbers. */
  written: Array<{ productId: string; variantId: string | null; productName: string; variantLabel: string | null; delta: number; inventory: number }>;
  /** What was not written, as its stock is no longer the one seen; `inventory` is null once it is gone, or no longer counted. */
  moved: Array<{ productId: string; variantId: string | null; inventory: number | null }>;
}

/** The stock's rows a count is about: of its products alone, never the whole catalog. */
const counted = (json: string) => sql`
  asked as materialized (
    select value ->> 'id' as id, value ->> 'productId' as product_id, value ->> 'variantId' as variant_id, value ->> 'seen' as seen, value ->> 'counted' as counted
    from json_each(${json})
  ),
  stock as (select * from (${trackedSkuSql(false)}) where product_id in (select product_id from asked))`;

/** Writes each count over the stock its member saw, with its Stock Movement, in one batch. */
export async function saveStockCounts(db: AppDb, counts: readonly StockCount[], by: { id: string; name: string }): Promise<StockCountResult> {
  const now = new Date().toISOString();
  const asked = JSON.stringify(counts.map((count) => ({ ...count, id: crypto.randomUUID() })));
  const ids = sql`(select value ->> 'id' from json_each(${asked}))`;
  await db.batch([
    db.insert(stockMovements).select(sql`
      with ${counted(asked)}
      select asked.id, stock.product_id, stock.variant_id, 'COUNT', asked.counted - stock.inventory, stock.inventory, asked.counted, null, null, ${by.id}, ${by.name}, ${now}
      from asked join stock on stock.product_id = asked.product_id and stock.variant_id is asked.variant_id
      where stock.inventory = asked.seen and asked.counted <> asked.seen`),
    db
      .update(productVariants)
      .set({ inventory: sql`(select qty_after from stock_movements where id in ${ids} and variant_id = product_variants.id)`, updatedAt: now })
      .where(sql`id in (select variant_id from stock_movements where id in ${ids})`),
    db
      .update(products)
      .set({ inventory: sql`(select qty_after from stock_movements where id in ${ids} and product_id = products.id and variant_id is null)`, updatedAt: now })
      .where(sql`id in (select product_id from stock_movements where id in ${ids} and variant_id is null)`),
  ]);
  const [written, moved] = await Promise.all([
    db.all<{ product_id: string; variant_id: string | null; product_name: string; variations: string | null; delta: number; inventory: number }>(sql`
      select m.product_id, m.variant_id, p.name as product_name, v.variations, m.delta, m.qty_after as inventory
      from stock_movements m join products p on p.id = m.product_id left join product_variants v on v.id = m.variant_id
      where m.id in ${ids}`),
    db.all<{ product_id: string; variant_id: string | null; inventory: number | null }>(sql`
      with ${counted(asked)}
      select asked.product_id, asked.variant_id, stock.inventory
      from asked left join stock on stock.product_id = asked.product_id and stock.variant_id is asked.variant_id
      where stock.inventory is not asked.counted`),
  ]);
  return {
    written: written.map((row) => ({ productId: row.product_id, variantId: row.variant_id, productName: row.product_name, variantLabel: variantLabelOf(row.variations), delta: row.delta, inventory: row.inventory })),
    moved: moved.map((row) => ({ productId: row.product_id, variantId: row.variant_id, inventory: row.inventory })),
  };
}
