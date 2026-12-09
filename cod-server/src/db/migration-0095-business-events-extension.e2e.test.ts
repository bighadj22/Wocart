/**
 * Migration 0095 on real D1: Business Events learn which extension made a
 * change. It only adds a column, so every event keeps its row and meaning,
 * the platform's own changes naming no extension.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
let before: unknown[];
const rows = async (sql: string) => (await d1.raw.prepare(sql).all()).results;

beforeAll(async () => {
  d1 = await createTestD1({ before: "0095_business_events_extension.sql" });
  await d1.raw
    .prepare("INSERT INTO business_events (id, type, version, subject_type, subject_id, order_id, actor_kind, actor_id, actor_name, origin, occurred_at, recorded_at, data) VALUES ('e1', 'order.created', 1, 'order', 'o1', 'o1', 'staff', 'u1', 'Samira', 'dashboard', ?1, ?1, '{}')")
    .bind("2026-12-08T10:00:00.000Z")
    .run();
  before = await rows("SELECT * FROM business_events");
  await d1.applyRemaining();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("migration 0095: the extension behind a Business Event", () => {
  it("keeps every event as it was, naming no extension", async () => {
    const after = (await rows("SELECT * FROM business_events")) as Record<string, unknown>[];
    expect(after.map(({ extension_key, ...rest }) => rest)).toEqual(before);
    expect(after.map((row) => row.extension_key)).toEqual([null]);
  });
});
