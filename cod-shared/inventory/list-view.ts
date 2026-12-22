/** What a stock list can be narrowed to: what is running low, or has run out. */
export const STOCK_LEVELS = ["low", "out"] as const;
export type StockLevel = (typeof STOCK_LEVELS)[number];

/** What a stock list is ordered by: how many are left, the product's name, or when it last changed. */
export const STOCK_SORTS = ["inventory", "name", "updated"] as const;
export type StockSort = (typeof STOCK_SORTS)[number];

/** Most quantities one count can hold. */
export const COUNTED_AT_ONCE = 100;
/** The highest quantity a count can write. */
export const HIGHEST_COUNT = 999_999;

/** Characters of a name a search can hold, in any script: the database reads 48 bytes of what was typed. */
const SEARCHED_NAME = 24;

/** The stock page showing one product or variant: by its SKU, else by its name. */
export function stockPageOf({ sku, name }: { sku: string | null; name: string }): string {
  return `/products/stock?${new URLSearchParams({ search: sku ?? [...name].slice(0, SEARCHED_NAME).join("").trim() })}`;
}
