// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, pick, press, show, words } from "@/test-utils/screen";
import { typeIn, until } from "@/test-utils/until";
import type { ActivityLog } from "../types";

const api = vi.hoisted(() => ({ listActivity: vi.fn() }));
const team = vi.hoisted(() => ({ listAllTeamMembers: vi.fn() }));
const me = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/features/activity/api", () => api);
vi.mock("@/features/team/api", () => team);
vi.mock("@/features/team/photos", () => ({ useMemberPhotos: () => new Map([["u1", "https://media.test/lina.webp"]]) }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children, useIdentity: () => ({ role: me.role, scopes: [], user: { id: "u1" } }), canScope: () => true }));

import ActivityPageApp from "./ActivityPageApp";
import { ActivityFeed } from "./ActivityFeed";

const NOW = new Date("2026-12-22T12:00:00.000Z");
let ids = 0;
const log = (createdAt: string, action: string, more: Partial<ActivityLog> = {}): ActivityLog => ({
  id: `l${++ids}`, actorId: "u1", actorName: "Lina", actorRole: "staff", action, entityType: "order", entityId: "o1", entityLabel: "ORD-1", entityExists: true, metadata: null, createdAt, ...more,
});
const TODAY = "2026-12-22T09:05:00.000Z";
const confirmed = () => log(TODAY, "order.status_changed", { metadata: JSON.stringify({ from: "new", to: "confirmed" }) });
const everything = { actorId: "", area: undefined, search: "" };
const asked = () => api.listActivity.mock.calls.at(-1)!;
const rows = () => [...document.querySelectorAll<HTMLElement>("li")].filter((row) => row.querySelector("time"));
const row = (text: string) => until(() => rows().find((one) => one.textContent?.includes(text)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  me.role = "admin";
  api.listActivity.mockResolvedValue({ rows: [confirmed()], next: null });
  team.listAllTeamMembers.mockResolvedValue([{ id: "u1", name: "Lina" }, { id: "u2", name: "Karim" }]);
});
afterEach(() => {
  clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("the store's activity", () => {
  it("says who did what, to what, what it changed and at what time, with the way to it", async () => {
    await show(<ActivityPageApp />, "/activity");
    const one = await row("ORD-1");
    expect(asked()).toEqual([everything, null]);
    expect(one.querySelector("p")!.textContent).toBe("Changed order status ORD-1");
    expect(one.querySelector("a")!.getAttribute("href")).toBe("/orders/o1");
    expect(one.textContent!.replace(/[\u2066-\u2069]/g, "")).toContain("Lina · Received → Confirmed");
    expect(one.querySelector("time")!.textContent).toBe("10:05");
    expect(one.querySelector("img")!.getAttribute("src")).toBe("https://media.test/lina.webp");
    expect(words()).not.toContain("Show older");
  });

  it("goes by day: today, yesterday, then dates", async () => {
    api.listActivity.mockResolvedValue({ rows: [confirmed(), log("2026-12-21T09:00:00.000Z", "order.created"), log("2026-12-03T09:00:00.000Z", "order.created")], next: null });
    await show(<ActivityPageApp />, "/activity");
    await row("ORD-1");
    expect([...document.querySelectorAll("h3")].map((title) => title.textContent)).toEqual(["Today", "Yesterday", "Dec 3, 2026"]);
  });

  it("what was done at once is one row: three names, then how many others; a name once", async () => {
    const orders = ["1", "2", "2", "3", "4", "5"].map((n) => log(TODAY, "order.assigned", { entityId: `o${n}`, entityLabel: `ORD-${n}`, metadata: JSON.stringify({ to: "u2", member: "Karim" }) }));
    api.listActivity.mockResolvedValue({ rows: orders, next: null });
    await show(<ActivityPageApp />, "/activity");
    const one = await row("ORD-1");
    expect(rows()).toHaveLength(1);
    expect(one.querySelector("p")!.textContent).toBe("Changed who follows an order ORD-1, ORD-2, ORD-3 +2 others");
    expect(one.querySelector("[data-detail]")!.textContent).toBe("Karim");
  });

  it("three are all named, with no others to count", async () => {
    api.listActivity.mockResolvedValue({ rows: ["1", "2", "3"].map((n) => log(TODAY, "order.archived", { entityId: `o${n}`, entityLabel: `ORD-${n}` })), next: null });
    await show(<ActivityPageApp />, "/activity");
    expect((await row("ORD-1")).querySelector("p")!.textContent).toMatch(/ORD-1, ORD-2, ORD-3$/);
  });

  it("the permissions of one save are one row too", async () => {
    const scopes = ["orders:read", "orders:update", "customers:read", "products:read"];
    api.listActivity.mockResolvedValue({ rows: scopes.map((scope) => log(TODAY, "user.scope_granted", { entityType: "user", entityId: "u2", entityLabel: "Karim", metadata: JSON.stringify({ scope }) })), next: null });
    await show(<ActivityPageApp />, "/activity");
    const one = await row("Karim");
    expect(one.querySelector("p")!.textContent).toBe("Granted permission Karim");
    expect(one.querySelector("[data-detail]")!.textContent).toBe("Orders: Read, Orders: Update, Customers: Read +1 other");
  });

  it("no link to what is gone, no name for what has none, and what an AI agent did is marked", async () => {
    api.listActivity.mockResolvedValue({ rows: [log(TODAY, "order.deleted", { entityExists: false, metadata: JSON.stringify({ via: "mcp" }) }), log("2026-12-22T08:00:00.000Z", "settings.updated", { entityType: "store", entityId: "s1", entityLabel: null })], next: null });
    await show(<ActivityPageApp />, "/activity");
    const gone = await row("ORD-1");
    expect(gone.querySelector("a")).toBeNull();
    expect(gone.textContent).toContain("AI agent");
    expect(rows()[1]!.querySelector("p")!.textContent).toBe("Changed the store's settings");
    expect(rows()[1]!.textContent).not.toContain("AI agent");
  });

  it("each filter asks the server, joins the others, and stays in the address", async () => {
    await show(<ActivityPageApp />, "/activity");
    await pick("Who", "KKarim");
    await pick("Part of the store", "Orders");
    await pick("When", "Yesterday");
    await typeIn(document.querySelector("input")!, " ORD");
    await typeIn(document.querySelector("input")!, " ORD-9 ");
    await until(() => asked()[0].search === "ORD-9");
    expect(api.listActivity.mock.calls.map(([query]) => query.search).filter(Boolean)).toEqual(["ORD-9"]);
    expect(asked()).toEqual([{ actorId: "u2", area: "orders", search: "ORD-9", from: "2026-12-20T23:00:00.000Z", to: "2026-12-21T23:00:00.000Z" }, null]);
    expect(window.location.search).toBe("?search=ORD-9&who=u2&area=orders&when=yesterday");
    await press(button("Clear filters"));
    await until(() => asked()[0].search === "");
    expect(asked()).toEqual([everything, null]);
    expect(window.location.search).toBe("");
    expect(words()).not.toContain("Clear filters");
  });

  it("opens as its address says", async () => {
    await show(<ActivityPageApp />, "/activity?who=u2&when=today");
    await row("ORD-1");
    expect(api.listActivity).toHaveBeenCalledTimes(1);
    expect(asked()).toEqual([{ ...everything, actorId: "u2", from: "2026-12-21T23:00:00.000Z" }, null]);
  });

  it("older rows come under the ones shown, from where they ended", async () => {
    api.listActivity.mockResolvedValueOnce({ rows: [confirmed()], next: "cursor" });
    api.listActivity.mockResolvedValueOnce({ rows: [log("2026-12-22T08:00:00.000Z", "order.created", { entityLabel: "ORD-0" })], next: null });
    await show(<ActivityPageApp />, "/activity");
    await press(button("Show older"));
    await row("ORD-0");
    expect(asked()).toEqual([everything, "cursor"]);
    expect(rows()).toHaveLength(2);
    expect(document.querySelectorAll("h3")).toHaveLength(1);
    expect(words()).not.toContain("Show older");
  });

  it("tells nothing yet from nothing found, and a failure from both", async () => {
    api.listActivity.mockResolvedValue({ rows: [], next: null });
    await show(<ActivityPageApp />, "/activity");
    await until(() => words().includes("Nothing yet"));
    await pick("Part of the store", "Delivery");
    await until(() => words().includes("No results found"));
    clear();
    api.listActivity.mockRejectedValueOnce(new Error("offline"));
    await show(<ActivityPageApp />, "/activity");
    await until(() => words().includes("Could not load the activity"));
    expect(words()).not.toMatch(/Nothing yet|No results/);
    expect(document.querySelector("[aria-busy]")).toBeNull();
    api.listActivity.mockResolvedValue({ rows: [confirmed()], next: null });
    await press(button("Retry"));
    await row("ORD-1");
    expect(words()).not.toContain("Could not load");
  });

  it("works without the members' names: only the choice of who is missing", async () => {
    team.listAllTeamMembers.mockRejectedValue(new Error("offline"));
    await show(<ActivityPageApp />, "/activity");
    await row("ORD-1");
    expect(document.querySelector('[aria-label="Who"]')).toBeNull();
  });

  it("is for admins: another member asks nothing and is told so", async () => {
    me.role = "staff";
    await show(<ActivityPageApp />, "/activity");
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(api.listActivity).not.toHaveBeenCalled();
  });
});

describe("one member's activity, on their page", () => {
  it("is theirs alone, says no name, and leaves the page's address as it is", async () => {
    await show(<ActivityFeed memberId="u7" />, "/team/u7?area=orders");
    const one = await row("ORD-1");
    expect(asked()).toEqual([{ ...everything, actorId: "u7" }, null]);
    expect(one.textContent).not.toContain("Lina");
    expect(one.querySelector("img")).toBeNull();
    expect(document.querySelector('[aria-label="Who"]')).toBeNull();
    expect(team.listAllTeamMembers).not.toHaveBeenCalled();
    await pick("When", "Today");
    await until(() => asked()[0].from);
    expect(asked()[0].actorId).toBe("u7");
    expect(window.location.search).toBe("?area=orders");
  });
});
