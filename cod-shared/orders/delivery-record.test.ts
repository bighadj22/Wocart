import { describe, expect, it } from "vitest";
import { deliveredRateOf, deliveryRecordOf, isRiskyRecord, returnedRateOf } from "./delivery-record";
import { ORDER_STAGES } from "./stage";

describe("deliveryRecordOf", () => {
  it("counts every order, delivered ones as delivered and parcels coming back or back as returned", () => {
    expect(
      deliveryRecordOf([
        { stage: "delivered", count: 3 },
        { stage: "returned", count: 1 },
        { stage: "returning", count: 1 },
        { stage: "in_transit", count: 2 },
        { stage: "cancelled", count: 4 },
        { stage: "delivery_cancelled", count: 1 },
      ]),
    ).toEqual({ orders: 12, delivered: 3, returned: 2 });
  });

  it("an order at any other stage counts as neither", () => {
    for (const stage of ORDER_STAGES.filter((s) => !["delivered", "returned", "returning"].includes(s))) {
      expect(deliveryRecordOf([{ stage, count: 1 }])).toEqual({ orders: 1, delivered: 0, returned: 0 });
    }
  });

  it("reads counts D1 answers as text", () => {
    expect(deliveryRecordOf([{ stage: "delivered", count: "2" as unknown as number }])).toEqual({ orders: 2, delivered: 2, returned: 0 });
  });
});

describe("delivered and returned rates", () => {
  it("are shares of the finished parcels, in whole percent, adding up to 100", () => {
    expect(deliveredRateOf({ delivered: 7, returned: 1 })).toBe(88);
    expect(returnedRateOf({ delivered: 7, returned: 1 })).toBe(12);
    expect(deliveredRateOf({ delivered: 0, returned: 3 })).toBe(0);
    expect(returnedRateOf({ delivered: 2, returned: 0 })).toBe(0);
  });

  it("say nothing before a parcel finished, or below the minimum asked", () => {
    expect(deliveredRateOf({ delivered: 0, returned: 0 })).toBeNull();
    expect(returnedRateOf({ delivered: 0, returned: 0 })).toBeNull();
    expect(deliveredRateOf({ delivered: 3, returned: 1 }, 5)).toBeNull();
    expect(deliveredRateOf({ delivered: 4, returned: 1 }, 5)).toBe(80);
  });
});

describe("isRiskyRecord", () => {
  it.each([
    [0, 0, false],
    [0, 1, false],
    [1, 1, false],
    [0, 2, true],
    [2, 2, true],
    [3, 2, false],
    [9, 9, true],
    [10, 9, false],
  ])("%i delivered and %i returned: %s", (delivered, returned, risky) => {
    expect(isRiskyRecord({ delivered, returned })).toBe(risky);
  });
});
