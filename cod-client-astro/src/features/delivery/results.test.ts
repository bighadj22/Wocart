import { describe, expect, it } from "vitest";
import { ALL_RESULTS, carrierKey, ofCarrier, ofWilaya, orderedBy, pressResultColumn, resultsViewFrom, resultsViewSearch, rowsOf, sortRows, sumsOf, viewWithin, wilayaKey, type DeliveryResult, type ResultRow } from "./results";

const result = (carrierId: string, wilayaId: number | null, delivered: number, returned: number, more: Partial<DeliveryResult> = {}): DeliveryResult => ({ kind: "carrier", carrierId, carrierName: carrierId.toUpperCase(), wilayaId, delivered, returned, onTheWay: 0, daysToDeliver: delivered * 2, ...more });
const RESULTS = [result("zr", 16, 8, 2, { onTheWay: 3 }), result("yal", 16, 3, 1), result("yal", 31, 9, 0, { daysToDeliver: 9 }), result("zr", 31, 1, 4), result("zr", null, 0, 1), result("zr", 16, 2, 0, { kind: "driver", carrierName: "Ali" })];

describe("the view in the address", () => {
  it("reads and writes the days, the carrier and the wilaya, and leaves out what is as usual", () => {
    expect(resultsViewFrom("")).toEqual({ days: 90, carrier: "", wilaya: "" });
    expect(resultsViewSearch(ALL_RESULTS)).toBe("");
    const view = { days: 30, carrier: "carrier:zr", wilaya: "16" } as const;
    expect(resultsViewSearch(view)).toBe("?days=30&carrier=carrier%3Azr&wilaya=16");
    expect(resultsViewFrom(resultsViewSearch(view))).toEqual(view);
    expect(resultsViewSearch({ ...ALL_RESULTS, wilaya: "none" })).toBe("?wilaya=none");
    expect(resultsViewFrom("?days=180").days).toBe(180);
    for (const days of ["7", "", "x", "090"]) expect(resultsViewFrom(`?days=${days}`).days).toBe(90);
  });

  it("drops a carrier or a wilaya nothing was sent with, each on its own", () => {
    expect(viewWithin({ days: 30, carrier: "carrier:gone", wilaya: "31" }, RESULTS)).toEqual({ days: 30, carrier: "", wilaya: "31" });
    expect(viewWithin({ days: 90, carrier: "driver:zr", wilaya: "9" }, RESULTS)).toEqual({ days: 90, carrier: "driver:zr", wilaya: "" });
    expect(viewWithin({ days: 90, carrier: "carrier:zr", wilaya: "none" }, RESULTS).wilaya).toBe("none");
  });
});

describe("narrowing", () => {
  it("keeps one carrier's or one wilaya's parcels, or every one", () => {
    expect(ofCarrier(RESULTS, "")).toHaveLength(6);
    expect(ofWilaya(RESULTS, "")).toHaveLength(6);
    expect(ofCarrier(RESULTS, "driver:zr").map((one) => one.carrierName)).toEqual(["Ali"]);
    expect(ofCarrier(RESULTS, "carrier:zr")).toHaveLength(3);
    expect(ofWilaya(RESULTS, "31").map((one) => one.carrierId)).toEqual(["yal", "zr"]);
    expect(ofWilaya(RESULTS, "none").map((one) => one.returned)).toEqual([1]);
  });
});

describe("the numbers", () => {
  it("adds up what was sent, and averages the days over the delivered parcels", () => {
    expect(sumsOf(RESULTS)).toEqual({ sent: 34, delivered: 23, returned: 8, onTheWay: 3, averageDays: 37 / 23 });
    expect(sumsOf([])).toEqual({ sent: 0, delivered: 0, returned: 0, onTheWay: 0, averageDays: null });
    expect(sumsOf([result("zr", 1, 0, 2)]).averageDays).toBeNull();
  });

  it("makes one row a carrier or a wilaya, with a rate once five parcels ended", () => {
    const carriers = rowsOf(RESULTS, carrierKey, (one) => one.carrierName);
    expect(carriers.map(({ key, name, sent, rate }) => [key, name, sent, rate])).toEqual([["carrier:zr", "ZR", 19, 56], ["carrier:yal", "YAL", 13, 92], ["driver:zr", "Ali", 2, null]]);
    const places = rowsOf(RESULTS, wilayaKey, (one) => `w${one.wilayaId}`);
    expect(places.map(({ key, sent, rate }) => [key, sent, rate])).toEqual([["16", 19, 81], ["31", 14, 71], ["none", 1, null]]);
    expect(rowsOf([result("a", 1, 4, 1)], carrierKey, () => "").map((row) => row.rate)).toEqual([80]);
    expect(rowsOf([result("a", 1, 4, 0, { onTheWay: 5 })], carrierKey, () => "").map((row) => row.rate)).toEqual([null]);
  });
});

describe("the order", () => {
  const row = (name: string, sent: number, rate: number | null, averageDays: number | null): ResultRow => ({ key: name, name, sent, rate, averageDays, delivered: 0, returned: 0, onTheWay: 0 });
  const rows = [row("Oran", 5, null, null), row("Blida", 9, 80, 2), row("Béjaïa", 9, 80, 3), row("Alger", 20, 60, 4), row("Batna", 8, null, 1)];
  const names = (order: Parameters<typeof sortRows>[1]) => sortRows(rows, order, "fr").map((one) => one.name);

  it("starts each column with what matters first in it, and turns it when pressed again", () => {
    expect((["name", "sent", "rate", "averageDays"] as const).map((sort) => orderedBy(sort).direction)).toEqual(["asc", "desc", "desc", "asc"]);
    expect(pressResultColumn(orderedBy("sent"), "sent")).toEqual({ sort: "sent", direction: "asc" });
    expect(pressResultColumn({ sort: "sent", direction: "asc" }, "sent")).toEqual({ sort: "sent", direction: "desc" });
    expect(pressResultColumn({ sort: "sent", direction: "asc" }, "rate")).toEqual({ sort: "rate", direction: "desc" });
  });

  it("puts a row with nothing to compare last both ways, and the larger first among equals", () => {
    expect(names({ sort: "rate", direction: "desc" })).toEqual(["Béjaïa", "Blida", "Alger", "Batna", "Oran"]);
    expect(names({ sort: "rate", direction: "asc" })).toEqual(["Alger", "Béjaïa", "Blida", "Batna", "Oran"]);
    expect(names({ sort: "averageDays", direction: "asc" })).toEqual(["Batna", "Blida", "Béjaïa", "Alger", "Oran"]);
    expect(names({ sort: "averageDays", direction: "desc" })).toEqual(["Alger", "Béjaïa", "Blida", "Batna", "Oran"]);
    expect(names({ sort: "sent", direction: "desc" })).toEqual(["Alger", "Béjaïa", "Blida", "Batna", "Oran"]);
    expect(names({ sort: "sent", direction: "asc" })).toEqual(["Oran", "Batna", "Béjaïa", "Blida", "Alger"]);
  });

  it("sorts names as the reader's language does, and leaves the rows it was given alone", () => {
    expect(names({ sort: "name", direction: "asc" })).toEqual(["Alger", "Batna", "Béjaïa", "Blida", "Oran"]);
    expect(names({ sort: "name", direction: "desc" })).toEqual(["Oran", "Blida", "Béjaïa", "Batna", "Alger"]);
    expect(rows.map((one) => one.name)).toEqual(["Oran", "Blida", "Béjaïa", "Alger", "Batna"]);
  });
});
