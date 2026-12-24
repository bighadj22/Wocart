/** The arithmetic and the words of the examples, with no store behind them. */
import { describe, expect, it } from "vitest";
import { EMPTY, MAX_ENTRIES, settled, withEntries } from "../../../wocart-extension/examples/loyalty/src/account";
import type { Entry } from "../../../wocart-extension/examples/loyalty/src/passport";
import { stateOf } from "../../../wocart-extension/examples/sheets-orders/src/lines";

const T = "2026-12-23T07:02:00.000Z";
type Order = Parameters<typeof settled>[1];
type Shipment = NonNullable<Parameters<typeof settled>[2]>;
const parcel = (dates: Partial<Shipment> = {}) => ({ cancelledAt: null, outForDeliveryAt: null, deliveredAt: null, returnStartedAt: null, returnedAt: null, ...dates }) as Shipment;

describe("a customer's points", () => {
  const order = { id: "o1", number: "ORD-O1", lines: [{ quantity: 2, returnedQuantity: 0, total: { amount: "5000.00" } }] } as unknown as Order;

  it("wait for the delivery, not for the parcel to leave", () => {
    expect(settled(EMPTY, order, null, 100, T)).toBeNull();
    expect(settled(EMPTY, order, parcel({ outForDeliveryAt: T }), 100, T)).toBeNull();
    expect(settled(EMPTY, order, parcel({ deliveredAt: T }), 100, T)).toMatchObject({ points: 50 });
  });

  it("stay the same when the oldest entries are folded together", () => {
    const all = Array.from({ length: MAX_ENTRIES + 2 }, (_, index): Entry => ({ id: `gift-${index}`, kind: "given", points: index + 1, at: T }));
    const account = withEntries({ ...EMPTY, earlier: 10 }, all);
    expect(account.entries).toHaveLength(MAX_ENTRIES);
    expect(account.entries[0]!.id).toBe("gift-2");
    expect(account).toMatchObject({ earlier: 13, points: 10 + ((MAX_ENTRIES + 2) * (MAX_ENTRIES + 3)) / 2 });
  });
});

describe("an order's state in the sheet", () => {
  const ready = { status: "ready" } as const;

  it("is the order's own until a parcel leaves, and again when the parcel is cancelled", () => {
    expect(stateOf(ready, null)).toBe("ready");
    expect(stateOf(ready, parcel({ cancelledAt: T }))).toBe("ready");
  });

  it("follows the parcel to its end", () => {
    expect(stateOf(ready, parcel())).toBe("shipped");
    expect(stateOf(ready, parcel({ outForDeliveryAt: T }))).toBe("out");
    expect(stateOf(ready, parcel({ outForDeliveryAt: T, returnStartedAt: T }))).toBe("returning");
    expect(stateOf(ready, parcel({ outForDeliveryAt: T, returnStartedAt: T, returnedAt: T }))).toBe("returned");
    expect(stateOf(ready, parcel({ outForDeliveryAt: T, returnStartedAt: T, deliveredAt: T }))).toBe("delivered");
  });
});
