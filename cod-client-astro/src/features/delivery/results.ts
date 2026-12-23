import { everyDay } from "@/lib/graphs";
import { COMPARED_FROM_PARCELS, deliveredRateOf, RESULT_WINDOWS, type ResultWindow } from "../../../../cod-shared/orders/delivery-record";
import type { DeliveryDay, DeliveryDays, DeliveryOutcome, DeliveryResult, DeliveryResults } from "../../../../cod-shared/queries/delivery-results";

export { COMPARED_FROM_PARCELS, RESULT_WINDOWS, type DeliveryDay, type DeliveryDays, type DeliveryResult, type DeliveryResults, type ResultWindow };

/** An order can have no wilaya: its parcels are one more place to compare. */
const NO_WILAYA = "none";

export const carrierKey = ({ kind, carrierId }: DeliveryResult) => `${kind}:${carrierId}`;
export const wilayaKey = ({ wilayaId }: Pick<DeliveryResult, "wilayaId">) => (wilayaId === null ? NO_WILAYA : String(wilayaId));

/** What the page shows; kept in its address. An empty carrier or wilaya is every one of them. */
export interface ResultsView {
  days: ResultWindow;
  carrier: string;
  wilaya: string;
}

export const ALL_RESULTS: ResultsView = { days: 90, carrier: "", wilaya: "" };

export function resultsViewFrom(address: string): ResultsView {
  const url = new URLSearchParams(address);
  return { days: RESULT_WINDOWS.find((days) => String(days) === url.get("days")) ?? ALL_RESULTS.days, carrier: url.get("carrier") ?? "", wilaya: url.get("wilaya") ?? "" };
}

/** The address of a view: what is as usual is left out. */
export function resultsViewSearch({ days, carrier, wilaya }: ResultsView): string {
  const url = new URLSearchParams();
  if (days !== ALL_RESULTS.days) url.set("days", String(days));
  if (carrier) url.set("carrier", carrier);
  if (wilaya) url.set("wilaya", wilaya);
  const query = url.toString();
  return query && `?${query}`;
}

/** The view, without a carrier or a wilaya nothing was sent with in these days. */
export function viewWithin(view: ResultsView, results: readonly DeliveryResult[]): ResultsView {
  return {
    ...view,
    carrier: results.some((result) => carrierKey(result) === view.carrier) ? view.carrier : "",
    wilaya: results.some((result) => wilayaKey(result) === view.wilaya) ? view.wilaya : "",
  };
}

export const ofCarrier = (results: readonly DeliveryResult[], carrier: string) => (carrier ? results.filter((result) => carrierKey(result) === carrier) : results);
export const ofWilaya = (results: readonly DeliveryResult[], wilaya: string) => (wilaya ? results.filter((result) => wilayaKey(result) === wilaya) : results);

export interface ResultSums {
  sent: number;
  delivered: number;
  returned: number;
  onTheWay: number;
  /** Null while nothing was delivered. */
  averageDays: number | null;
}

export function sumsOf(results: readonly DeliveryOutcome[]): ResultSums {
  const sum = (part: (result: DeliveryOutcome) => number) => results.reduce((total, result) => total + part(result), 0);
  const [delivered, returned, onTheWay] = [sum((result) => result.delivered), sum((result) => result.returned), sum((result) => result.onTheWay)];
  return { sent: delivered + returned + onTheWay, delivered, returned, onTheWay, averageDays: delivered === 0 ? null : sum((result) => result.daysToDeliver) / delivered };
}

export interface ResultRow extends ResultSums {
  key: string;
  name: string;
  /** Null while too few parcels ended to compare it. */
  rate: number | null;
}

/** One row for each carrier or wilaya, whatever `keyOf` tells apart. */
export function rowsOf(results: readonly DeliveryResult[], keyOf: (result: DeliveryResult) => string, nameOf: (result: DeliveryResult) => string): ResultRow[] {
  const groups = new Map<string, DeliveryResult[]>();
  for (const result of results) groups.set(keyOf(result), [...(groups.get(keyOf(result)) ?? []), result]);
  return [...groups].map(([key, own]) => {
    const sums = sumsOf(own);
    return { key, name: nameOf(own[0]!), ...sums, rate: deliveredRateOf(sums, COMPARED_FROM_PARCELS) };
  });
}

export type ResultSort = (typeof RESULT_SORTS)[number];
export interface ResultOrder {
  sort: ResultSort;
  direction: "asc" | "desc";
}

/** What the rows can be ordered by, as a phone offers them. */
export const RESULT_SORTS = ["sent", "rate", "averageDays", "name"] as const;

/** A column as it is first pressed: what a merchant looks for in it, so A to Z, the most, the best, the fastest. */
export const orderedBy = (sort: ResultSort): ResultOrder => ({ sort, direction: sort === "name" || sort === "averageDays" ? "asc" : "desc" });

/** Pressing a column, then pressing it again for the other way. */
export function pressResultColumn(order: ResultOrder, sort: ResultSort): ResultOrder {
  return order.sort === sort ? { sort, direction: order.direction === "asc" ? "desc" : "asc" } : orderedBy(sort);
}

/** The rows in order; one with nothing to compare yet is last both ways, and the larger first among equals. */
export function sortRows(rows: readonly ResultRow[], { sort, direction }: ResultOrder, locale: string): ResultRow[] {
  const sign = direction === "asc" ? 1 : -1;
  const compare = (a: ResultRow, b: ResultRow) => {
    if (sort === "name") return sign * a.name.localeCompare(b.name, locale);
    const [left, right] = [a[sort], b[sort]];
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return sign * (left - right);
  };
  return [...rows].sort((a, b) => compare(a, b) || b.sent - a.sent || a.name.localeCompare(b.name, locale));
}

/** Every day of the window, a day nothing was sent on too. */
export const everyResultDay = (sent: DeliveryDays): DeliveryDay[] => everyDay(sent, (date) => ({ date, delivered: 0, returned: 0, onTheWay: 0, daysToDeliver: 0 }));
