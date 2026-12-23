/** The arithmetic of points, with no store in it. */
import type { OrderSnapshot, ShipmentSnapshot } from "@wocart/extension";
import type { Account, Entry } from "./passport";

/** Entries kept in full; the oldest beyond them are added into `earlier`. */
export const MAX_ENTRIES = 500;
export const EMPTY: Account = { points: 0, entries: [], earlier: 0 };

export function withEntries(account: Account, all: readonly Entry[]): Account {
  const old = all.slice(0, Math.max(0, all.length - MAX_ENTRIES));
  const entries = all.slice(old.length);
  const earlier = account.earlier + old.reduce((sum, entry) => sum + entry.points, 0);
  return { entries, earlier, points: entries.reduce((sum, entry) => sum + entry.points, earlier) };
}

const centimes = (amount: string): number => Math.round(Number(amount) * 100);

/** The goods the customer kept, in centimes: net of the coupon, without what came back. */
export const keptGoods = (order: Pick<OrderSnapshot, "lines">): number =>
  order.lines.reduce((sum, line) => sum + (line.quantity > 0 ? Math.round((centimes(line.total.amount) * Math.max(0, line.quantity - line.returnedQuantity)) / line.quantity) : 0), 0);

/**
 * The account once this order counts for what it is worth now, or null when
 * nothing changes. It reads the order and its parcel as they stand, never the
 * event that announced them, so events that come twice or out of order end at
 * the same points. A delivered parcel stays delivered: what comes back later is
 * on the order's lines.
 */
export function settled(account: Account, order: OrderSnapshot, shipment: ShipmentSnapshot | null, dinarsPerPoint: number, at: string): Account | null {
  const before = account.entries.find((entry) => entry.id === order.id);
  const per = before?.per ?? dinarsPerPoint;
  const points = shipment?.deliveredAt ? Math.floor(keptGoods(order) / (per * 100)) : 0;
  if (points === (before?.points ?? 0)) return null;
  const entry: Entry = { id: order.id, kind: "order", points, at: before?.at ?? at, order: order.number, per };
  return withEntries(account, before ? account.entries.map((other) => (other === before ? entry : other)) : [...account.entries, entry]);
}
