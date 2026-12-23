// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, press, show, words } from "@/test-utils/screen";
import { typeIn, until } from "@/test-utils/until";

const api = vi.hoisted(() => ({ quickSearch: vi.fn() }));
const me = vi.hoisted(() => ({ role: "staff", scopes: [] as string[] }));
vi.mock("@/features/search/api", () => api);
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/features/push/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("@/features/push/PushKeeper", () => ({ leaveThisBrowser: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: me.role, scopes: me.scopes, user: { id: "u1", name: "Nour", email: "n@example.com" } }),
  canScope: (_identity: unknown, scope: string) => me.scopes.includes(scope),
}));

import { DashboardTopbar } from "@/components/layout/Topbar";
import { GlobalSearch } from "./GlobalSearch";

const order = (id: string) => ({ id, orderNumber: `ORD-${id}`, customerName: "Karim", phone: "0555123456", stage: "unreachable", unansweredCalls: 2 });
const answer = {
  orders: { items: [order("1"), order("2")], more: true },
  customers: { items: [{ id: "c/1", name: "Karim", phone: "0555123456", wilayaId: 16, wilaya: "الجزائر" }], more: false },
  products: { items: [{ id: "p1", name: "Karim's robe", sku: "RB-1", status: "DRAFT", image: null }], more: false },
};
const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLAnchorElement>('[role="option"]')];
const lit = () => document.querySelector('[role="option"][aria-selected="true"]');
const key = (name: string) => act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));
const type = async (text: string) => {
  await act(async () => field().focus());
  await typeIn(field(), text);
};
const opened = vi.fn();
const follow = (event: MouseEvent) => {
  event.preventDefault();
  opened((event.target as Element).closest("a")?.getAttribute("href"));
};
const arrive = () => act(async () => void document.dispatchEvent(new Event("astro:after-swap")));
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  me.role = "staff";
  me.scopes = ["orders:read", "orders:create", "customers:read", "products:read"];
  api.quickSearch.mockResolvedValue(answer);
  assign = vi.fn();
  vi.spyOn(window.location, "assign").mockImplementation(assign as never);
  Element.prototype.scrollIntoView = vi.fn();
  document.addEventListener("click", follow);
});
afterEach(() => {
  clear();
  document.removeEventListener("click", follow);
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("what it shows", () => {
  it("orders, customers and products from the whole store, and the way to every match", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    expect(api.quickSearch).toHaveBeenCalledTimes(1);
    expect(api.quickSearch).toHaveBeenCalledWith("kar");
    expect(options().map((one) => one.getAttribute("href"))).toEqual(["/orders/1", "/orders/2", "/orders?search=kar", "/customers/c%2F1", "/products/p1"]);
    expect([...document.querySelectorAll('[role="group"]')].map((one) => one.getAttribute("aria-label"))).toEqual(["Orders", "Customers", "Products"]);
    expect(options()[0].textContent).toContain("Call 2");
    expect(options()[3].textContent).toContain("Alger");
    expect(options()[4].textContent).toContain("Draft");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("5 results");
  });

  it("the pages that match at once, before the store answers", async () => {
    api.quickSearch.mockReturnValue(new Promise(() => {}));
    await show(<GlobalSearch />);
    await type("prod");
    expect(options().map((one) => one.getAttribute("href"))).toContain("/products");
    expect(words()).toContain("Searching…");
    await key("Enter");
    expect(opened).toHaveBeenCalledWith("/products");
  });

  it("only the pages the member may open, and the settings to an admin", async () => {
    await show(<GlobalSearch />);
    await type("languages");
    await until(() => words().includes("Karim"));
    expect(words()).not.toContain("Languages");
    clear();
    me.role = "admin";
    await show(<GlobalSearch />);
    await type("languages");
    expect(options()[0].getAttribute("href")).toBe("/settings?section=languages");
    expect(options()[0].textContent).toContain("Settings");
  });

  it("a page inside another, and what the member may create", async () => {
    api.quickSearch.mockReturnValue(new Promise(() => {}));
    await show(<GlobalSearch />);
    await type("abandoned");
    expect(options()).toHaveLength(0);
    clear();
    me.scopes.push("abandoned_orders:read");
    await show(<GlobalSearch />);
    await type("abandoned");
    expect(options().map((one) => one.getAttribute("href"))).toEqual(["/orders/abandoned"]);
    await typeIn(field(), "new");
    expect(options().map((one) => one.getAttribute("href"))).toEqual(["/orders/new"]);
  });

  it("asks the store once for a word typed letter by letter", async () => {
    await show(<GlobalSearch />);
    await type("ka");
    await typeIn(field(), "kar");
    await typeIn(field(), "kari");
    await until(() => options().length === 5);
    expect(api.quickSearch.mock.calls).toEqual([["kari"]]);
  });

  it("marks only a product that is not on sale", async () => {
    const [product] = answer.products.items;
    api.quickSearch.mockResolvedValue({ products: { items: [product, { ...product, id: "p2", status: "ACTIVE" }], more: false } });
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 2);
    expect(options().map((one) => /Draft|Active/.exec(one.textContent!)?.[0])).toEqual(["Draft", undefined]);
  });

  it("asks nothing for one letter, and shows nothing", async () => {
    await show(<GlobalSearch />);
    await type(" k ");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(api.quickSearch).not.toHaveBeenCalled();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("says when nothing matches, and when the store did not answer", async () => {
    api.quickSearch.mockResolvedValue({ orders: { items: [], more: false } });
    await show(<GlobalSearch />);
    await type("zzz");
    await until(() => words().includes("Nothing matches “zzz”."));
    api.quickSearch.mockRejectedValue(new Error("offline"));
    await typeIn(field(), "zzzz");
    await until(() => words().includes("The search did not answer."));
    api.quickSearch.mockResolvedValue(answer);
    await typeIn(field(), "kar");
    await until(() => options().length === 5);
  });

  it("drops a late answer to an earlier word", async () => {
    let late!: (found: unknown) => void;
    api.quickSearch.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await show(<GlobalSearch />);
    await type("ka");
    await until(() => api.quickSearch.mock.calls.length === 1);
    api.quickSearch.mockResolvedValue({ products: answer.products });
    await typeIn(field(), "karim");
    await until(() => options().length === 1);
    await act(async () => late(answer));
    expect(options()).toHaveLength(1);
  });
});

describe("the keyboard", () => {
  it("lights the first, moves through every kind and around, and opens the one lit", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    expect(lit()).toBe(options()[0]);
    expect(field().getAttribute("aria-activedescendant")).toBe(options()[0].id);
    for (let n = 0; n < 3; n += 1) await key("ArrowDown");
    expect(lit()).toBe(options()[3]);
    for (let n = 0; n < 2; n += 1) await key("ArrowDown");
    expect(lit()).toBe(options()[0]);
    await key("ArrowUp");
    expect(lit()).toBe(options()[4]);
    await key("Enter");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith("/products/p1");
    expect(assign).not.toHaveBeenCalled();
  });

  it("starts from the first again when another word is typed", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    await key("ArrowDown");
    await typeIn(field(), "kari");
    await until(() => lit());
    expect(lit()).toBe(options()[0]);
  });

  it("Enter before the store answered opens the orders searched, never an answer to an earlier word", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    api.quickSearch.mockReturnValue(new Promise(() => {}));
    await typeIn(field(), "kari & co");
    expect(options()).toHaveLength(5);
    expect(lit()).toBeNull();
    await key("Enter");
    expect(assign).toHaveBeenCalledWith("/orders?search=kari%20%26%20co");
  });

  it("then goes to the customers for a member who sees no order, and nowhere without either", async () => {
    api.quickSearch.mockReturnValue(new Promise(() => {}));
    me.scopes = ["customers:read"];
    await show(<GlobalSearch />);
    await type("kar");
    await key("Enter");
    expect(assign).toHaveBeenLastCalledWith("/customers?search=kar");
    me.scopes = ["customers:read", "orders:read_assigned"];
    await typeIn(field(), "kari");
    await key("Enter");
    expect(assign).toHaveBeenLastCalledWith("/orders?search=kari");
    me.scopes = [];
    await typeIn(field(), "karim");
    await key("Enter");
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it("Enter with nothing found stays", async () => {
    api.quickSearch.mockResolvedValue({});
    await show(<GlobalSearch />);
    await type("zzz");
    await until(() => words().includes("Nothing matches"));
    await key("Enter");
    expect(assign).not.toHaveBeenCalled();
  });

  it("Escape closes the list and keeps what was typed; an arrow opens it again", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    await key("Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(field().value).toBe("kar");
    await key("ArrowDown");
    expect(lit()).toBe(options()[0]);
  });

  it("the pointer lights a line too, and leaving the field closes the list", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    await act(async () => void options()[2].dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
    expect(lit()).toBe(options()[2]);
    await key("ArrowDown");
    expect(lit()).toBe(options()[3]);
    await act(async () => field().blur());
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(field().value).toBe("kar");
  });

  it("starts empty and closed on the page it opened", async () => {
    await show(<GlobalSearch />);
    await type("kar");
    await until(() => options().length === 5);
    await arrive();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(field().value).toBe("");
    await act(async () => field().click());
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("Ctrl K brings the member to it", async () => {
    await show(<GlobalSearch />);
    expect(document.activeElement).not.toBe(field());
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, metaKey: true, bubbles: true })));
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true })));
    expect(document.activeElement).toBe(field());
  });
});

describe("on a phone", () => {
  it("takes the bar while it is used, ready to type, and gives it back", async () => {
    const onMenu = vi.fn();
    await show(<DashboardTopbar onMenu={onMenu} />);
    expect(field()).toBeNull();
    await press(button("Search"));
    expect(document.activeElement).toBe(field());
    expect(document.querySelector('[aria-label="Open menu"]')).toBeNull();
    await key("Escape");
    expect(field()).toBeNull();
    await press(button("Search"));
    await press(button("Close the search"));
    expect(field()).toBeNull();
    await press(button("Search"));
    await arrive();
    expect(field()).toBeNull();
  });
});
