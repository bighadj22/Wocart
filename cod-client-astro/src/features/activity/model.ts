import { isAppKey } from "../../../../cod-shared/apps/catalog";
import { ACTIVITY_AREAS, type ActivityArea, type ActivityEntityType } from "../../../../cod-shared/activity/actions";
import { addDays, nextStoreDay, storeDayOf, storeDayStart } from "../../../../cod-shared/time/store-day";
import type { ActivityLog, ActivityQuery } from "./types";

export const PERIODS = ["today", "yesterday", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];

/** What the log is narrowed to; "" narrows nothing. */
export interface ActivityView {
  search: string;
  who: string;
  area: ActivityArea | "";
  when: Period | "";
}

export const WHOLE_LOG: ActivityView = { search: "", who: "", area: "", when: "" };

const among = <T extends string>(known: readonly T[], value: string | null): T | undefined => known.find((one) => one === value);

export function activityViewFrom(address: string): ActivityView {
  const url = new URLSearchParams(address);
  return {
    search: url.get("search") ?? "",
    who: url.get("who") ?? "",
    area: among(ACTIVITY_AREAS, url.get("area")) ?? "",
    when: among(PERIODS, url.get("when")) ?? "",
  };
}

/** The address of a view: what narrows nothing is left out. */
export function activityViewSearch(view: ActivityView): string {
  const url = new URLSearchParams();
  for (const key of ["search", "who", "area", "when"] as const) {
    const value = view[key].trim();
    if (value) url.set(key, value);
  }
  const query = url.toString();
  return query && `?${query}`;
}

export const isNarrowed = (view: ActivityView) => activityViewSearch(view) !== "";

/** The instants a period covers, in whole store days up to `today`. */
export function periodOf(when: Period | "", today: string): Pick<ActivityQuery, "from" | "to"> {
  switch (when) {
    case "today":
      return { from: storeDayStart(today) };
    case "yesterday":
      return { from: storeDayStart(addDays(today, -1)), to: storeDayStart(today) };
    case "week":
      return { from: storeDayStart(addDays(today, -6)) };
    case "month":
      return { from: storeDayStart(addDays(today, -29)) };
    default:
      return {};
  }
}

/** What was done at once, by one member: the permissions of one save, the orders of one assignment. */
export interface ActivityEntry {
  id: string;
  logs: [ActivityLog, ...ActivityLog[]];
}

export interface ActivityDay {
  day: string;
  entries: ActivityEntry[];
}

/** The log as it is read: by store day, what was done at once as one entry. Rows come newest first. */
export function activityDays(logs: readonly ActivityLog[]): ActivityDay[] {
  const days: ActivityDay[] = [];
  let atOnce = "";
  let open = new Map<string, ActivityEntry>();
  for (const log of logs) {
    const day = storeDayOf(log.createdAt);
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] });
    const moment = `${log.createdAt} ${log.actorId}`;
    if (moment !== atOnce) {
      atOnce = moment;
      open = new Map();
    }
    const same = open.get(log.action);
    if (same) {
      same.logs.push(log);
      continue;
    }
    const entry: ActivityEntry = { id: log.id, logs: [log] };
    open.set(log.action, entry);
    days.at(-1)!.entries.push(entry);
  }
  return days;
}

/** How a store day is named beside `today`; null for an older one, named by its date. */
export function nearDay(day: string, today: string): "today" | "yesterday" | null {
  if (day === today) return "today";
  return nextStoreDay(day) === today ? "yesterday" : null;
}

/** The page of each thing that has one of its own. */
const PAGE_OF: Partial<Record<ActivityEntityType, (id: string) => string>> = {
  order: (id) => `/orders/${id}`,
  customer: (id) => `/customers/${id}`,
  customer_group: (id) => `/customer-groups/${id}`,
  customer_tag: (id) => `/customer-tags/${id}`,
  product: (id) => `/products/${id}`,
  stock: (id) => `/products/${id}`,
  product_group: (id) => `/product-groups/${id}/edit`,
  collection: (id) => `/collections?collection=${id}`,
  offer: (id) => `/offers/${id}`,
  coupon: (id) => `/coupons/${id}`,
  driver: (id) => `/delivery/drivers/${id}`,
  shipping_profile: (id) => `/delivery/shipping-profiles/${id}`,
  store_page: (id) => `/pages?page=${id}`,
  menu: (id) => `/navigation?menu=${id}`,
  landing_page: (id) => `/landing-pages/${id}/studio`,
  user: (id) => `/team/${id}`,
};

/** Where what was touched can be opened; null when it is gone or has no page. */
export function pageOf({ entityType, entityId, entityExists }: Pick<ActivityLog, "entityType" | "entityId" | "entityExists">): string | null {
  const id = encodeURIComponent(entityId);
  if (entityType === "app") return isAppKey(entityId) ? `/apps/${id}` : null;
  return (entityExists && PAGE_OF[entityType as ActivityEntityType]?.(id)) || null;
}
