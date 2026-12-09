/**
 * Migration 0094 on real D1: extension data. It only adds two tables, so a
 * store's rows stay as they were; the tables start empty and refuse, on
 * their own, what the storage code must never write.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";

let d1: TestD1;
const T = "2026-12-08T10:00:00.000Z";
const run = (sql: string, ...binds: unknown[]) => d1.raw.prepare(sql).bind(...binds).run();
const rows = async (sql: string) => (await d1.raw.prepare(sql).all()).results;
let before: Record<string, unknown[]>;
const KEPT = ["stores", "products", "rateLimits"];

beforeAll(async () => {
  d1 = await createTestD1({ before: "0094_extension_data.sql" });
  await run("INSERT INTO rateLimits (id, key, count, last_request) VALUES ('r1', 'ip:/sign-in', 3, 1765188000000)");
  before = Object.fromEntries(await Promise.all(KEPT.map(async (table) => [table, await rows(`SELECT * FROM ${table}`)] as const)));
  await d1.applyRemaining();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

const put = (key: string, collection: string, id: string, data: string, revision = "r1") =>
  run("INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", key, collection, id, data, revision, T, T);

describe("migration 0094: extension data", () => {
  it("keeps every existing row", async () => {
    for (const table of KEPT) expect(await rows(`SELECT * FROM ${table}`)).toEqual(before[table]);
  });

  it("starts both tables empty", async () => {
    expect(await rows("SELECT * FROM extension_data")).toEqual([]);
    expect(await rows("SELECT * FROM extension_indexes")).toEqual([]);
  });

  it("keeps one document per extension, collection and id", async () => {
    await put("notes", "notes", "n1", '{"text":"hello"}');
    await put("notes", "drafts", "n1", '{"text":"hello"}');
    await put("affiliates", "notes", "n1", '{"text":"hello"}');
    await expect(put("notes", "notes", "n1", '{"text":"again"}')).rejects.toThrow(/UNIQUE|PRIMARY/);
  });

  it("stores only a JSON object, never larger than 256 KiB of UTF-8", async () => {
    await expect(put("notes", "notes", "bad-json", "{not json")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "notes", "array", "[1,2]")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "notes", "string", '"text"')).rejects.toThrow(/CHECK/);
    const big = JSON.stringify({ text: "x".repeat(262_144) });
    await expect(put("notes", "notes", "big", big)).rejects.toThrow(/CHECK/);
    const largest = JSON.stringify({ t: "x".repeat(262_144 - 8) });
    expect(largest.length).toBe(262_144);
    await put("notes", "notes", "largest", largest);
    await expect(put("notes", "notes", "arabic", JSON.stringify({ t: "ب".repeat(131_072) }))).rejects.toThrow(/CHECK/);
    await put("notes", "notes", "arabic", JSON.stringify({ t: "ب".repeat(131_068) }));
  });

  it("refuses a change that keeps the revision or moves the document", async () => {
    await put("notes", "notes", "guarded", '{"n":1}', "r1");
    const change = (set: string) => run(`UPDATE extension_data SET ${set} WHERE extension_key = 'notes' AND collection = 'notes' AND id = 'guarded'`);
    await expect(change(`data = '{"n":2}'`)).rejects.toThrow(/new revision/);
    await expect(change(`data = '{"n":2}', revision = 'r1'`)).rejects.toThrow(/new revision/);
    for (const moved of ["extension_key = 'affiliates'", "collection = 'drafts'", "id = 'other'", "created_at = 'later'"]) {
      await expect(change(`${moved}, revision = 'r9'`)).rejects.toThrow(/new revision/);
    }
    await expect(
      run(`INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('notes', 'notes', 'guarded', '{}', 'r1', ?1, ?1)
           ON CONFLICT (extension_key, collection, id) DO UPDATE SET data = excluded.data`, T),
    ).rejects.toThrow(/new revision/);
    await change(`data = '{"n":2}', revision = 'r2', updated_at = 'later'`);
    expect(await rows("SELECT data, revision, created_at FROM extension_data WHERE id = 'guarded'")).toEqual([{ data: '{"n":2}', revision: "r2", created_at: T }]);
  });

  it("refuses keys, collections, ids and revisions out of bounds", async () => {
    await expect(put("n", "notes", "a", "{}")).rejects.toThrow(/CHECK/);
    await expect(put("n".repeat(33), "notes", "a", "{}")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "", "a", "{}")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "c".repeat(65), "a", "{}")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "notes", "", "{}")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "notes", "i".repeat(129), "{}")).rejects.toThrow(/CHECK/);
    await expect(put("notes", "notes", "no-revision", "{}", "")).rejects.toThrow(/CHECK/);
  });

  it("records an index only under a name the platform makes", async () => {
    const index = (name: string, fields = '["text"]', unique = 0) =>
      run("INSERT INTO extension_indexes (name, extension_key, collection, fields, is_unique, created_at) VALUES (?, 'notes', 'notes', ?, ?, ?)", name, fields, unique, T);
    await index("extidx_0123456789abcdef");
    await expect(index("extidx_0123456789abcdef")).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(index("idx_notes_text")).rejects.toThrow(/CHECK/);
    await expect(index("extidx_0123456789ABCDEF")).rejects.toThrow(/CHECK/);
    await expect(index("extidx_0123456789abcdef0")).rejects.toThrow(/CHECK/);
    await expect(index("extidx_1123456789abcdef", '"text"')).rejects.toThrow(/CHECK/);
    await expect(index("extidx_2123456789abcdef", '["text"]', 2)).rejects.toThrow(/CHECK/);
  });
});
