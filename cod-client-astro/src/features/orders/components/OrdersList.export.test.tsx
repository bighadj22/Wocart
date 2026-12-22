// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { button, clear, press, show, words } from "@/test-utils/screen";
import { until } from "@/test-utils/until";

const api = vi.hoisted(() => ({ listOrders: vi.fn(), exportOrders: vi.fn(), getOrderStageCounts: vi.fn(), listDeliveryCompanies: vi.fn(async () => []), listDrivers: vi.fn(async () => []) }));
const me = vi.hoisted(() => ({ scopes: [] as string[] }));
vi.mock("@/features/orders/api", () => api);
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/features/confirmation/api", () => ({ getTeam: vi.fn(async () => null) }));
vi.mock("@/features/geography/api", () => ({ listWilayas: vi.fn(async () => []) }));
vi.mock("@/features/orders/components/OrderRow", () => ({ OrderDesktopRow: () => null, OrderMobileCard: () => null }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ useIdentity: () => ({ role: "staff", scopes: me.scopes, user: { id: "u1" } }), canScope: (_: unknown, scope: string) => me.scopes.includes(scope) }));
vi.mock("@/lib/export", async (original) => ({ ...(await original<typeof import("@/lib/export")>()), saveFile: vi.fn() }));

import { saveFile } from "@/lib/export";
import { OrdersList } from "./OrdersList";

const order = { id: "o1", orderNumber: "ORD-1", createdAt: "2026-12-22T09:00:00.000Z", stage: "new", deliveryType: "home", unansweredCalls: 0, price: 100, deliveryFee: 0, lines: [] };

beforeEach(() => {
  me.scopes = ["orders:read"];
  api.listOrders.mockResolvedValue({ orders: [order], nextCursor: null });
  api.getOrderStageCounts.mockResolvedValue({ stages: [], needsAttention: 0, archived: 0, callbacks: 0, callbacksDue: 0, noAnswer: { call1: 0, call2: 0, call3OrMore: 0 } });
});
afterEach(() => {
  clear();
  vi.clearAllMocks();
});

it("the file holds every order the open queue and its filters leave, page after page", async () => {
  api.exportOrders.mockResolvedValueOnce({ rows: [order], next: "n", total: 2 }).mockResolvedValueOnce({ rows: [order], next: null, total: null });
  await show(<OrdersList />, "/orders?view=to_confirm&search=karim&samePhone=true");
  await until(async () => !(await button("Export orders")).disabled);
  await press(button("Export orders"));
  expect(words()).toContain("with your search and filters");
  await press(button("Download"));
  await until(() => vi.mocked(saveFile).mock.calls.length === 1);
  const listed = api.listOrders.mock.lastCall![0];
  expect(listed).toMatchObject({ search: "karim", samePhone: true, stages: expect.arrayContaining(["new"]) });
  expect(api.exportOrders.mock.calls).toEqual([[{ ...listed, cursor: null }], [{ ...listed, cursor: "n" }]]);
});

it.each(["view=to_ship", "samePhone=true"])("a queue or a filter alone narrows the list too: %s", async (query) => {
  await show(<OrdersList />, `/orders?${query}`);
  await until(async () => !(await button("Export orders")).disabled);
  await press(button("Export orders"));
  expect(words()).toContain("What this list shows now");
});

it("the whole list is everything, and none is no file", async () => {
  await show(<OrdersList />, "/orders");
  await until(async () => !(await button("Export orders")).disabled);
  await press(button("Export orders"));
  expect(words()).toContain("Everything on this list");
  clear();
  api.listOrders.mockResolvedValue({ orders: [], nextCursor: null });
  await show(<OrdersList />, "/orders");
  await until(() => api.listOrders.mock.calls.length > 1);
  expect((await button("Export orders")).disabled).toBe(true);
});

it("is not for a member who sees only their own orders", async () => {
  me.scopes = ["orders:read_assigned"];
  await show(<OrdersList />, "/orders");
  await until(() => api.listOrders.mock.calls.length > 0);
  expect(document.querySelector('[aria-label="Export orders"]')).toBeNull();
});
