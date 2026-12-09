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
  deleteExtensionData,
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
const AFFILIATES: StorageDeclaration = { notes: { indexes: ["tag"], unique: ["slug"] } };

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
    await expect(collection.put("x", { t: "ب".repeat(STORAGE_LIMITS.documentBytes / 2) })).rejects.toThrow(/at most 262144 bytes as JSON; this document is 262152$/);
    expect((await collection.put("x", { t: "ب".repeat(STORAGE_LIMITS.documentBytes / 2 - 8) })).id).toBe("x");
    expect(await code(collection.put("x", { toJSON: () => [1] }))).toBe("INVALID_DATA");
    expect(await code(collection.put("x", { toJSON: () => undefined }))).toBe("INVALID_DATA");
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
    for (const revision of [undefined, 5, "", "r".repeat(65)]) {
      expect(await code(collection.compareAndSet("wallet", revision as never, { balance: 1 }))).toBe("INVALID_REVISION");
      expect(await code(collection.compareAndDelete("wallet", revision as never))).toBe("INVALID_REVISION");
    }
    const current = await collection.get("wallet");
    expect(await collection.compareAndDelete("wallet", current!.revision)).toBe(true);
    expect(await collection.get("wallet")).toBeNull();
  });
});

describe("a guarded change", () => {
  type Stock = { left?: number | string; sold?: number; name?: string; slug?: string; big?: string };

  it("never sells what is not left, however many change it at once", async () => {
    await reset();
    const stock = notes().collection<Stock>("drafts");
    const before = await stock.put("tee", { left: 2 });
    const sales = await Promise.all(Array.from({ length: 6 }, () => stock.updateIf("tee", { where: { left: { gte: 1 } }, add: { left: -1, sold: 1 } })));
    expect(sales.filter((sale) => sale.ok)).toHaveLength(2);
    const after = await stock.get("tee");
    expect(after?.data).toEqual({ left: 0, sold: 2 });
    expect(after?.revision).not.toBe(before.revision);
    expect(after?.createdAt).toBe(before.createdAt);
    expect(sales.find((sale) => !sale.ok)).toMatchObject({ ok: false, current: { data: { left: 0 } } });
    expect(await stock.updateIf("missing", { add: { left: 1 } })).toEqual({ ok: false, current: null });
  });

  it("sets fields and counts in one write, keeping the rest of the document", async () => {
    await reset();
    const stock = notes().collection<Stock>("drafts");
    await stock.put("tee", { left: 5, name: "Tee" });
    const changed = await stock.updateIf("tee", { where: { name: "Tee", left: { gt: 0, lte: 5 } }, set: { name: "Shirt", slug: "shirt" }, add: { left: 3 } });
    expect(changed).toMatchObject({ ok: true, document: { data: { left: 8, name: "Shirt", slug: "shirt" } } });
    expect(await stock.updateIf("tee", { where: { name: "Tee" }, set: { name: "Again" } })).toMatchObject({ ok: false, current: { data: { name: "Shirt" } } });
    expect((await stock.updateIf("tee", { set: { name: null, tags: ["a", { b: 1 }] } })).ok).toBe(true);
    expect((await stock.get("tee"))?.data).toEqual({ left: 8, name: null, slug: "shirt", tags: ["a", { b: 1 }] });
  });

  it("adds only whole numbers to whole numbers, within safe bounds", async () => {
    await reset();
    const stock = notes().collection<Stock>("drafts");
    await stock.put("text", { left: "2" });
    await stock.put("fraction", { left: 1.5 } as never);
    await stock.put("edge", { left: Number.MAX_SAFE_INTEGER });
    for (const id of ["text", "fraction", "edge"]) expect((await stock.updateIf(id, { add: { left: 1 } })).ok).toBe(false);
    expect((await stock.get("text"))?.data).toEqual({ left: "2" });
    expect((await stock.updateIf("edge", { add: { left: -1 } })).ok).toBe(true);
    for (const amount of [1.5, NaN, Infinity, 2 ** 53, "1"]) expect(await code(stock.updateIf("edge", { add: { left: amount as never } }))).toBe("INVALID_QUERY");
  });

  it("refuses a change it cannot make safely", async () => {
    await reset();
    const stock = notes().collection<Stock>("drafts");
    await stock.put("tee", { left: 1 });
    expect(await code(stock.updateIf("tee", {}))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { set: {}, add: {} }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { set: { left: 1 }, add: { left: 1 } }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { set: { "left') --": 1 } }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { add: { "a.b": 1 } }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { where: { "x') OR 1=1 --": 1 }, set: { name: "x" } }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { where: { left: { gte: undefined } }, add: { left: -1 } }))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", { set: { name: () => 1 } as never }))).toBe("INVALID_DATA");
    expect(await code(stock.updateIf("tee", { set: { name: 1n } as never }))).toBe("INVALID_DATA");
    expect(await code(stock.updateIf("tee", { set: { name: "x" }, extra: 1 } as never))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("tee", null as never))).toBe("INVALID_QUERY");
    expect(await code(stock.updateIf("bad\nid", { set: { name: "x" } }))).toBe("INVALID_ID");
    const many = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`f${i}`, i]));
    expect(await code(stock.updateIf("tee", { set: many }))).toBe("TOO_MANY");
    expect(await code(stock.updateIf("tee", { set: { big: "x".repeat(STORAGE_LIMITS.documentBytes) } }))).toBe("TOO_LARGE");
    expect((await stock.get("tee"))?.data).toEqual({ left: 1 });
    const half = STORAGE_LIMITS.documentBytes / 2;
    await stock.put("half", { big: "x".repeat(half) });
    expect(await code(stock.updateIf("half", { set: { name: "y".repeat(half) } }))).toBe("TOO_LARGE");
    expect((await stock.get("half"))?.data).toEqual({ big: "x".repeat(half) });
  });

  it("keeps unique fields unique, and never touches another extension's document", async () => {
    await reset();
    const mine = notes().collection<Stock>("notes");
    const theirs = extensionStorage(d1.raw, "affiliates", AFFILIATES).collection<Stock>("notes");
    await mine.put("one", { slug: "summer" });
    await mine.put("two", { slug: "winter" });
    await theirs.put("two", { left: 1 });
    expect(await code(mine.updateIf("two", { set: { slug: "summer" } }))).toBe("UNIQUE");
    expect((await mine.updateIf("two", { add: { left: 5 } })).ok).toBe(true);
    expect((await theirs.get("two"))?.data).toEqual({ left: 1 });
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
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect((await refusal({ where: { score: bad } })).code).toBe("INVALID_QUERY");
      expect((await refusal({ where: { score: { gt: bad } } })).code).toBe("INVALID_QUERY");
    }
    expect((await refusal({ where: { score: { gte: undefined } } })).code).toBe("INVALID_QUERY");
    expect((await refusal({ where: null as never })).code).toBe("INVALID_QUERY");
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
    expect(await code(collection.query({ cursor: btoa(JSON.stringify({ o: "id", d: "asc", v: "a".repeat(5000), i: "a" })) }))).toBe("INVALID_CURSOR");
  });

  it("keeps every cursor short, even when it stops on a long value", async () => {
    await reset();
    const collection = notes().collection<{ tag: string }>("notes");
    await collection.putMany(["a", "b", "c"].map((letter, i) => ({ id: `long-${i}`, data: { tag: letter.repeat(10_000) } })));
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await collection.query({ orderBy: { field: "tag", direction: "desc" }, limit: 1, cursor });
      seen.push(...page.items.map((item) => item.id));
      cursor = page.cursor;
      if (cursor) expect(cursor.length).toBeLessThanOrEqual(4096);
    } while (cursor);
    expect(seen).toEqual(["long-2", "long-1", "long-0"]);
    const first = await collection.query({ orderBy: { field: "tag" }, limit: 1 });
    await collection.delete("long-0");
    expect(await code(collection.query({ orderBy: { field: "tag" }, limit: 1, cursor: first.cursor }))).toBe("INVALID_CURSOR");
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

describe("every statement the storage sends", () => {
  it("finds its rows through an index: no scan, no sort, writes and deletion included", async () => {
    await reset();
    const sent = new Set<string>();
    const spy = new Proxy(d1.raw, {
      get(target, property) {
        if (property === "prepare") return (sql: string) => (sent.add(sql), target.prepare(sql));
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await syncExtensionIndexes(spy, "notes", NOTES);
    const collection = extensionStorage(spy, "notes", NOTES).collection<{ tag?: string; left?: number }>("notes");
    const first = await collection.put("a", { tag: "x".repeat(5000), left: 1 });
    await collection.putMany([{ id: "b", data: { tag: "y" } }]);
    await collection.get("a");
    await collection.getMany(["a", "b"]);
    await collection.compareAndSet("c", null, {});
    const swapped = await collection.compareAndSet("a", first.revision, { tag: "x".repeat(5000), left: 1 });
    await collection.updateIf("a", { where: { left: { gte: 1 }, tag: "z" }, set: { tag: "t" }, add: { left: -1 } });
    const page = await collection.query({ orderBy: { field: "tag", direction: "desc" }, limit: 1 });
    await collection.query({ orderBy: { field: "tag", direction: "desc" }, limit: 1, cursor: page.cursor });
    await collection.count({ tag: "y" });
    await collection.compareAndDelete("a", swapped.ok ? swapped.document.revision : "");
    await collection.delete("b");
    await collection.deleteMany(["c"]);
    await deleteExtensionData(spy, "notes", "drafts");
    await deleteExtensionData(spy, "nobody");
    for (const sql of sent) {
      if (/^\s*(CREATE|DROP)\b/.test(sql)) continue;
      const binds = Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((match) => Number(match[1])));
      const { results } = await d1.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...Array.from({ length: binds }, () => "x")).all<{ detail: string }>();
      const detail = results.map((row) => row.detail).join(" | ");
      expect(detail, sql).not.toMatch(/SCAN extension_(data|indexes)(?! USING)|USE TEMP B-TREE/);
    }
    expect(sent.size).toBeGreaterThan(15);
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

describe("deleting an extension's data", () => {
  const indexNames = async () =>
    (await d1.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'extidx_%'").all<{ name: string }>()).results.map((row) => row.name);

  it("deletes one collection, or all of one extension's documents and indexes, and nothing else", async () => {
    await reset();
    const mine = notes();
    for (let start = 0; start < 1200; start += 100) {
      await mine.collection("drafts").putMany(Array.from({ length: 100 }, (_, i) => ({ id: `d${start + i}`, data: { i } })));
    }
    await mine.collection("notes").put("kept", { tag: "x" });
    await extensionStorage(d1.raw, "affiliates", AFFILIATES).collection("notes").put("theirs", { tag: "x" });
    const theirIndexes = (await plannedIndexes("affiliates", AFFILIATES)).map((index) => index.name);

    expect(await deleteExtensionData(d1.raw, "notes", "drafts")).toEqual({ documents: 1200, indexes: [] });
    expect(await mine.collection("drafts").count()).toBe(0);
    expect(await mine.collection("notes").count()).toBe(1);

    const all = await deleteExtensionData(d1.raw, "notes");
    expect(all.documents).toBe(1);
    expect(all.indexes.sort()).toEqual((await plannedIndexes("notes", NOTES)).map((index) => index.name).sort());
    const left = await indexNames();
    for (const name of all.indexes) expect(left).not.toContain(name);
    for (const name of theirIndexes) expect(left).toContain(name);
    expect((await d1.raw.prepare("SELECT COUNT(*) AS n FROM extension_indexes WHERE extension_key = 'notes'").first<{ n: number }>())?.n).toBe(0);
    expect(await extensionStorage(d1.raw, "affiliates", AFFILIATES).collection("notes").count({ tag: "x" })).toBe(1);

    expect(await code(deleteExtensionData(d1.raw, "x'; DROP TABLE orders; --"))).toBe("INVALID_QUERY");
    expect(await code(deleteExtensionData(d1.raw, "notes", "a'b"))).toBe("INVALID_QUERY");
    await syncExtensionIndexes(d1.raw, "notes", NOTES);
  });
});
