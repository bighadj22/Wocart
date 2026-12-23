import { describe, expect, it } from "vitest";
import { SCOPES } from "../rbac/scopes";
import { isTold, pushMemberOf, toldTo, type PushFacts, type PushMember } from "./audience";
import { PUSH_EVENTS, type PushEvent } from "./model";

const ME = "me";
const told = (member: Partial<PushMember>, facts: Partial<PushFacts> & Pick<PushFacts, "type">, wants: readonly PushEvent[] = PUSH_EVENTS) =>
  isTold({ id: ME, active: true, sees: "all", reads: [], ...member }, wants, { actorId: null, assigneeId: null, ...facts });

describe("a new order", () => {
  it("is told to everyone who sees every order, whoever has it", () => {
    expect(told({}, { type: "order.created" })).toBe(true);
    expect(told({}, { type: "order.created", assigneeId: "someone" })).toBe(true);
  });

  it("is never told to a member who sees only their own orders, or none", () => {
    expect(told({ sees: "assigned" }, { type: "order.created" })).toBe(false);
    expect(told({ sees: "assigned" }, { type: "order.created", assigneeId: ME })).toBe(false);
    expect(told({ sees: "none" }, { type: "order.created" })).toBe(false);
  });

  it("given to the member at once is told once, as theirs", () => {
    expect(told({}, { type: "order.created", assigneeId: ME })).toBe(false);
    expect(told({}, { type: "order.assigned", assigneeId: ME })).toBe(true);
    expect(told({}, { type: "order.created", assigneeId: ME }, ["order.created"])).toBe(true);
  });
});

describe("an order given to someone", () => {
  it("is told to them alone", () => {
    expect(told({ sees: "assigned" }, { type: "order.assigned", assigneeId: ME })).toBe(true);
    expect(told({}, { type: "order.assigned", assigneeId: "someone" })).toBe(false);
  });
});

describe("a customer to call back", () => {
  it("is told to whoever has the order, or to those who see every order when nobody has it", () => {
    expect(told({ sees: "assigned" }, { type: "order.callback_due", assigneeId: ME })).toBe(true);
    expect(told({}, { type: "order.callback_due", assigneeId: "someone" })).toBe(false);
    expect(told({}, { type: "order.callback_due" })).toBe(true);
    expect(told({ sees: "assigned" }, { type: "order.callback_due" })).toBe(false);
  });
});

describe("what happens to a parcel", () => {
  it.each(["shipment.delivery_failed", "shipment.returned"] as const)("%s is told to whoever has the order and to those who see every order", (type) => {
    expect(told({}, { type, assigneeId: "someone" })).toBe(true);
    expect(told({ sees: "assigned" }, { type, assigneeId: ME })).toBe(true);
    expect(told({ sees: "assigned" }, { type, assigneeId: "someone" })).toBe(false);
    expect(told({ sees: "assigned" }, { type })).toBe(false);
    expect(told({ sees: "none", reads: ["stock.low"] }, { type, assigneeId: ME })).toBe(false);
  });
});

describe("a review, low stock and a checkout left", () => {
  it.each(["review.submitted", "stock.low", "checkout.abandoned"] as const)("%s is told by its own permission, whatever orders the member sees", (type) => {
    expect(told({ sees: "none", reads: [type] }, { type })).toBe(true);
    expect(told({ sees: "all", reads: [] }, { type })).toBe(false);
    expect(told({ reads: [type], active: false }, { type })).toBe(false);
    expect(told({ reads: [type] }, { type }, ["order.created"])).toBe(false);
  });

  it("low stock is told even to the member whose order caused it", () => {
    expect(told({ reads: ["stock.low"] }, { type: "stock.low", actorId: ME })).toBe(true);
    expect(told({ reads: ["review.submitted"] }, { type: "review.submitted", actorId: ME })).toBe(false);
  });
});

describe("what a member may ever be told", () => {
  const may = (role: string, ...scopes: string[]) => toldTo(pushMemberOf({ id: ME, role, scopes }));

  it("follows their permissions", () => {
    expect(may("admin")).toEqual([...PUSH_EVENTS]);
    expect(may("staff", SCOPES.ALL)).toEqual([...PUSH_EVENTS]);
    expect(may("staff")).toEqual([]);
    expect(may("staff", SCOPES.ORDERS_READ_ASSIGNED)).toEqual(["order.created", "order.assigned", "order.callback_due", "shipment.delivery_failed", "shipment.returned"]);
    expect(may("staff", SCOPES.PRODUCTS_READ)).toEqual(["stock.low"]);
    expect(may("staff", SCOPES.REVIEWS_READ, SCOPES.ABANDONED_ORDERS_READ)).toEqual(["review.submitted", "checkout.abandoned"]);
  });

  it("sees every order, their own, or none", () => {
    const sees = (...scopes: string[]) => pushMemberOf({ id: ME, role: "staff", scopes }).sees;
    expect([sees(SCOPES.ORDERS_READ), sees(SCOPES.ORDERS_READ, SCOPES.ORDERS_READ_ASSIGNED), sees(SCOPES.ORDERS_READ_ASSIGNED), sees(SCOPES.PRODUCTS_READ)]).toEqual(["all", "all", "assigned", "none"]);
  });
});

describe("nothing is told", () => {
  it("to whoever did it, to an inactive member, or of what was not chosen", () => {
    expect(told({}, { type: "order.created", actorId: ME })).toBe(false);
    expect(told({}, { type: "order.assigned", assigneeId: ME, actorId: ME })).toBe(false);
    expect(told({ active: false }, { type: "order.created" })).toBe(false);
    expect(told({ sees: "none" }, { type: "order.assigned", assigneeId: ME })).toBe(false);
    expect(told({}, { type: "order.created" }, ["order.callback_due"])).toBe(false);
    expect(told({}, { type: "order.confirmed" })).toBe(false);
  });
});
