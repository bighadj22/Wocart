// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Customer } from "@/features/customers/types";
import { button, clear, pick, press, show, words } from "@/test-utils/screen";
import { typeIn, until } from "@/test-utils/until";

const api = vi.hoisted(() => ({ listCustomers: vi.fn(), exportCustomers: vi.fn(), deleteCustomer: vi.fn() }));
const groups = vi.hoisted(() => ({ listAllCustomerGroups: vi.fn() }));
const tags = vi.hoisted(() => ({ listAllCustomerTags: vi.fn() }));
const me = vi.hoisted(() => ({ scopes: [] as string[] }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), flashSuccess: vi.fn() }));
vi.mock("@/features/customers/api", () => api);
vi.mock("@/features/customer-groups/api", () => groups);
vi.mock("@/features/customer-tags/api", () => tags);
vi.mock("@/features/geography/api", () => ({ listWilayas: vi.fn(async () => [{ id: 16, name: "Alger", nameAr: "الجزائر" }, { id: 31, name: "Oran", nameAr: "وهران" }]) }));
vi.mock("@/lib/notify", () => ({ notify }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: "staff", scopes: me.scopes, user: { id: "u1" } }),
  canScope: (_identity: unknown, scope: string) => me.scopes.includes(scope),
}));

vi.mock("@/lib/export", async (original) => ({ ...(await original<typeof import("@/lib/export")>()), saveFile: vi.fn() }));

import { saveFile } from "@/lib/export";
import { CustomersList } from "./CustomersList";

const customer = (id: string, more: Partial<Customer> = {}): Customer => ({
  id, name: id, phone: "0551234567", phone2: null, email: null, wilayaId: 16, communeId: null, wilaya: "الجزائر", commune: null, address: null,
  totalOrders: 2, totalSpent: 18000, createdAt: "2026-08-26T00:00:00.000Z", lastOrderAt: null, deliveryRecord: { orders: 2, delivered: 2, returned: 0 }, ...more,
});
const ALL = ["customers:read", "customers:create", "customers:update", "customers:delete", "customer_groups:read", "customer_tags:read"];
const first = { limit: 25, offset: 0, search: "", wilayaId: undefined, groupId: "", tagId: "", risky: false, sort: "created", direction: "desc" };
const asked = () => api.listCustomers.mock.calls.at(-1)![0];
const row = (name: string) => until(() => [...document.querySelectorAll<HTMLElement>("tbody tr")].find((one) => one.textContent?.includes(name)));

beforeEach(() => {
  me.scopes = ALL;
  api.listCustomers.mockResolvedValue({ data: [customer("Amina"), customer("Karim", { deliveryRecord: { orders: 4, delivered: 1, returned: 3 } }), customer("New", { totalOrders: 0, deliveryRecord: { orders: 0, delivered: 0, returned: 0 } })], total: 60 });
  groups.listAllCustomerGroups.mockResolvedValue([{ id: "g1", name: "VIP" }]);
  tags.listAllCustomerTags.mockResolvedValue([{ id: "t1", name: "Wholesale" }]);
});
afterEach(() => {
  clear();
  vi.resetAllMocks();
});

