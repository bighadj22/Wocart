/** Migration 0105 on real D1: every order kept is cash on delivery with nothing paid online, the server before it keeps writing, and coupon uses count the orders waiting for a payment. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
const T = "2026-12-23T10:00:00.000Z";
const all = async (sql: string) => (await d1.raw.prepare(sql).all<Record<string, unknown>>()).results;
const run = (sql: string) => d1.raw.prepare(sql).run();
const plan = async (sql: string) => (await all(`EXPLAIN QUERY PLAN ${sql}`)).map((row) => row.detail).join(" | ");
const TABLES = ["orders", "abandoned_orders", "stores", "coupons"] as const;

const coupon = (id: string, limit: number | null, once = 0) =>
  `INSERT INTO coupons (id, code, kind, value, usage_limit, once_per_customer, created_at, updated_at) VALUES ('${id}', '${id.toUpperCase()}', 'percentage', 10, ${limit ?? "NULL"}, ${once}, '${T}', '${T}')`;
const order = (id: string, couponId: string | null, extra: Record<string, unknown> = {}) => {
  const row = { id, order_number: `N-${id}`, customer_id: "c1", customer_name: "Amel", phone: "0551234567", price: 1000, delivery_fee: 500, cod_amount: 1500, status: "new", coupon_id: couponId, created_at: T, updated_at: T, ...extra };
  return `INSERT INTO orders (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map((v) => (v === null ? "NULL" : typeof v === "number" ? v : `'${v}'`)).join(", ")})`;
};
const pending = (id: string, phone: string, couponId: string | null, state = "waiting") =>
  `INSERT INTO pending_orders (id, order_number, phone, provider, total, coupon_id, submission_json, state, ends_at, created_at, updated_at) VALUES ('${id}', 'N-${id}', '${phone}', 'chargily', 1500, ${couponId ? `'${couponId}'` : "NULL"}, '{}', '${state}', '${T}', '${T}', '${T}')`;
const payment = (id: string, state: string, extra = "") =>
  `INSERT INTO payments (id, order_id, provider, live, state, amount_minor, currency${extra && ", " + extra.split("=")[0]}, created_at, updated_at) VALUES ('${id}', 'o', 'chargily', 0, '${state}', 150000, 'DZD'${extra && ", " + extra.split("=")[1]}, '${T}', '${T}')`;

const before: Record<string, Array<Record<string, unknown>>> = {};

beforeAll(async () => {
  d1 = await createTestD1({ before: "0105_online_payments.sql" });
  await run(`INSERT INTO stores (id, name, created_at, updated_at) VALUES ('s1', 'Store', '${T}', '${T}')`);
  await run(`INSERT INTO customers (id, name, phone, wilaya, created_at) VALUES ('c1', 'Amel', '0551234567', 'Alger', '${T}')`);
  await run(coupon("two", 2));
  await run(order("kept", "two"));
  await run(`INSERT INTO abandoned_orders (id, session_id, customer_name, phone, status, created_at, updated_at) VALUES ('a1', 's-a1', 'Amel', '0551234567', 'abandoned', '${T}', '${T}')`);
  for (const table of TABLES) before[table] = await all(`SELECT * FROM ${table} ORDER BY id`);
  await d1.applyRemaining();
}, 120_000);
afterAll(async () => d1?.dispose());

describe("migration 0105", () => {
  it("keeps every row and value, and reads what was there as cash on delivery", async () => {
    const added = {
      orders: { payment_method: "cod", paid_online: 0, refunded_online: 0, payment_test: 0 },
      abandoned_orders: { payment_method: null },
      stores: { confirm_paid_orders: 1, cash_on_delivery: 1 },
      coupons: {},
    };
    for (const table of TABLES) expect(await all(`SELECT * FROM ${table} ORDER BY id`)).toEqual(before[table]!.map((row) => ({ ...row, ...added[table] })));
  });

  it("counts an order waiting for its payment as a use of its coupon", async () => {
    await run(pending("p1", "0550000001", "two"));
    await expect(run(order("third", "two"))).rejects.toThrow(/COUPON_USED_UP/);
    await expect(run(pending("p2", "0550000002", "two"))).rejects.toThrow(/COUPON_USED_UP/);
    await run("UPDATE pending_orders SET state = 'ended' WHERE id = 'p1'");
    await run(order("third", "two"));
    await expect(run(order("fourth", "two"))).rejects.toThrow(/COUPON_USED_UP/);
  });

  it("does not count an order against itself when it is placed", async () => {
    await run(coupon("one", 1));
    await run(pending("p3", "0550000003", "one"));
    await run(order("p3", "one"));
    expect(await all("SELECT coupon_id FROM orders WHERE id = 'p3'")).toEqual([{ coupon_id: "one" }]);
  });

  it("always lets a paid order in, and still refuses the others", async () => {
    await run(coupon("single", 1, 1));
    await run(order("first", "single"));
    await run(order("paid", "single", { payment_method: "chargily", paid_online: 1500, cod_amount: 0 }));
    await expect(run(order("again", "single"))).rejects.toThrow(/COUPON_(USED_UP|ALREADY_USED)/);
    await run("UPDATE coupons SET usage_limit = NULL WHERE id = 'single'");
    await expect(run(order("again", "single"))).rejects.toThrow(/COUPON_ALREADY_USED/);
  });

  it("holds one waiting order per phone", async () => {
    await run(pending("w1", "0550000009", null));
    await expect(run(pending("w2", "0550000009", null))).rejects.toThrow(/UNIQUE constraint failed/);
    await run("UPDATE pending_orders SET state = 'ended' WHERE id = 'w1'");
    await run(pending("w2", "0550000009", null));
  });

  it("refuses a payment that says it is paid with no date, or refunds what was never received", async () => {
    await expect(run(payment("x1", "paid"))).rejects.toThrow(/CHECK constraint failed/);
    await expect(run(payment("x2", "waiting", `paid_at='${T}'`))).rejects.toThrow(/CHECK constraint failed/);
    await expect(run(payment("x3", "waiting", "refunded_minor=100"))).rejects.toThrow(/CHECK constraint failed/);
    await run(payment("ok", "paid", `paid_at='${T}'`));
    await expect(run("UPDATE payments SET refunded_minor = 150001 WHERE id = 'ok'")).rejects.toThrow(/CHECK constraint failed/);
    await run("UPDATE payments SET refunded_minor = 150000 WHERE id = 'ok'");
  });

  it("takes a provider's reference once", async () => {
    await run(payment("r1", "waiting", "reference='ref'"));
    await expect(run(payment("r2", "waiting", "reference='ref'"))).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it("finds what is due, an order's payments and the paid orders through their indexes", async () => {
    expect(await plan(`SELECT id FROM pending_orders WHERE state = 'waiting' AND ends_at <= '${T}' ORDER BY ends_at LIMIT 20`)).toContain("pending_orders_due");
    expect(await plan("SELECT * FROM payments WHERE order_id = 'o' ORDER BY created_at")).toContain("payments_order");
    expect(await plan("SELECT id FROM payments WHERE state IN ('creating', 'waiting') ORDER BY checked_at LIMIT 20")).toContain("payments_open");
    expect(await plan("SELECT count(*) FROM pending_orders WHERE coupon_id = 'two' AND state = 'waiting'")).toContain("pending_orders_coupon");
    expect(await plan(`SELECT * FROM payments WHERE state = 'paid' AND payer_json IS NULL AND paid_at > '${T}' ORDER BY paid_at LIMIT 5`)).toMatch(/SEARCH payments USING INDEX payments_payer_unread \(paid_at>\?\)$/);
    expect(await plan("SELECT id FROM orders WHERE payment_method <> 'cod' ORDER BY created_at DESC LIMIT 20")).toContain("orders_paid_online");
  });
});
