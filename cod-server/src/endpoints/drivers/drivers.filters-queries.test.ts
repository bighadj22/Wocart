/**
 * getAllDrivers: the wilaya filter and both counts are one query.
 */

import { describe, it, expect } from "vitest";
import { makeMockDb, a } from "@/test-utils/mock-db";
import { getAllDrivers } from "../../../../cod-shared/queries/drivers";

function driverListRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "drv_1",
    first_name: "Ahmed",
    last_name: "Benali",
    phone: "0551234567",
    phone2: null,
    vehicle_type: "motorcycle",
    status: "available",
    total_delivered: 5,
    total_earnings: 1000,
    pending_cash: 100,
    total_paid: 0,
    notes: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("getAllDrivers — EXISTS wilaya filter", () => {
  it("wilaya filter and both counts are one query", async () => {
    const db = makeMockDb([a([driverListRow({ compensation_wilaya_count: 3, open_shipment_count: 1 })])]);

    const rows = await getAllDrivers(db, { wilayaId: 16 });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ compensationWilayaCount: 3, openShipmentCount: 1 });
  });

  it("empty wilaya coverage is an empty page (not an early return)", async () => {
    const db = makeMockDb([a([]), a([])]);

    const rows = await getAllDrivers(db, { wilayaId: 58 });

    expect(rows).toEqual([]);
  });

  it("unfiltered list still resolves compensation counts", async () => {
    const db = makeMockDb([
      a([
        driverListRow({ id: "drv_1", compensation_wilaya_count: 2, open_shipment_count: 0 }),
        driverListRow({ id: "drv_2", compensation_wilaya_count: 5, open_shipment_count: 0 }),
      ]),
    ]);

    const rows = await getAllDrivers(db);

    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === "drv_2")).toMatchObject({ compensationWilayaCount: 5 });
  });
});
