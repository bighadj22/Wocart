/**
 * Slice 7 — count+rows in one round trip: mock-queue coverage.
 *
 * Call shape post-Slice 7 (queue order = batch statement order):
 *   • getStockHistory          → [a(movements), count]
 *
 * WHERE/ordering/pagination semantics verified against real D1 in
 * list-count-e2e.test.ts.
 */

import { describe, it, expect } from "vitest";
import { makeMockDb, f, a, NOW } from "@/test-utils/mock-db";
import { getStockHistory } from "../../../../cod-shared/queries/stock";

function movementRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "mv_1",
    product_id: "prod_1",
    variant_id: null,
    type: "PURCHASE",
    delta: 10,
    qty_before: 0,
    qty_after: 10,
    reason: "initial",
    reference: null,
    created_by: "user_1",
    created_by_name: "Admin",
    created_at: NOW,
    ...overrides,
  };
}

describe("getStockHistory", () => {
  it("returns page and total from one batch", async () => {
    const db = makeMockDb([
      a([movementRow({ id: "mv_1" }), movementRow({ id: "mv_2" })]),
      f({ count: 9 }),
    ]);

    const result = await getStockHistory(db, "prod_1", { limit: 2, offset: 4 });

    expect(result.movements).toHaveLength(2);
    expect(result.movements[0]).toMatchObject({ id: "mv_1", type: "PURCHASE", delta: 10 });
    expect(result.total).toBe(9);
  });

  it("maps an empty page with total 0", async () => {
    const db = makeMockDb([a([]), f({ count: 0 })]);

    const result = await getStockHistory(db, "prod_1", { limit: 20, offset: 0 });

    expect(result.movements).toEqual([]);
    expect(result.total).toBe(0);
  });
});
