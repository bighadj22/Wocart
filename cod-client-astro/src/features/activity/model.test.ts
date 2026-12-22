import { describe, expect, it } from "vitest";
import { activityDays, activityViewFrom, activityViewSearch, isNarrowed, nearDay, pageOf, periodOf, WHOLE_LOG } from "./model";
import type { ActivityLog } from "./types";

let ids = 0;
const log = (createdAt: string, action = "order.created", more: Partial<ActivityLog> = {}): ActivityLog => ({
  id: `l${++ids}`, actorId: "u1", actorName: "Lina", actorRole: "staff", action, entityType: "order", entityId: "o1", entityLabel: "ORD-1", entityExists: true, metadata: null, createdAt, ...more,
});

describe("a view and its address", () => {
  it("say the same, both ways", () => {
    const address = "?search=ORD-1&who=u1&area=orders&when=week";
    const view = { search: "ORD-1", who: "u1", area: "orders", when: "week" } as const;
    expect(activityViewFrom(address)).toEqual(view);
    expect(activityViewSearch(view)).toBe(address);
  });

  it("the whole log has no address, and what an address does not know is left out", () => {
    expect(activityViewSearch({ ...WHOLE_LOG, search: "  " })).toBe("");
    expect(activityViewFrom("?area=kitchen&when=tomorrow")).toEqual(WHOLE_LOG);
    expect(isNarrowed(WHOLE_LOG)).toBe(false);
    expect(isNarrowed({ ...WHOLE_LOG, when: "today" })).toBe(true);
  });
});

it("a period is whole store days, today included: they start at 23:00 UTC", () => {
  const today = "2026-12-22";
  expect(periodOf("", today)).toEqual({});
  expect(periodOf("today", today)).toEqual({ from: "2026-12-21T23:00:00.000Z" });
  expect(periodOf("yesterday", today)).toEqual({ from: "2026-12-20T23:00:00.000Z", to: "2026-12-21T23:00:00.000Z" });
  expect(periodOf("week", today)).toEqual({ from: "2026-12-15T23:00:00.000Z" });
  expect(periodOf("month", today)).toEqual({ from: "2026-11-22T23:00:00.000Z" });
});

it("names today and yesterday, and no other day", () => {
  expect(["2026-12-22", "2026-12-21", "2026-12-20", "2026-12-23"].map((day) => nearDay(day, "2026-12-22"))).toEqual(["today", "yesterday", null, null]);
});

describe("the log by day", () => {
  const shape = (logs: ActivityLog[]) => activityDays(logs).map(({ day, entries }) => [day, entries.map((entry) => entry.logs.map((one) => one.id))]);

  it("a day is the store's: 23:30 UTC is already tomorrow", () => {
    const [late, early, before] = [log("2026-12-21T23:30:00.000Z"), log("2026-12-21T22:30:00.000Z"), log("2026-12-20T10:00:00.000Z")];
    expect(shape([late, early, before])).toEqual([["2026-12-22", [[late.id]]], ["2026-12-21", [[early.id]]], ["2026-12-20", [[before.id]]]]);
  });

  it("what one member did at once is one entry for each action, however the rows are mixed", () => {
    const at = "2026-12-22T10:00:00.000Z";
    const rows = [log(at, "user.scope_granted"), log(at, "user.scope_revoked"), log(at, "user.scope_granted"), log(at, "user.scope_granted", { actorId: "u2" }), log("2026-12-22T09:59:59.999Z", "user.scope_granted")];
    const [a, b, c, d, e] = rows.map((row) => row.id);
    expect(shape(rows)).toEqual([["2026-12-22", [[a, c], [b], [d], [e]]]]);
  });

  it("nothing done is no day", () => expect(activityDays([])).toEqual([]));
});

describe("where a thing opens", () => {
  const at = (entityType: string, entityId = "x1", entityExists = true) => pageOf({ entityType, entityId, entityExists });

  it("on its own page while it exists", () => {
    expect(at("order")).toBe("/orders/x1");
    expect(at("stock")).toBe("/products/x1");
    expect(at("menu")).toBe("/navigation?menu=x1");
    expect(at("user", "a/b")).toBe("/team/a%2Fb");
    expect(at("order", "x1", false)).toBeNull();
  });

  it("nowhere when it has no page: a review, the store, or a kind added later", () => {
    for (const type of ["review", "store", "spaceship"]) expect(at(type)).toBeNull();
  });

  it("an App opens though it has no record, unless this dashboard does not have it", () => {
    expect(at("app", "telegram", false)).toBe("/apps/telegram");
    expect(at("app", "gone", false)).toBeNull();
  });
});
