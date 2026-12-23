/** Migration 0102 on real D1: every checkout keeps what it held, and only the ones known to have been abandoned get the moment they were. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
const all = async (sql: string) => (await d1.raw.prepare(sql).all<Record<string, unknown>>()).results;
const run = (sql: string) => d1.raw.prepare(sql).run();
const BEGAN = "2026-12-01T10:00:00.000Z";

const checkout = (id: string, status: string, orderId: string | null = null) =>
  `INSERT INTO abandoned_orders (id, session_id, customer_name, phone, status, converted_order_id, converted_order_number, recovery_attempts, created_at, updated_at)
   VALUES ('${id}', 's-${id}', 'Amel', '0551234567', '${status}', ${orderId ? `'${orderId}'` : "NULL"}, ${orderId ? `'N-${orderId}'` : "NULL"}, 2, '${BEGAN}', '2026-12-05T10:00:00.000Z')`;
const order = (id: string, at: string) =>
  `INSERT INTO orders (id, order_number, customer_id, customer_name, phone, price, delivery_type, delivery_fee, cod_amount, status, created_at, updated_at)
   VALUES ('${id}', 'N-${id}', 'c1', 'Amel', '0551234567', 1000, 'home', 0, 1000, 'new', '${at}', '${at}')`;

let before: Array<Record<string, unknown>>;

beforeAll(async () => {
  d1 = await createTestD1({ before: "0102_checkout_recovery.sql" });
  await run(`INSERT INTO customers (id, name, phone, wilaya, created_at) VALUES ('c1', 'Amel', '0551234567', 'Alger', '${BEGAN}')`);
  await run(order("at-once", "2026-12-01T10:04:00.000Z"));
  await run(order("just-under", "2026-12-01T10:29:00.000Z"));
  await run(order("just-over", "2026-12-01T10:31:00.000Z"));
  await run(order("deleted-since", "2026-12-01T10:03:00.000Z"));
  for (const [id, status, orderId] of [
    ["pending", "pending"],
    ["abandoned", "abandoned"],
    ["contacted", "contacted"],
    ["by-hand", "converted"],
    ["ordinary", "converted", "at-once"],
    ["nearly", "converted", "just-under"],
    ["came-back", "converted", "just-over"],
    ["order-gone", "converted", "deleted-since"],
  ] as const)
    await run(checkout(id, status, orderId ?? null));
  await run("DELETE FROM orders WHERE id = 'deleted-since'");
  before = await all("SELECT * FROM abandoned_orders ORDER BY id");
  await d1.applyRemaining();
}, 120_000);
afterAll(async () => d1?.dispose());

describe("migration 0102", () => {
  it("keeps every checkout and every value it held", async () => {
    const after = await all("SELECT * FROM abandoned_orders ORDER BY id");
    expect(after.map((row, i) => Object.fromEntries(Object.keys(before[i]!).map((key) => [key, row[key]])))).toEqual(before);
  });

  it("dates the ones known to have been abandoned, and leaves ordinary orders and unknown ones out", async () => {
    const dated = await all("SELECT id, abandoned_at FROM abandoned_orders WHERE abandoned_at IS NOT NULL ORDER BY id");
    expect(dated).toEqual(["abandoned", "by-hand", "came-back", "contacted"].map((id) => ({ id, abandoned_at: BEGAN })));
  });

  it("starts with nobody following up, no channel and no note", async () => {
    expect(await all("SELECT DISTINCT assignee_id, last_recovery_by, last_recovery_channel, note FROM abandoned_orders")).toEqual([{ assignee_id: null, last_recovery_by: null, last_recovery_channel: null, note: null }]);
  });

  it("a deleted member leaves their checkouts, with nobody", async () => {
    await run(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES ('u1', 'u1', 'u1@acme.dz', 0, 0)`);
    await run("UPDATE abandoned_orders SET assignee_id = 'u1', last_recovery_by = 'u1' WHERE id = 'contacted'");
    await run("DELETE FROM users WHERE id = 'u1'");
    expect(await all("SELECT id, assignee_id, last_recovery_by FROM abandoned_orders WHERE id = 'contacted'")).toEqual([{ id: "contacted", assignee_id: null, last_recovery_by: null }]);
  });
});
