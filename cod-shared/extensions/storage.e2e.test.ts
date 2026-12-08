/**
 * Extension storage on real D1 (migration 0094): what an extension may keep,
 * what it can never reach, and that every search runs on an index.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import {
  STALE_INDEX_MS,
  STORAGE_LIMITS,
  checkStorageDeclaration,
  extensionStorage,
  plannedIndexes,
  querySqlForPlan,
  syncExtensionIndexes,
  type ExtensionStorageError,
  type StorageDeclaration,
} from "./storage";

let d1: TestD1;

const NOTES: StorageDeclaration = {
  notes: { indexes: ["tag", ["tag", "score"], "score"], unique: ["slug"] },
  drafts: {},
};
const AFFILIATES: StorageDeclaration = { notes: { indexes: ["tag"] } };

beforeAll(async () => {
  d1 = await createTestD1();
  await syncExtensionIndexes(d1.raw, "notes", NOTES);
  await syncExtensionIndexes(d1.raw, "affiliates", AFFILIATES);
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

const notes = () => extensionStorage(d1.raw, "notes", NOTES);
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as ExtensionStorageError).code ?? String(error);
  }
  return "resolved";
};
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as ExtensionStorageError).code ?? String(error);
  }
  return "returned";
};
const reset = () => d1.raw.prepare("DELETE FROM extension_data").run();

describe("a passport's storage declaration", () => {
  it("accepts collections with indexes and unique fields", () => {
    expect(checkStorageDeclaration(undefined)).toEqual([]);
    expect(checkStorageDeclaration(NOTES)).toEqual([]);
  });

  it("refuses names that could reach SQL or clash with the platform's fields", () => {
    const refused = (storage: unknown) => checkStorageDeclaration(storage).join("\n");
    expect(refused({ "notes'; DROP TABLE orders; --": {} })).toMatch(/collection/);
    expect(refused({ Notes: {} })).toMatch(/collection/);
    expect(refused({ notes: { indexes: ["tag') --"] } })).toMatch(/field/);
    expect(refused({ notes: { indexes: ["a.b"] } })).toMatch(/field/);
    for (const field of ["id", "createdAt", "updatedAt", "revision"]) expect(refused({ notes: { indexes: [field] } })).toMatch(/platform's own field/);
    expect(refused({ notes: { indexes: [[]] } })).toMatch(/1 to 4 fields/);
    expect(refused({ notes: { indexes: [["a", "b", "c", "d", "e"]] } })).toMatch(/1 to 4 fields/);
    expect(refused({ notes: { indexes: [["a", "a"]] } })).toMatch(/twice/);
    expect(refused({ notes: { indexes: ["a", "a"] } })).toMatch(/twice/);
    expect(refused({ notes: { search: ["a"] } })).toMatch(/does not know/);
    expect(refused({ notes: { indexes: "tag" } })).toMatch(/lists/);
    expect(refused([])).toMatch(/name its collections/);
    expect(refused({ notes: [] })).toMatch(/\{ indexes\?, unique\? \}/);
  });

  it("refuses more collections or indexes than the platform keeps", () => {
    const collections = Object.fromEntries(Array.from({ length: STORAGE_LIMITS.collections + 1 }, (_, i) => [`c${i}`, {}]));
    expect(checkStorageDeclaration(collections).join()).toMatch(/at most 16/);
    expect(checkStorageDeclaration(Object.fromEntries(Object.entries(collections).slice(1)))).toEqual([]);
    const indexes = Array.from({ length: STORAGE_LIMITS.indexesPerCollection + 1 }, (_, i) => `f${i}`);
    expect(checkStorageDeclaration({ notes: { indexes } }).join()).toMatch(/at most 8/);
    expect(checkStorageDeclaration({ notes: { indexes: indexes.slice(1) } })).toEqual([]);
  });
});

describe("an extension's documents", () => {
  it("are written, read and replaced, each write with a new revision", async () => {
    await reset();
    const collection = notes().collection<{ text: string; tag?: string }>("notes");
    const first = await collection.put("n1", { text: "hello", tag: "a" });
    expect(first).toMatchObject({ id: "n1", data: { text: "hello", tag: "a" } });
    expect((await collection.get("n1"))?.revision).toBe(first.revision);
    const second = await collection.put("n1", { text: "again" });
    expect(second.revision).not.toBe(first.revision);
    expect(second.createdAt).toBe(first.createdAt);
    expect((await collection.get("n1"))?.data).toEqual({ text: "again" });
    expect(await collection.get("missing")).toBeNull();
  });

  it("are read and written by the hundred at most", async () => {
    await reset();
    const collection = notes().collection("drafts");
    const written = await collection.putMany(Array.from({ length: 100 }, (_, i) => ({ id: `d${i}`, data: { i } })));
    expect(written).toHaveLength(100);
    const found = await collection.getMany(["d0", "d99", "d0", "nope"]);
    expect([...found.keys()].sort()).toEqual(["d0", "d99"]);
    const ids = Array.from({ length: 101 }, (_, i) => `d${i}`);
    expect(await code(collection.getMany(ids))).toBe("TOO_MANY");
    expect(await code(collection.deleteMany(ids))).toBe("TOO_MANY");
    expect(await code(collection.putMany(ids.map((id) => ({ id, data: {} }))))).toBe("TOO_MANY");
    expect(await collection.deleteMany(ids.slice(0, 100))).toBe(100);
    expect(await collection.getMany([])).toEqual(new Map());
  });

  it("are plain JSON objects within the size limit, under a sane id", async () => {
    const collection = notes().collection("drafts");
    for (const data of [null, [1], "text", 1, new Date(), new Map()]) expect(await code(collection.put("x", data as never))).toBe("INVALID_DATA");
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(await code(collection.put("x", cyclic))).toBe("INVALID_DATA");
    expect(await code(collection.put("x", { big: 1n } as never))).toBe("INVALID_DATA");
    expect(await code(collection.put("x", { t: "x".repeat(STORAGE_LIMITS.documentBytes) }))).toBe("TOO_LARGE");
    for (const id of ["", "i".repeat(129), "line\nbreak", 7]) expect(await code(collection.put(id as never, {}))).toBe("INVALID_ID");
    expect((await collection.put("i".repeat(128), {})).id).toHaveLength(128);
  });

  it("change only when no one else changed them since they were read", async () => {
    await reset();
    const collection = notes().collection<{ balance: number }>("drafts");
    const created = await collection.compareAndSet("wallet", null, { balance: 0 });
    expect(created.ok).toBe(true);
    const again = await collection.compareAndSet("wallet", null, { balance: 99 });
    expect(again).toMatchObject({ ok: false, current: { data: { balance: 0 } } });
    const revision = created.ok ? created.document.revision : "";
    const paid = await collection.compareAndSet("wallet", revision, { balance: 10 });
    expect(paid.ok).toBe(true);
    const stale = await collection.compareAndSet("wallet", revision, { balance: 20 });
    expect(stale).toMatchObject({ ok: false, current: { data: { balance: 10 } } });
    expect(await collection.compareAndDelete("wallet", revision)).toBe(false);
    expect(await collection.compareAndSet("gone", "any", { balance: 1 })).toEqual({ ok: false, current: null });
    const current = await collection.get("wallet");
    expect(await collection.compareAndDelete("wallet", current!.revision)).toBe(true);
    expect(await collection.get("wallet")).toBeNull();
  });
});

describe("what an extension can never reach", () => {
  it("another extension's documents, even under the same collection and id", async () => {
    await reset();
    const mine = notes().collection("notes");
    const theirs = extensionStorage(d1.raw, "affiliates", AFFILIATES).collection("notes");
    await mine.put("same", { owner: "notes", tag: "t" });
    await theirs.put("same", { owner: "affiliates", tag: "t" });
    expect((await mine.get("same"))?.data).toEqual({ owner: "notes", tag: "t" });
    expect((await theirs.get("same"))?.data).toEqual({ owner: "affiliates", tag: "t" });
    expect((await mine.query({ where: { tag: "t" } })).items.map((item) => item.data)).toEqual([{ owner: "notes", tag: "t" }]);
    expect(await mine.deleteMany(["same"])).toBe(1);
    expect(await mine.delete("same")).toBe(false);
    expect((await theirs.get("same"))?.data).toEqual({ owner: "affiliates", tag: "t" });
    expect(await theirs.count({ tag: "t" })).toBe(1);
  });

  it("a collection it did not declare, or another key's name", () => {
    expect(codeOf(() => notes().collection("orders"))).toBe("UNDECLARED_COLLECTION");
    expect(codeOf(() => notes().collection("constructor"))).toBe("UNDECLARED_COLLECTION");
    expect(codeOf(() => notes().collection("__proto__"))).toBe("UNDECLARED_COLLECTION");
    expect(codeOf(() => extensionStorage(d1.raw, "x'; DROP TABLE orders; --", {}))).toBe("INVALID_QUERY");
    expect(codeOf(() => extensionStorage(d1.raw, "notes", { "a'b": {} } as never))).toBe("INVALID_QUERY");
  });

  it("a field name that would reach SQL", async () => {
    const collection = notes().collection("notes");
    expect(await code(collection.query({ where: { "tag') OR 1=1 --": "x" } }))).toBe("INVALID_QUERY");
    expect(await code(collection.query({ orderBy: { field: "score') --" } }))).toBe("INVALID_QUERY");
    expect(await code(collection.count({ "a.b": 1 }))).toBe("INVALID_QUERY");
  });
});

describe("searching", () => {
  const seed = async () => {
    await reset();
    const collection = notes().collection<{ tag?: string; score?: number | null; slug?: string }>("notes");
    const docs = [
      { id: "a", data: { tag: "x", score: 3 } },
      { id: "b", data: { tag: "x", score: 1 } },
      { id: "c", data: { tag: "x", score: 3 } },
      { id: "d", data: { tag: "y", score: 2 } },
      { id: "e", data: { tag: "x" } },
      { id: "f", data: { tag: "x", score: null } },
      { id: "g", data: { tag: "x", score: 5 } },
    ];
    await collection.putMany(docs);
    return collection;
  };

  it("finds by a declared field, and by the platform's own fields", async () => {
    const collection = await seed();
    expect((await collection.query({ where: { tag: "y" } })).items.map((item) => item.id)).toEqual(["d"]);
    expect(await collection.count({ tag: "x" })).toBe(6);
    expect(await collection.count()).toBe(7);
    expect((await collection.query()).items.map((item) => item.id)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect((await collection.query({ orderBy: { field: "id", direction: "desc" }, limit: 2 })).items.map((item) => item.id)).toEqual(["g", "f"]);
    expect((await collection.query({ where: { score: { gte: 3 } } })).items.map((item) => item.id)).toEqual(["a", "c", "g"]);
    expect((await collection.query({ where: { tag: "x", score: { gt: 1, lt: 5 } } })).items.map((item) => item.id)).toEqual(["a", "c"]);
    expect((await collection.query({ where: { tag: "x", score: null } })).items.map((item) => item.id)).toEqual(["e", "f"]);
    expect((await collection.query({ orderBy: { field: "createdAt" } })).items).toHaveLength(7);
  });

  it("refuses a search no declared index serves, saying which to declare", async () => {
    const collection = await seed();
    const refusal = async (query: Parameters<typeof collection.query>[0]) => {
      try {
        await collection.query(query);
      } catch (error) {
        return error as ExtensionStorageError;
      }
      throw new Error("the query ran");
    };
    const unindexed = await refusal({ where: { text: "hello" } });
    expect(unindexed.code).toBe("UNINDEXED_QUERY");
    expect(unindexed.message).toMatch(/declare one whose fields start with "text"/);
    expect((await refusal({ where: { score: 3 }, orderBy: { field: "tag" } })).code).toBe("UNINDEXED_QUERY");
    expect((await refusal({ where: { tag: { gt: "a" }, score: { gt: 1 } } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: { score: { gt: 1 } }, orderBy: { field: "tag" } })).code).toBe("UNINDEXED_QUERY");
    expect((await refusal({ where: { score: { between: [1, 2] } as never } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: { score: {} } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: { score: { gt: true } as never } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: { tag: ["x"] as never } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: { id: "a" } })).code).toBe("UNINDEXED_QUERY");
    expect((await refusal({ orderBy: { field: "tag", direction: "up" as never } })).code).toBe("INVALID_QUERY");
    for (const limit of [0, 101, 1.5]) expect((await refusal({ limit })).code).toBe("INVALID_QUERY");
  });

  it("pages through every document once, in order, both ways, NULLs included", async () => {
    const collection = await seed();
    for (const direction of ["asc", "desc"] as const) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await collection.query({ where: { tag: "x" }, orderBy: { field: "score", direction }, limit: 2, cursor });
        seen.push(...page.items.map((item) => item.id));
        cursor = page.cursor;
      } while (cursor);
      const expected = ["e", "f", "b", "a", "c", "g"];
      expect(seen).toEqual(direction === "asc" ? expected : ["g", "c", "a", "b", "f", "e"]);
    }
    const byId: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await collection.query({ limit: 3, cursor });
      byId.push(...page.items.map((item) => item.id));
      cursor = page.cursor;
    } while (cursor);
    expect(byId).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });

  it("refuses a cursor it did not give, or one given for another order", async () => {
    const collection = await seed();
    const page = await collection.query({ where: { tag: "x" }, orderBy: { field: "score" }, limit: 1 });
    expect(page.cursor).toBeTruthy();
    expect(await code(collection.query({ where: { tag: "x" }, orderBy: { field: "score", direction: "desc" }, cursor: page.cursor }))).toBe("INVALID_CURSOR");
    expect(await code(collection.query({ cursor: page.cursor }))).toBe("INVALID_CURSOR");
    expect(await code(collection.query({ cursor: "not-a-cursor" }))).toBe("INVALID_CURSOR");
    expect(await code(collection.query({ cursor: btoa(JSON.stringify({ o: "id", d: "asc", v: { x: 1 }, i: "a" })) }))).toBe("INVALID_CURSOR");
    expect(await code(collection.query({ cursor: btoa(JSON.stringify({ o: "id", d: "asc", v: "a" })) }))).toBe("INVALID_CURSOR");
  });

  it("keeps a unique field unique within the collection only", async () => {
    await reset();
    const collection = notes().collection("notes");
    await collection.put("one", { slug: "summer" });
    expect(await code(collection.put("two", { slug: "summer" }))).toBe("UNIQUE");
    expect(await code(collection.putMany([{ id: "three", data: { slug: "winter" } }, { id: "four", data: { slug: "winter" } }]))).toBe("UNIQUE");
    expect(await collection.get("three")).toBeNull();
    expect(await code(collection.compareAndSet("five", null, { slug: "summer" }))).toBe("UNIQUE");
    await collection.put("one", { slug: "summer", text: "edited" });
    await notes().collection("drafts").put("two", { slug: "summer" });
    await extensionStorage(d1.raw, "affiliates", AFFILIATES).collection("notes").put("two", { slug: "summer" });
  });
});

describe("every search runs on an index", () => {
  const plan = async (query: Parameters<typeof querySqlForPlan>[3]) => {
    const { sql, binds } = await querySqlForPlan("notes", "notes", NOTES.notes!, query);
    const { results } = await d1.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...binds).all<{ detail: string }>();
    return results.map((row) => row.detail).join(" | ");
  };

  it("uses the declared index or the platform's own, never a scan or a sort", async () => {
    const shapes: Parameters<typeof querySqlForPlan>[3][] = [
      {},
      { orderBy: { field: "id", direction: "desc" } },
      { orderBy: { field: "createdAt" } },
      { orderBy: { field: "updatedAt", direction: "desc" } },
      { where: { tag: "x" } },
      { where: { tag: "x", score: { gt: 1 } } },
      { where: { tag: "x" }, orderBy: { field: "score", direction: "desc" } },
      { where: { score: { lte: 3 } } },
      { where: { slug: "summer" } },
    ];
    for (const shape of shapes) {
      const detail = await plan(shape);
      expect(detail, JSON.stringify(shape)).toMatch(/USING (COVERING )?INDEX|USING PRIMARY KEY/);
      expect(detail, JSON.stringify(shape)).not.toMatch(/SCAN extension_data(?! USING)|USE TEMP B-TREE/);
    }
  });
});

describe("the indexes the platform builds", () => {
  const indexNames = async () =>
    (await d1.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'extidx_%' ORDER BY name").all<{ name: string }>()).results.map((row) => row.name);

  it("are built once, recorded, and left alone when nothing changed", async () => {
    const planned = await plannedIndexes("notes", NOTES);
    const names = await indexNames();
    for (const index of planned) expect(names).toContain(index.name);
    const again = await syncExtensionIndexes(d1.raw, "notes", NOTES);
    expect(again.created).toEqual([]);
    expect(again.dropped).toEqual([]);
    expect(again.kept.sort()).toEqual(planned.map((index) => index.name).sort());
  });

  it("drop an index no longer declared only once it is an hour old, keeping every document", async () => {
    await reset();
    const later: StorageDeclaration = { notes: { indexes: ["tag"] } };
    await notes().collection("notes").put("kept", { tag: "x", score: 1 });
    const [, removed] = await plannedIndexes("notes", NOTES).then((all) => all.filter((index) => index.fields.join() !== "tag"));
    const soon = await syncExtensionIndexes(d1.raw, "notes", later, () => new Date(Date.now() + STALE_INDEX_MS - 60_000));
    expect(soon.dropped).toEqual([]);
    expect(await indexNames()).toContain(removed!.name);
    const old = await syncExtensionIndexes(d1.raw, "notes", later, () => new Date(Date.now() + STALE_INDEX_MS + 60_000));
    expect(old.dropped).toHaveLength(3);
    expect(await indexNames()).not.toContain(removed!.name);
    expect((await extensionStorage(d1.raw, "notes", later).collection("notes").get("kept"))?.data).toEqual({ tag: "x", score: 1 });
    for (const index of await plannedIndexes("affiliates", AFFILIATES)) expect(await indexNames()).toContain(index.name);
    await syncExtensionIndexes(d1.raw, "notes", NOTES);
  });

  it("must exist before a search runs: a search never falls back to scanning", async () => {
    const late = extensionStorage(d1.raw, "late", { items: { indexes: ["tag"] } }).collection("items");
    await late.put("one", { tag: "x" });
    expect(await code(late.query({ where: { tag: "x" } }))).toBe("INDEX_MISSING");
    expect(await code(late.count({ tag: "x" }))).toBe("INDEX_MISSING");
    expect((await late.query()).items.map((item) => item.id)).toEqual(["one"]);
    await syncExtensionIndexes(d1.raw, "late", { items: { indexes: ["tag"] } });
    expect((await late.query({ where: { tag: "x" } })).items.map((item) => item.id)).toEqual(["one"]);
  });

  it("refuse a unique index the stored documents already break, naming it", async () => {
    await reset();
    const before: StorageDeclaration = { codes: {} };
    const codes = extensionStorage(d1.raw, "coupons", before).collection("codes");
    await codes.put("a", { code: "SUMMER" });
    await codes.put("b", { code: "SUMMER" });
    try {
      await syncExtensionIndexes(d1.raw, "coupons", { codes: { unique: ["code"] } });
      throw new Error("the index was built");
    } catch (error) {
      expect((error as ExtensionStorageError).code).toBe("INDEX_FAILED");
      expect((error as Error).message).toMatch(/unique index \[code\] on "codes".*share a value/);
    }
    expect(await code(syncExtensionIndexes(d1.raw, "coupons", { "co'des": {} } as never))).toBe("INVALID_QUERY");
  });
});
