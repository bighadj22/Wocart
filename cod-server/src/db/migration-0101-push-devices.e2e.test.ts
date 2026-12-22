/** Migration 0101 on real D1: members' devices. Every Consumer kept before stays as it was; a member's deletion takes their devices and what they were. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
const T = "2026-12-01T10:00:00.000Z";
const all = async (sql: string) => (await d1.raw.prepare(sql).all<Record<string, unknown>>()).results;
const run = (sql: string) => d1.raw.prepare(sql).run();
const plan = async (sql: string) => (await all(`EXPLAIN QUERY PLAN ${sql}`)).map((row) => row.detail).join(" | ");
const consumer = (id: string, kind: string) =>
  `INSERT INTO event_consumers (id, kind, name, enabled, subscription, catalogue_version, settings, created_at, updated_at) VALUES ('${id}', '${kind}', '${id}', 1, '["order.created"]', 1, '{}', '${T}', '${T}')`;
const device = (id: string, userId: string) => `INSERT INTO push_devices (consumer_id, user_id, endpoint, p256dh, auth, created_at, updated_at) VALUES ('${id}', '${userId}', 'https://push.example.org/${id}', 'k', 'a', '${T}', '${T}')`;
let before: Array<Record<string, unknown>>;

beforeAll(async () => {
  d1 = await createTestD1({ before: "0101_push_devices.sql" });
  await run(consumer("hook", "webhook"));
  for (const id of ["u1", "u2"]) await run(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES ('${id}', '${id}', '${id}@acme.dz', 0, 0)`);
  before = await all("SELECT * FROM event_consumers");
  await d1.applyRemaining();
}, 120_000);
afterAll(async () => d1?.dispose());

describe("migration 0101", () => {
  it("keeps every Consumer as it was", async () => {
    expect((await all("SELECT * FROM event_consumers")).map((row, i) => Object.fromEntries(Object.keys(before[i]!).map((key) => [key, row[key]])))).toEqual(before);
  });

  it("deleting a member takes their devices, those devices' Consumers, and nothing else", async () => {
    for (const [id, userId] of [["d1", "u1"], ["d2", "u1"], ["d3", "u2"]] as const) {
      await run(consumer(id, "push"));
      await run(device(id, userId));
    }
    await run("DELETE FROM users WHERE id = 'u1'");
    expect((await all("SELECT consumer_id FROM push_devices")).map((row) => row.consumer_id)).toEqual(["d3"]);
    expect((await all("SELECT id FROM event_consumers ORDER BY id")).map((row) => row.id)).toEqual(["d3", "hook", "meta-conversions"]);
  });

  it("deleting a Consumer takes its device", async () => {
    await run("DELETE FROM event_consumers WHERE id = 'd3'");
    expect(await all("SELECT * FROM push_devices")).toEqual([]);
  });

  it("keeps one sending key, and one device per subscription", async () => {
    await run(`INSERT INTO push_keys VALUES (1, 'p', 's', '${T}')`);
    await expect(run(`INSERT INTO push_keys VALUES (2, 'p', 's', '${T}')`)).rejects.toThrow(/CHECK/);
    await run(consumer("d4", "push"));
    await run(device("d4", "u2"));
    await run(consumer("d5", "push"));
    await expect(run(device("d5", "u2").replace("org/d5", "org/d4"))).rejects.toThrow(/UNIQUE/);
  });

  it("finds a device by its member and by its subscription without reading the others", async () => {
    expect(await plan("SELECT * FROM push_devices WHERE user_id = 'u2'")).toContain("push_devices_user");
    expect(await plan("SELECT * FROM push_devices WHERE endpoint = 'x'")).toContain("push_devices_endpoint");
  });
});
