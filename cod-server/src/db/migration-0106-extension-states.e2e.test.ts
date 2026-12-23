/**
 * Migration 0106 on real D1: the owner's decision for each extension and its
 * schedules. It only adds two tables, so every row the store had stays; the
 * tables refuse a decision nobody made, and text that is not JSON.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
let before: unknown[];
const T = "2026-12-23T10:00:00.000Z";
const rows = async (sql: string) => (await d1.raw.prepare(sql).all()).results;
const run = (sql: string, ...values: unknown[]) => d1.raw.prepare(sql).bind(...values).run();

beforeAll(async () => {
  d1 = await createTestD1({ before: "0106_extension_states.sql" });
  await run("INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('notes', 'notes', 'n1', '{\"text\":\"hi\"}', 'r1', ?1, ?1)", T);
  await run("INSERT INTO extension_settings (extension_key, mcp_tools_enabled, mcp_tools_consent, changed_by, changed_at) VALUES ('notes', 0, NULL, 'u1', ?1)", T);
  before = [await rows("SELECT * FROM extension_data"), await rows("SELECT * FROM extension_settings")];
  await d1.applyRemaining();
}, 120_000);
afterAll(async () => d1?.dispose());

describe("migration 0106: each extension's state", () => {
  it("keeps every extension's data and AI tools switch, and starts with no decision", async () => {
    expect([await rows("SELECT * FROM extension_data"), await rows("SELECT * FROM extension_settings")]).toEqual(before);
    expect(await rows("SELECT * FROM extension_states")).toEqual([]);
    expect(await rows("SELECT * FROM extension_schedules")).toEqual([]);
  });

  it("keeps an extension's settings before anyone decided about it, undecided", async () => {
    await run("INSERT INTO extension_states (extension_key, settings) VALUES ('notes', '{\"a\":1}')");
    expect(await rows("SELECT enabled, agreed, settings, secrets, prepared FROM extension_states")).toEqual([{ enabled: null, agreed: "[]", settings: '{"a":1}', secrets: "{}", prepared: null }]);
  });

  it("refuses a decision nobody made, a switch that is not 0 or 1, and text that is not the JSON it keeps", async () => {
    const insert = "INSERT INTO extension_states (extension_key, enabled, agreed, settings, secrets, changed_by, changed_at) VALUES ('loyalty', ?1, ?2, ?3, ?4, ?5, ?6)";
    await expect(run(insert, 1, "[]", "{}", "{}", null, T)).rejects.toThrow(/CHECK/);
    await expect(run(insert, 2, "[]", "{}", "{}", "u1", T)).rejects.toThrow(/CHECK/);
    await expect(run(insert, 1, "{}", "{}", "{}", "u1", T)).rejects.toThrow(/CHECK/);
    await expect(run(insert, 1, "[]", "[]", "{}", "u1", T)).rejects.toThrow(/CHECK/);
    await expect(run(insert, 1, "[]", "{}", "oops", "u1", T)).rejects.toThrow(/CHECK|JSON/i);
    await run(insert, 1, "[]", "{}", "{}", "u1", T);
    const schedule = "INSERT INTO extension_schedules (extension_key, name, timing, next_run_at, attempts) VALUES ('loyalty', 'daily', ?1, ?2, ?3)";
    await expect(run(schedule, "daily", T, 0)).rejects.toThrow(/CHECK|JSON/i);
    await expect(run(schedule, "{}", T, -1)).rejects.toThrow(/CHECK/);
    await run(schedule, "{}", T, 0);
    await expect(run(schedule, "{}", T, 0)).rejects.toThrow(/UNIQUE|PRIMARY/);
  });
});
