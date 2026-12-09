/**
 * Migration 0096 on real D1: the owner's switch for an extension's MCP tools
 * and the tool list they consented to. It only adds a table, so every row the
 * store had stays as it was; the table itself refuses tools turned on without
 * a consent, and a consent that is not a SHA-256 fingerprint.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
let before: unknown[];
const rows = async (sql: string) => (await d1.raw.prepare(sql).all()).results;
const fingerprint = `sha256:${"ab".repeat(32)}`;
const insert = (values: unknown[]) =>
  d1.raw.prepare("INSERT INTO extension_settings (extension_key, mcp_tools_enabled, mcp_tools_consent, changed_by, changed_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(...values).run();

beforeAll(async () => {
  d1 = await createTestD1({ before: "0096_extension_settings.sql" });
  await d1.raw
    .prepare("INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('notes', 'notes', 'n1', '{\"text\":\"hi\"}', 'r1', ?1, ?1)")
    .bind("2026-12-09T10:00:00.000Z")
    .run();
  before = await rows("SELECT * FROM extension_data");
  await d1.applyRemaining();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("migration 0096: the owner's switch for an extension's MCP tools", () => {
  it("keeps every extension's data as it was, and starts with no decision", async () => {
    expect(await rows("SELECT * FROM extension_data")).toEqual(before);
    expect(await rows("SELECT * FROM extension_settings")).toEqual([]);
  });

  it("keeps a switch on with its consent, and one turned off", async () => {
    await insert(["studio", 1, fingerprint, "u1", "2026-12-09T10:00:00.000Z"]);
    await insert(["notes", 0, null, "u1", "2026-12-09T10:00:00.000Z"]);
    expect(await rows("SELECT extension_key, mcp_tools_enabled, mcp_tools_consent FROM extension_settings ORDER BY extension_key")).toEqual([
      { extension_key: "notes", mcp_tools_enabled: 0, mcp_tools_consent: null },
      { extension_key: "studio", mcp_tools_enabled: 1, mcp_tools_consent: fingerprint },
    ]);
  });

  it("refuses tools on without a consent, a consent that is not a fingerprint, and a switch that is not 0 or 1", async () => {
    await expect(insert(["orders-x", 1, null, "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["orders-x", 1, "sha256:abc", "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["orders-x", 1, `sha256:${"AB".repeat(32)}`, "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["orders-x", 1, `md5:${"ab".repeat(33)}`, "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["orders-x", 2, fingerprint, "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["orders-x", 0, null, "", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/CHECK/);
    await expect(insert(["studio", 0, null, "u1", "2026-12-09T10:00:00.000Z"])).rejects.toThrow(/UNIQUE|PRIMARY/);
  });
});
