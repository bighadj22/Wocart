/**
 * Migration 0097 on real D1: an index of each commune's orders by when they
 * were placed, so an order's page reads how deliveries to its commune went
 * through that commune's recent orders instead of scanning every order.
 * Nothing is written: the rows before are the rows after.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
const T = "2026-12-01T10:00:00.000Z";
const all = async <R = Record<string, unknown>>(sql: string) => (await d1.raw.prepare(sql).all<R>()).results;
const plan = async (sql: string) => (await all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)).map((row) => row.detail).join(" | ");
let before: Array<Record<string, unknown>>;

beforeAll(async () => {
  d1 = await createTestD1({ before: "0097_orders_commune_index.sql" });
  await d1.raw.batch(
    [
      "INSERT INTO customers (id, name, phone, wilaya, created_at) VALUES ('c1', 'Karim', '0551234567', 'Alger', ?1)",
      "INSERT INTO orders (id, order_number, customer_id, customer_name, phone, wilaya_id, commune_id, address, price, status, created_at, updated_at) VALUES ('o1', 'ORD-1', 'c1', 'Karim', '0551234567', 16, (SELECT id FROM communes WHERE wilaya_id = 16 LIMIT 1), 'Rue', 1500, 'ready', ?1, ?1)",
      "INSERT INTO orders (id, order_number, customer_id, customer_name, phone, address, price, status, created_at, updated_at) VALUES ('o2', 'ORD-2', 'c1', 'Karim', '0551234567', 'Rue', 900, 'new', ?1, ?1)",
    ].map((sql) => d1.raw.prepare(sql).bind(T)),
  );
  before = await all("select * from orders order by id");
  await d1.applyRemaining();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("migration 0097", () => {
  it("keeps every order as it was", async () => {
    expect((await all("select * from orders order by id")).map((row) => Object.fromEntries(Object.keys(before[0]!).map((column) => [column, row[column]])))).toEqual(before);
  });

  it("reads a commune's recent orders and their parcels through that commune's rows only", async () => {
    const read = await plan(
      "SELECT count(*) FROM orders LEFT JOIN shipments ON shipments.order_id = orders.id WHERE orders.commune_id = 'c-16-001' AND orders.created_at >= '2026-06-01' GROUP BY orders.status",
    );
    expect(read).toContain("SEARCH orders USING INDEX orders_commune_created (commune_id=? AND created_at>?)");
    expect(read).not.toMatch(/SCAN orders\b/);
    expect(read).toMatch(/SEARCH shipments USING (COVERING )?INDEX/);
  });
});
