/**
 * The Activity Log read on a real D1: newest first, by who, by area, by time
 * and by name, page after page while others are still being written.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import { ACTIONS, ACTIVITY_AREAS, ACTIVITY_ENTITIES, activityEntitiesOf } from "../../../../cod-shared/activity/actions";
import { listActivityLogs } from "../../../../cod-shared/queries/activity-logs";
import activityLogsRouter from "./routes";

let d1: TestD1;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 10, minute)).toISOString();
const log = (id: string, minute: number, fields: Partial<typeof schema.activityLogs.$inferInsert> = {}): typeof schema.activityLogs.$inferInsert => ({
  id, actorId: "u1", actorName: "Nour", actorRole: "staff", action: "order.created", entityType: "order", entityId: `gone-${id}`, entityLabel: `Name ${id}`, metadata: null, createdAt: at(minute), ...fields,
});
const read = async (query = "", user = ADMIN) => apiAs(d1, user, { "/api/activity-logs": activityLogsRouter }).get(`/api/activity-logs${query}`);
const ids = async (query = "") => (await read(query)).body.data.map((row: { id: string }) => row.id);

beforeAll(async () => {
  d1 = await createTestD1();
  const { db } = d1;
  await db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0555123456", wilaya: "Alger", createdAt: at(0) });
  await db.insert(schema.orders).values({ id: "o1", orderNumber: "ORD-77", customerId: "c1", customerName: "Karim", phone: "0555123456", price: 1000, createdAt: at(0), updatedAt: at(0) });
  await db.insert(schema.drivers).values({ id: "d1", firstName: "Ali", lastName: "Baba", phone: "0661000000", createdAt: at(0), updatedAt: at(0) });
  await db.insert(schema.activityLogs).values([
    log("a", 1),
    log("b", 2, { entityType: "customer", entityId: "c1", entityLabel: "Karim (old name)", actorId: "u2" }),
    log("c", 3, { entityId: "o1", entityLabel: null }),
    log("d", 3, { entityType: "driver", entityId: "d1", entityLabel: null }),
    log("e", 4, { entityType: "user", entityId: "nobody", entityLabel: null, actorId: "u2" }),
    log("f", 5, { entityType: "abandoned_order" }),
    log("g", 6, { entityType: "tool", entityLabel: "get_orders" }),
  ]);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("reading the log", () => {
  it("newest first, rows of one moment in a steady order, with the name kept or the name of today", async () => {
    const { status, body } = await read();
    expect(status).toBe(200);
    expect(body.data.map((row: { id: string }) => row.id)).toEqual(["g", "f", "e", "d", "c", "b", "a"]);
    expect(body).toMatchObject({ count: 7, next: null });
    const named = Object.fromEntries(body.data.map((row: any) => [row.id, [row.entityLabel, row.entityExists]]));
    expect(named).toEqual({ a: ["Name a", false], b: ["Karim (old name)", true], c: ["ORD-77", true], d: ["Ali Baba", true], e: [null, false], f: ["Name f", false], g: ["get_orders", false] });
    expect(body.data[0]).not.toHaveProperty("nameToday");
  });

  it("by who, by area, by kind and by time", async () => {
    expect(await ids("?actorId=u2")).toEqual(["e", "b"]);
    expect(await ids("?area=orders")).toEqual(["f", "c", "a"]);
    expect(await ids("?area=apps")).toEqual(["g"]);
    expect(await ids("?area=money")).toEqual([]);
    expect(await ids("?area=orders&actorId=u2")).toEqual([]);
    expect(await ids("?entityType=driver")).toEqual(["d"]);
    expect(await ids(`?from=${at(3)}&to=${at(5)}`)).toEqual(["e", "d", "c"]);
  });

  it("by the name of what was touched, the one kept or the one of today", async () => {
    expect(await ids("?search=old%20name")).toEqual(["b"]);
    expect(await ids("?search=%20ord-77%20")).toEqual(["c"]);
    expect(await ids("?search=ali&area=delivery")).toEqual(["d"]);
    expect(await ids("?search=ali&area=orders")).toEqual([]);
    expect(await ids("?search=%20")).toHaveLength(7);
    expect((await read(`?search=${"long%20name%20".repeat(9)}`)).status).toBe(200);
  });

  it("page after page, none twice and none missed while new ones are written", async () => {
    for (const [area, size] of [["", 2], ["&area=orders", 2], ["&area=orders", 1]] as const) {
      const everything = await ids(`?limit=100${area}`);
      const seen: string[] = [];
      let before = "";
      for (let page = 0; page < 9; page += 1) {
        const { body } = await read(`?limit=${size}${area}${before && `&before=${encodeURIComponent(before)}`}`);
        seen.push(...body.data.map((row: { id: string }) => row.id));
        await d1.db.insert(schema.activityLogs).values(log(`new-${area}-${page}`, 30 + page));
        before = body.next;
        if (!before) break;
        expect(body.data).toHaveLength(size);
      }
      expect(seen).toEqual(everything);
      await d1.raw.prepare("DELETE FROM activity_logs WHERE id LIKE 'new-%'").run();
    }
    expect(await ids("?limit=2&offset=2")).toEqual(["e", "d"]);
    expect(await ids("?limit=1&offset=1&area=orders")).toEqual(["c"]);
  });

  it("one member's rows by their id", async () => {
    const { body } = await read("/users/u2?limit=1");
    expect(body.data.map((row: { id: string }) => row.id)).toEqual(["e"]);
    expect((await read(`/users/u2?limit=1&before=${encodeURIComponent(body.next)}`)).body.data.map((row: { id: string }) => row.id)).toEqual(["b"]);
  });

  it("only an admin, and only what makes sense", async () => {
    expect((await read("", staff(["*"]))).status).toBe(403);
    expect((await read("/users/u1", staff(["*"]))).status).toBe(403);
    for (const query of ["?area=nowhere", "?before=x", "?from=yesterday", "?limit=101", "?limit=0"]) expect((await read(query)).status, query).toBe(400);
  });

  it("walks an index whichever way it is asked, never the whole table", async () => {
    const plan = async (filters: Parameters<typeof listActivityLogs>[1]) => (await plansOf(d1, (db) => listActivityLogs(db, filters))).join("\n");
    expect(await plan({})).toContain("activity_logs USING INDEX activity_logs_created");
    expect(await plan({ actorId: "u1" })).toContain("idx_activity_logs_actor_created");
    const area = await plan({ area: "products", before: { createdAt: at(3), id: "c" } });
    expect(area).toContain("idx_activity_logs_entity_created (entity_type=?");
    expect(area).not.toMatch(/SCAN activity_logs(?! USING)/);
  });
});

describe("the log's vocabulary", () => {
  it("every kind belongs to one area, and every area holds some", () => {
    expect(ACTIVITY_AREAS.flatMap(activityEntitiesOf).sort()).toEqual(Object.keys(ACTIVITY_ENTITIES).sort());
    for (const area of ACTIVITY_AREAS) expect(activityEntitiesOf(area).length, area).toBeGreaterThan(0);
  });

  it("no two names for one action, each written as subject.what_was_done", () => {
    const actions = Object.values(ACTIONS);
    expect(new Set(actions).size).toBe(actions.length);
    for (const action of actions) expect(action).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });

  it("each kind's name of today is read from a real table", async () => {
    for (const type of Object.keys(ACTIVITY_ENTITIES)) await d1.db.insert(schema.activityLogs).values(log(`kind-${type}`, 50, { entityType: type, entityId: "none", entityLabel: null }));
    for (const area of ACTIVITY_AREAS) expect((await listActivityLogs(d1.db, { area, from: at(50), to: at(51), search: "", actorId: "u1", before: { createdAt: at(50), id: "z" } })).rows).toHaveLength(activityEntitiesOf(area).length);
    const { rows } = await listActivityLogs(d1.db, { from: at(50), limit: 100 });
    expect(rows).toHaveLength(Object.keys(ACTIVITY_ENTITIES).length);
    expect(rows.every((row) => row.entityLabel === null && !row.entityExists)).toBe(true);
    await d1.raw.prepare("DELETE FROM activity_logs WHERE id LIKE 'kind-%'").run();
  });
});
