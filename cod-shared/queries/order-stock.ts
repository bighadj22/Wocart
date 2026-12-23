/**
 * What a new order takes out of the stock. The guarded deductions of
 * `createOrder` are the guarantee; what is read here names what is missing,
 * so a member hears which product and how many are left.
 */
import { sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import type { StockChange } from "../orders/line-edit";

export interface StockLine {
  productId: string;
  variantId?: string | null;
  productName?: string | null;
  quantity: number;
}

/** The order asks for more than the stock holds; nothing of it was saved. */
export class OrderStockError extends Error {
  constructor(
    readonly shortfalls: StockChange[],
    lines: readonly StockLine[],
  ) {
    const names = shortfalls.map((short) => {
      const line = lines.find((one) => one.productId === short.productId && (one.variantId || null) === short.variantId);
      return `${line?.productName || short.productId} (${-short.delta} asked, ${short.available} in stock)`;
    });
    super(names.length > 0 ? `Not enough stock: ${names.join(", ")}` : "The stock changed while the order was being saved; try again");
    this.name = "OrderStockError";
  }
}

/** True when a guarded deduction found less stock than it takes: its movement has no quantities, so the whole write rolled back. */
export const isStockShortfall = (error: unknown) =>
  /NOT NULL constraint failed: stock_movements\.qty_(before|after)/i.test(`${(error as Error)?.message ?? ""} ${String((error as { cause?: unknown })?.cause ?? "")}`);

/** The products and variants these lines take more of than there is, counted together when several lines take the same one. */
export async function stockShortfalls(db: AppDb, lines: readonly StockLine[]): Promise<StockChange[]> {
  const asked = JSON.stringify(lines.map((line) => [line.productId, line.variantId || null, line.quantity]));
  const rows = await db.all<{ productId: string; variantId: string | null; taken: number; available: number }>(sql`
    select a.product_id as productId, a.variant_id as variantId, a.taken as taken,
      coalesce(case when a.variant_id is null then p.inventory else v.inventory end, 0) as available
    from (
      select json_extract(value, '$[0]') as product_id, json_extract(value, '$[1]') as variant_id, sum(json_extract(value, '$[2]')) as taken, min(key) as place
      from json_each(${asked}) group by 1, 2
    ) a
    join products p on p.id = a.product_id
    left join product_variants v on v.id = a.variant_id and v.product_id = p.id
    where p.track_inventory = 1
      and a.taken > coalesce(case when a.variant_id is null then p.inventory else v.inventory end, 0)
    order by a.place`);
  return rows.map(({ productId, variantId, taken, available }) => ({ productId, variantId, delta: -taken, available }));
}

/** Refuses an order the stock cannot cover, before anything is written for it. */
export async function assertStockCovers(db: AppDb, lines: readonly StockLine[]): Promise<void> {
  const shortfalls = await stockShortfalls(db, lines);
  if (shortfalls.length > 0) throw new OrderStockError(shortfalls, lines);
}
