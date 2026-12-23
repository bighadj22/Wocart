/**
 * The store's stock as a list: every product that is counted, or each variant
 * of one that has them, searched, narrowed, ordered and paged by the database.
 */
import { sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import type { StockLevel, StockSort } from "../inventory/list-view";
import type { MediaDelivery } from "../media/delivery";
import type { MediaImage } from "../media/model";
import { firstImage } from "../media/views";
import { safeLikeTerm } from "./search";
import { toAlertItem, trackedSkuSql, type StockAlertItem, type StockOverview, type TrackedSkuRow } from "./stock";

export interface StockListFilters {
  /** Words of the product's name, the variant's options or the SKU. */
  search?: string;
  level?: StockLevel;
  sort?: StockSort;
  direction?: "asc" | "desc";
}

export interface StockListItem extends StockAlertItem {
  /** The variant's own picture, else the product's first one. */
  image: MediaImage | null;
}

export type StockSummary = Pick<StockOverview, "totalSkus" | "outOfStockCount" | "lowStockCount" | "totalInventoryValue">;

const OUT = sql`inventory <= 0`;
const LOW = sql`(inventory > 0 and inventory <= low_stock_threshold)`;

function matching({ search, level }: StockListFilters): SQL {
  const conditions = [
    level === "out" ? OUT : level === "low" ? LOW : undefined,
    search ? sql`product_name || ' ' || coalesce((select group_concat(value, ' / ') from json_each(variations)), '') || ' ' || coalesce(sku, '') like ${`%${safeLikeTerm(search)}%`}` : undefined,
  ].filter((condition) => condition !== undefined);
  return conditions.length > 0 ? sql.join(conditions, sql` and `) : sql`1`;
}

const SORTED_BY: Record<StockSort, SQL> = { inventory: sql`inventory`, name: sql`product_name collate nocase`, updated: sql`updated_at` };

/** What is left least first unless asked otherwise; a product's variants stay together, in the product's order. */
const inOrder = ({ sort = "inventory", direction = "asc" }: StockListFilters) =>
  sql`${SORTED_BY[sort]} ${direction === "asc" ? sql`asc` : sql`desc`}, product_name collate nocase, product_id, position, variant_id`;

const stock = sql`stock as (${trackedSkuSql(false)})`;

const picture = sql`select json_object('key', i.media_key, 'width', i.width, 'height', i.height) from product_images i where i.media_key is not null`;

/** One page of the stock, how many rows its filters leave, and what the whole stock comes to. */
export async function listStock(db: AppDb, delivery: MediaDelivery, { limit, offset, ...filters }: StockListFilters & { limit: number; offset: number }): Promise<{ items: StockListItem[]; total: number; summary: StockSummary }> {
  const [rows, [totals]] = await Promise.all([
    db.all<TrackedSkuRow & { image: string | null }>(sql`
      with ${stock}, page as (select * from stock where ${matching(filters)} order by ${inOrder(filters)} limit ${limit} offset ${offset})
      select page.*, coalesce((${picture} and i.id = page.image_id), (${picture} and i.product_id = page.product_id order by i.position limit 1)) as image
      from page order by ${inOrder(filters)}`),
    db.all<{ skus: number; out_of_stock: number; low_stock: number; value: number; matching: number }>(sql`
      with ${stock}
      select count(*) as skus, total(${OUT}) as out_of_stock, total(${LOW}) as low_stock, total(inventory * price) as value, total(${matching(filters)}) as matching from stock`),
  ]);
  return {
    items: rows.map((row) => ({ ...toAlertItem(row), image: firstImage(row.image, delivery) })),
    total: totals!.matching,
    summary: { totalSkus: totals!.skus, outOfStockCount: totals!.out_of_stock, lowStockCount: totals!.low_stock, totalInventoryValue: totals!.value },
  };
}

/** How many items are low, and how many are out. */
export async function stockLevels(db: AppDb): Promise<{ low: number; out: number }> {
  const [levels] = await db.all<{ low: number; out: number }>(sql`with ${stock} select total(${LOW}) as low, total(${OUT}) as out from stock`);
  return levels!;
}

/** Every row the filters leave, in one reading, so a sale made meanwhile never repeats or skips one: what a file of the stock holds. */
export async function exportStock(db: AppDb, filters: StockListFilters): Promise<StockAlertItem[]> {
  const rows = await db.all<TrackedSkuRow>(sql`with ${stock} select * from stock where ${matching(filters)} order by ${inOrder(filters)}`);
  return rows.map(toAlertItem);
}
