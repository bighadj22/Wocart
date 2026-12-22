import { describe, expect, it } from "vitest";
import { isTold, type PushFacts, type PushMember } from "./audience";
import { PUSH_EVENTS, type PushEvent } from "./model";

const ME = "me";
const told = (member: Partial<PushMember>, facts: Partial<PushFacts> & Pick<PushFacts, "type">, wants: readonly PushEvent[] = PUSH_EVENTS) =>
  isTold({ id: ME, active: true, sees: "all", ...member }, wants, { actorId: null, assigneeId: null, ...facts });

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