describe("the customer list", () => {
  it("asks the server for one page, newest first, and says how many there are in all", async () => {
    await show(<CustomersList />, "/customers");
    await row("Amina");
    expect(api.listCustomers).toHaveBeenCalledTimes(1);
    expect(asked()).toEqual(first);
    expect(words()).toContain("60 customers");
    await press(button("Next page"));
    await until(() => asked().offset === 25);
  });

  it("shows how often each one's parcels come back, and marks who often returns", async () => {
    await show(<CustomersList />, "/customers");
    const cells = async (name: string) => [...(await row(name)).querySelectorAll("td")].map((cell) => cell.textContent);
    expect((await cells("Amina"))[5]).toBe("0%");
    expect((await cells("Karim"))[5]).toBe("75%");
    expect((await cells("New"))[5]).toBe("—");
    expect((await cells("Amina"))[2]).toBe("Alger");
    expect((await row("Karim")).querySelector("[data-often-returns]")?.getAttribute("title")).toBe("Returned: 3 · Delivered: 1");
    expect(document.querySelectorAll("tbody [data-often-returns]")).toHaveLength(1);
    expect(document.querySelectorAll("a [data-often-returns]")).toHaveLength(1);
  });

  it("each filter asks the server, joins the others, and stays in the address", async () => {
    await show(<CustomersList />, "/customers");
    await pick("Wilaya", "31 · Oran");
    await pick("Group", "VIP");
    await pick("Tag", "Wholesale");
    await pick("Returns", "Often returns");
    await until(() => asked().risky === true);
    expect(asked()).toEqual({ ...first, wilayaId: 31, groupId: "g1", tagId: "t1", risky: true });
    expect(window.location.search).toBe("?wilaya=31&group=g1&tag=t1&risky=true");
    await press(button("Clear filters"));
    await until(() => asked().risky === false);
    expect(asked()).toEqual(first);
    expect(window.location.search).toBe("");
  });

  it("opens as its address says", async () => {
    await show(<CustomersList />, "/customers?search=ali&risky=true&order=spent_desc");
    await row("Amina");
    expect(api.listCustomers).toHaveBeenCalledTimes(1);
    expect(asked()).toEqual({ ...first, search: "ali", risky: true, sort: "spent" });
  });

  it("asks once for what was typed, not at every letter", async () => {
    await show(<CustomersList />, "/customers");
    await row("Amina");
    const field = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder^="Search"]')!;
    for (const typed of ["k", "ka", "kar "]) await typeIn(field, typed);
    await until(() => asked().search === "kar");
    expect(api.listCustomers).toHaveBeenCalledTimes(2);
  });

  it("orders by a pressed column, and by a choice on a phone", async () => {
    await show(<CustomersList />, "/customers");
    await press(button("Total spent"));
    await until(() => asked().sort === "spent");
    expect(asked().direction).toBe("desc");
    await pick("Sort by", "Name, A to Z");
    await until(() => asked().sort === "name");
    expect(asked().direction).toBe("asc");
  });

  it("keeps the order when the filters are cleared", async () => {
    await show(<CustomersList />, "/customers?tag=t1&order=orders_desc");
    await press(button("Clear filters"));
    await until(() => asked().tagId === "");
    expect(asked().sort).toBe("orders");
  });

  it("offers only the filters the member may read and the store has", async () => {
    me.scopes = ["customers:read", "customer_tags:read"];
    tags.listAllCustomerTags.mockResolvedValue([]);
    await show(<CustomersList />, "/customers");
    await row("Amina");
    await until(() => document.querySelector('button[aria-label="Wilaya"]'));
    expect(groups.listAllCustomerGroups).not.toHaveBeenCalled();
    for (const label of ["Group", "Tag", "Delete", "Edit"]) expect(document.querySelector(`[aria-label="${label}"]`), label).toBeNull();
  });

  it("deletes only a customer with no order, once accepted, then reads the page again", async () => {
    api.deleteCustomer.mockResolvedValue(undefined);
    await show(<CustomersList />, "/customers");
    expect((await button("Delete", await row("Amina"))).disabled).toBe(true);
    await press(button("Delete", await row("New")));
    expect(api.deleteCustomer).not.toHaveBeenCalled();
    await press(button("Delete", await until(() => document.querySelector('[role="alertdialog"], [role="dialog"]'))));
    await until(() => api.listCustomers.mock.calls.length === 2);
    expect(api.deleteCustomer).toHaveBeenCalledWith("New");
    expect(notify.success).toHaveBeenCalledWith("Customer deleted");
  });

  it("deletes nobody when the question is refused", async () => {
    await show(<CustomersList />, "/customers");
    await press(button("Delete", await row("New")));
    await press(button("Cancel"));
    await until(() => !document.querySelector('[role="alertdialog"], [role="dialog"]'));
    expect(api.deleteCustomer).not.toHaveBeenCalled();
  });

  it("says why a customer could not be deleted, and shows the store as it is now", async () => {
    api.deleteCustomer.mockRejectedValue(Object.assign(new Error("no"), { code: "CUSTOMER_HAS_ORDERS" }));
    await show(<CustomersList />, "/customers");
    await press(button("Delete", await row("New")));
    await press(button("Delete", await until(() => document.querySelector('[role="alertdialog"], [role="dialog"]'))));
    await until(() => api.listCustomers.mock.calls.length === 2);
    expect(notify.error).toHaveBeenCalledWith("Cannot delete customer with existing orders");
    expect(notify.success).not.toHaveBeenCalled();
  });

  it("tells an empty store from a search that finds nobody", async () => {
    api.listCustomers.mockResolvedValue({ data: [], total: 0 });
    await show(<CustomersList />, "/customers");
    await until(() => words().includes("No customers yet"));
    await pick("Returns", "Often returns");
    await until(() => words().includes("No results found"));
    expect(words()).not.toContain("No customers yet");
  });

  it("says when the customers could not be read, and tries again", async () => {
    api.listCustomers.mockRejectedValueOnce(new Error("offline"));
    await show(<CustomersList />, "/customers");
    await press(button("Retry"));
    await row("Amina");
    expect(words()).not.toContain("Could not load customer data");
  });

  it("reads nothing for a member who may not see customers", async () => {
    me.scopes = [];
    await show(<CustomersList />, "/customers");
    expect(api.listCustomers).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe("its file", () => {
  it("holds every customer the list is narrowed to, whatever page is open", async () => {
    api.exportCustomers.mockResolvedValue({ rows: [customer("Amina")], next: null, total: 1 });
    await show(<CustomersList />, "/customers?search=%20ami%20&wilaya=16&group=g1&risky=true&sort=spent");
    await row("Amina");
    await press(button("Export customers"));
    expect(words()).toContain("with your search and filters");
    await press(button("Download"));
    await until(() => vi.mocked(saveFile).mock.calls.length === 1);
    expect(api.exportCustomers.mock.calls).toEqual([[{ search: "ami", wilayaId: 16, groupId: "g1", tagId: "", risky: true }, null]]);
    expect(vi.mocked(saveFile).mock.calls[0]![1]).toMatch(/^customers-\d{4}-\d\d-\d\d\.xlsx$/);
  });

  it("is not offered when there is nobody to put in it", async () => {
    api.listCustomers.mockResolvedValue({ data: [], total: 0 });
    await show(<CustomersList />, "/customers");
    await until(() => words().includes("No customers"));
    expect((await button("Export customers")).disabled).toBe(true);
  });
});
