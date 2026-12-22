import { CUSTOMER_SORTS, type CustomerSort } from "../../../../cod-shared/customers/sorts";
import type { Customer } from "./types";

/** What narrows the customer list and orders it; kept in the page's address, so coming back to the list finds it as it was left. */
export interface CustomerView {
  search: string;
  wilaya: string;
  group: string;
  tag: string;
  risky: "" | "true";
  sort: CustomerSort;
  direction: "asc" | "desc";
}

export const EVERY_CUSTOMER: CustomerView = { search: "", wilaya: "", group: "", tag: "", risky: "", sort: "created", direction: "desc" };

/** The orders a phone offers, where there is no table header to press. */
export const CUSTOMER_ORDERS = ["created_desc", "created_asc", "orders_desc", "spent_desc", "name_asc"] as const;

const ORDER_PATTERN = new RegExp(`^(${CUSTOMER_SORTS.join("|")})_(asc|desc)$`);

export const orderOf = ({ sort, direction }: CustomerView) => `${sort}_${direction}`;

export function withOrder(view: CustomerView, order: string): CustomerView {
  const [, sort, direction] = ORDER_PATTERN.exec(order) ?? [];
  return sort ? { ...view, sort: sort as CustomerSort, direction: direction as CustomerView["direction"] } : view;
}

export function customerViewFrom(search: string): CustomerView {
  const url = new URLSearchParams(search);
  const read = (key: string) => url.get(key) ?? "";
  return withOrder(
    {
      ...EVERY_CUSTOMER,
      search: read("search"),
      wilaya: /^\d+$/.test(read("wilaya")) ? read("wilaya") : "",
      group: read("group"),
      tag: read("tag"),
      risky: read("risky") === "true" ? "true" : "",
    },
    read("order"),
  );
}

/** The address of a view: what is as usual is left out. */
export function customerViewSearch(view: CustomerView): string {
  const url = new URLSearchParams();
  for (const key of ["search", "wilaya", "group", "tag", "risky"] as const) if (view[key].trim()) url.set(key, view[key].trim());
  if (orderOf(view) !== orderOf(EVERY_CUSTOMER)) url.set("order", orderOf(view));
  const query = url.toString();
  return query ? `?${query}` : "";
}

/** Whether a view leaves some customers out. */
export const isNarrowed = ({ search, wilaya, group, tag, risky }: CustomerView) => [search.trim(), wilaya, group, tag, risky].some(Boolean);

/** Pressing a column: its natural order first (A to Z, or the most first), then the other way, then back to the newest customers. */
export function pressColumn(view: CustomerView, column: CustomerSort): CustomerView {
  const natural = column === "name" ? "asc" : "desc";
  if (view.sort !== column) return { ...view, sort: column, direction: natural };
  if (view.direction === natural) return { ...view, direction: natural === "asc" ? "desc" : "asc" };
  return { ...view, sort: EVERY_CUSTOMER.sort, direction: EVERY_CUSTOMER.direction };
}

export type CustomerRoute =
  | { kind: "list" }
  | { kind: "new" }
  | { kind: "detail"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "unknown" };

export function customerCanDelete(customer: Pick<Customer, "totalOrders">) {
  return customer.totalOrders === 0;
}

export function parseCustomerRoute(pathname: string): CustomerRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/customers") return { kind: "list" };
  if (path === "/customers/new") return { kind: "new" };
  const match = path.match(/^\/customers\/([^/]+)(\/edit)?$/);
  if (!match) return { kind: "unknown" };
  try {
    const id = decodeURIComponent(match[1]);
    if (!id || id === "new") return { kind: "unknown" };
    return match[2] ? { kind: "edit", id } : { kind: "detail", id };
  } catch {
    return { kind: "unknown" };
  }
}

export function customerErrorMessage(cause: unknown, t: (key: string) => string) {
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  if (code === "DUPLICATE_PHONE") return t("error_duplicate_phone");
  if (code === "CUSTOMER_HAS_ORDERS") return t("error_cannot_delete_with_orders");
  if (code === "CUSTOMER_NOT_FOUND") return t("error_not_found");
  return t("error_generic");
}
