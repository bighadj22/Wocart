import { STOCK_LEVELS, STOCK_SORTS, type StockLevel, type StockSort } from "../../../../cod-shared/inventory/list-view";

/** What the stock page shows; kept in its address, so an alert can open it on one product and coming back finds it as it was left. */
export interface StockView {
  level: "all" | StockLevel;
  search: string;
  sort: StockSort;
  direction: "asc" | "desc";
}

export const WHOLE_STOCK: StockView = { level: "all", search: "", sort: "inventory", direction: "asc" };

/** The orders a phone offers, where there is no table header to press. */
export const STOCK_ORDERS = ["inventory_asc", "inventory_desc", "name_asc", "updated_desc"] as const;

const ORDER_PATTERN = new RegExp(`^(${STOCK_SORTS.join("|")})_(asc|desc)$`);

export const orderOf = ({ sort, direction }: StockView) => `${sort}_${direction}`;

export function withOrder(view: StockView, order: string): StockView {
  const [, sort, direction] = ORDER_PATTERN.exec(order) ?? [];
  return sort ? { ...view, sort: sort as StockSort, direction: direction as StockView["direction"] } : view;
}

export function stockViewFrom(address: string): StockView {
  const url = new URLSearchParams(address);
  return withOrder({ ...WHOLE_STOCK, search: url.get("search") ?? "", level: STOCK_LEVELS.find((level) => level === url.get("level")) ?? "all" }, url.get("order") ?? "");
}

/** The address of a view: what is as usual is left out. */
export function stockViewSearch(view: StockView): string {
  const url = new URLSearchParams();
  if (view.level !== "all") url.set("level", view.level);
  if (view.search.trim()) url.set("search", view.search.trim());
  if (orderOf(view) !== orderOf(WHOLE_STOCK)) url.set("order", orderOf(view));
  const query = url.toString();
  return query && `?${query}`;
}

/** Pressing a column: what matters first in it (the least left, A to Z, the latest change), then the other way. */
export function pressColumn(view: StockView, column: StockSort): StockView {
  if (view.sort === column) return { ...view, direction: view.direction === "asc" ? "desc" : "asc" };
  return { ...view, sort: column, direction: column === "updated" ? "desc" : "asc" };
}
