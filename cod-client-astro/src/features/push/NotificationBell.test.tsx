// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "react-hot-toast";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUSH_EVENTS, type OrderPushEvent } from "../../../../cod-shared/push/model";
import type { NoticeSubject, RecentNotice } from "../../../../cod-shared/push/recent";

const api = vi.hoisted(() => ({ apiFetch: vi.fn(), ApiError: class extends Error {} }));
vi.mock("@/lib/api", () => api);
const sound = vi.hoisted(() => ({ on: true, byDevice: false, ring: vi.fn(async () => true), playSound: vi.fn(async () => true) }));
vi.mock("./sound", () => ({ deviceRings: () => sound.byDevice, ring: sound.ring, playSound: sound.playSound, readyOnFirstPress: () => () => undefined, soundIsOn: () => sound.on, setSound: (on: boolean) => (sound.on = on) }));
const who = vi.hoisted(() => ({ identity: null as unknown }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ useIdentity: () => who.identity }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let bell: typeof import("./NotificationBell");
let ToastHost: typeof import("@/components/ui/ToastHost").ToastHost;
let host: HTMLDivElement;
let root: Root;
let log: RecentNotice[];
let hidden: boolean;
let toPage: ((event: unknown) => void) | undefined;
let focused: boolean;

const also = (subject: NoticeSubject) => log.push({ id: `e${log.length + 1}`, sequence: log.length + 1, occurredAt: new Date().toISOString(), ...subject });
const happens = (type: OrderPushEvent = "order.created") => also({ type, order: { id: `o${log.length + 1}`, number: `10${log.length + 1}`, total: { amount: "4500.00", currency: "DZD" } } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem("locale", "en");
  log = [];
  sound.on = true;
  sound.byDevice = false;
  hidden = false;
  focused = true;
  document.hasFocus = () => focused;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  vi.stubGlobal("navigator", { userAgent: "Windows", serviceWorker: { addEventListener: (_: string, listener: typeof toPage) => (toPage = listener), removeEventListener: () => (toPage = undefined) } });
  who.identity = { user: { id: "u1" }, role: "staff", scopes: ["orders:read"] };
  api.apiFetch.mockImplementation(async (path: string) => {
    const after = Number(new URL(path, "https://x").searchParams.get("after"));
    return { data: { notices: log.filter((notice) => notice.sequence > after).reverse(), cursor: log.length } };
  });
  bell = await import("./NotificationBell");
  ({ ToastHost } = await import("@/components/ui/ToastHost"));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => toast.remove());
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const open = async () => {
  act(() => root.render(<><bell.BellKeeper /><bell.NotificationBell /><bell.NotificationBell /><aside><ToastHost /></aside></>));
  await settle();
};
const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
const label = () => trigger().getAttribute("aria-label");
const press = () => act(async () => trigger().click());
const popups = () => [...host.querySelectorAll<HTMLElement>('aside [role="status"]')];
/** What `sw.js` tells the page; answers what the page says back. */
const arrives = async (id: string, event?: string) => {
  const postMessage = vi.fn();
  await act(async () => toPage!({ data: { type: "store-notification", id, event }, ports: [{ postMessage }] }));
  await settle();
  return postMessage.mock.calls[0]?.[0];
};
const panel = () => document.querySelector<HTMLElement>('[role="menu"]');
const aMinute = async () => {
  await act(async () => void vi.advanceTimersByTime(60_000));
  await settle();
};

describe("the bell", () => {
  it("is not there for a member who can be told of nothing, and asks the store nothing", async () => {
    who.identity = { user: { id: "u1" }, role: "staff", scopes: ["customers:read"] };
    await open();
    expect(trigger()).toBeNull();
    expect(api.apiFetch).not.toHaveBeenCalled();
  });

  it("starts with nothing new, however many orders there were before", async () => {
    happens();
    await open();
    expect(label()).toBe("Notifications");
    expect(sound.ring).not.toHaveBeenCalled();
    await press();
    expect(panel()!.textContent).toMatch(/New order.*101/);
  });

  it("counts and rings for an order that comes while the member works, asking only for what is new", async () => {
    happens();
    await open();
    happens("order.callback_due");
    await aMinute();
    expect(api.apiFetch).toHaveBeenLastCalledWith(`/api/push/recent?after=1&types=${PUSH_EVENTS.join(",")}`);
    expect(label()).toBe("Notifications, new: 1");
    expect(sound.ring).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ id: "e2", type: "order.callback_due" })]);
    expect([...host.querySelectorAll("button > span")].map((count) => count.textContent)).toEqual(["1", "1"]);
  });

  it("opened, shows what is new on top, linked to its order, and counts no more", async () => {
    await open();
    happens();
    await aMinute();
    await press();
    const link = panel()!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/orders/o1");
    expect(link.textContent).toMatch(/New order.*101.*4,500 DA/);
    expect(link.querySelector(".font-semibold")).not.toBeNull();
    expect(label()).toBe("Notifications");
    expect(localStorage.getItem("bell-seen:u1")).toBe("1");
  });

  it.each([
    ["shipment.delivery_failed", { type: "shipment.delivery_failed", order: { id: "o9", number: "109", total: { amount: "4500.00", currency: "DZD" } } }, "/orders/o9", /Delivery failed.*109 · 4,500 DA/],
    ["shipment.returned", { type: "shipment.returned", order: { id: "o9", number: "109", total: { amount: "4500.00", currency: "DZD" } } }, "/orders/o9", /Parcel back at the store.*109/],
    ["a review", { type: "review.submitted", review: { id: "r1", product: "Robe", rating: 4 } }, "/reviews", /New review.*4\/5 · Robe/],
    ["low stock", { type: "stock.low", stock: { productId: "p/1", name: "Robe", variantLabel: "Rouge", sku: "ROBE&1", inventory: 3 } }, "/products/stock?search=ROBE%261", /Low stock.*Robe \(Rouge\) · 3 left/],
    ["a product sold out", { type: "stock.low", stock: { productId: "p1", name: "Robe d'été", variantLabel: null, sku: null, inventory: 0 } }, "/products/stock?search=Robe+d%27%C3%A9t%C3%A9", /Out of stock.*Robe d'été$/],
    ["a checkout left", { type: "checkout.abandoned", checkout: { id: "a1", product: "Robe", products: 3, subtotal: { amount: "9000.00", currency: "DZD" } } }, "/orders/abandoned", /Abandoned order.*Robe \+2 · 9,000 DA/],
    ["a checkout left empty", { type: "checkout.abandoned", checkout: { id: "a1", product: null, products: 0, subtotal: null } }, "/orders/abandoned", /Abandoned order[^·+]*$/],
  ] satisfies [string, NoticeSubject, string, RegExp][])("%s says what it is about and opens it", async (_, subject, href, words) => {
    also(subject);
    await open();
    await press();
    const link = panel()!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(href);
    expect(link.textContent!.replace(/\u00a0|\u202f/g, " ")).toMatch(words);
  });

  it("is there for a member who sees no order but manages the products", async () => {
    who.identity = { user: { id: "u1" }, role: "staff", scopes: ["products:read"] };
    await open();
    expect(label()).toBe("Notifications");
  });

  it("keeps the latest thirty", async () => {
    await open();
    for (let i = 0; i < 40; i++) happens();
    await aMinute();
    await press();
    expect(panel()!.querySelectorAll('a[href^="/orders/"]')).toHaveLength(30);
  });

  it("tells of what came while the dashboard was closed, without a sound", async () => {
    localStorage.setItem("bell-seen:u1", "0");
    happens();
    happens();
    await open();
    expect(label()).toBe("Notifications, new: 2");
    expect(sound.ring).not.toHaveBeenCalled();
  });

  it("follows what was looked at in another tab", async () => {
    await open();
    happens();
    await aMinute();
    localStorage.setItem("bell-seen:u1", "1");
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: "bell-seen:u1" })));
    expect(label()).toBe("Notifications");
  });

  it("a failure keeps what it shows and is tried again", async () => {
    happens();
    await open();
    api.apiFetch.mockRejectedValueOnce(new Error("offline"));
    happens();
    await aMinute();
    expect(label()).toBe("Notifications");
    await aMinute();
    expect(label()).toBe("Notifications, new: 1");
  });

  it("never shows a member what was being read for another", async () => {
    let finish = () => {};
    happens();
    const theirs = { data: { notices: [...log], cursor: 1 } };
    api.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(theirs))));
    await open();
    log = [];
    who.identity = { user: { id: "u2" }, role: "staff", scopes: ["orders:read"] };
    act(() => root.render(<><bell.BellKeeper /><bell.NotificationBell /></>));
    await act(async () => finish());
    await settle();
    await press();
    expect(panel()!.textContent).toContain("Nothing yet");
  });

  it("the tab being looked at asks every minute, whatever the others did", async () => {
    await open();
    api.apiFetch.mockClear();
    await act(async () => void vi.advanceTimersByTime(59_000));
    localStorage.setItem("bell-polled", String(Date.now()));
    await act(async () => void vi.advanceTimersByTime(1_000));
    expect(api.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("a hidden tab leaves the asking to one that has just asked, and catches up when looked at", async () => {
    await open();
    hidden = true;
    api.apiFetch.mockClear();
    await act(async () => void vi.advanceTimersByTime(59_000));
    localStorage.setItem("bell-polled", String(Date.now()));
    await act(async () => void vi.advanceTimersByTime(1_000));
    expect(api.apiFetch).not.toHaveBeenCalled();
    hidden = false;
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(api.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("a notification that arrives is answered with whether the page rang, and shows at once, even during a read", async () => {
    await open();
    let finish = () => {};
    api.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ data: { notices: [], cursor: 0 } }))));
    await aMinute();
    happens();
    const postMessage = vi.fn();
    await act(async () => toPage!({ data: { type: "store-notification", id: "e1", event: "order.assigned" }, ports: [{ postMessage }] }));
    expect(sound.ring).toHaveBeenCalledWith([{ id: "e1", type: "order.assigned" }]);
    expect(postMessage).not.toHaveBeenCalled();
    await act(async () => finish());
    await settle();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ quiet: true, shown: true });
    expect(label()).toBe("Notifications, new: 1");
  });

  it("turning the sound on plays it, turning it off does not", async () => {
    await open();
    await press();
    const button = () => panel()!.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]')!;
    await act(async () => button().click());
    expect([sound.on, button().getAttribute("aria-checked")]).toEqual([false, "false"]);
    expect(sound.playSound).not.toHaveBeenCalled();
    await act(async () => button().click());
    expect(sound.on).toBe(true);
    expect(sound.playSound).toHaveBeenCalledTimes(1);
  });
});

describe("over the page", () => {
  it("shows an order as it comes, linked to it, and takes it down when it is opened or closed", async () => {
    await open();
    happens();
    expect(await arrives("e1", "order.created")).toEqual({ quiet: true, shown: true });
    const [popup] = popups();
    expect(popup!.textContent).toMatch(/New order.*101.*4,500 DA/);
    expect(popup!.querySelector("a")!.getAttribute("href")).toBe("/orders/o1");
    expect(label()).toBe("Notifications, new: 1");
    await act(async () => popup!.querySelector("button")!.click());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 250))));
    expect(popups()).toHaveLength(0);
    expect(label()).toBe("Notifications, new: 1");
  });

  it("needs no notifications turned on: it comes with the minute's reading too", async () => {
    await open();
    happens();
    await aMinute();
    expect(popups()).toHaveLength(1);
  });

  it("shows the newest three of many", async () => {
    await open();
    for (let count = 0; count < 5; count++) happens();
    await aMinute();
    expect(popups().map((popup) => /10\d/.exec(popup.textContent!)![0]).sort()).toEqual(["103", "104", "105"]);
    expect(label()).toBe("Notifications, new: 5");
  });

  it("leaves it to the system on a page nobody looks at, and does not repeat what was missed", async () => {
    await open();
    hidden = true;
    happens();
    expect(await arrives("e1", "order.created")).toEqual({ quiet: true, shown: false });
    happens();
    hidden = false;
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await settle();
    expect(popups()).toHaveLength(0);
    expect(label()).toBe("Notifications, new: 2");
    happens();
    await aMinute();
    expect(popups()).toHaveLength(1);
  });

  it("is left to a phone or Safari that shows its own, and still counted", async () => {
    sound.byDevice = true;
    await open();
    happens();
    expect(await arrives("e1", "order.created")).toEqual({ quiet: true, shown: false });
    happens();
    await aMinute();
    expect(popups()).toHaveLength(0);
    expect(label()).toBe("Notifications, new: 2");
    await press();
    expect(panel()!.querySelector('[role="menuitemcheckbox"]')).toBeNull();
  });

  it("lets the system show it too when the person is in another window", async () => {
    await open();
    focused = false;
    happens();
    expect(await arrives("e1", "order.created")).toEqual({ quiet: true, shown: false });
    expect(popups()).toHaveLength(1);
  });

  it("is taken down once the bell is opened", async () => {
    await open();
    happens();
    await aMinute();
    await press();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 250))));
    expect(popups()).toHaveLength(0);
  });
});

describe("a test", () => {
  it("shows over the page and in the bell with its number, and never in place of the system's own", async () => {
    await open();
    expect(await arrives("test-1")).toEqual({ quiet: true, shown: false });
    expect(popups()[0]!.textContent).toContain("Test notification");
    expect(label()).toBe("Notifications, new: 1");
    await arrives("test-1");
    expect(label()).toBe("Notifications, new: 1");
    await arrives("test-2");
    expect(label()).toBe("Notifications, new: 2");
    await press();
    expect(panel()!.querySelectorAll('a[href="/profile?section=notifications"] .font-semibold')).toHaveLength(2);
    expect(label()).toBe("Notifications");
  });

  it("is listed with the orders by time, stays after a reload, and is forgotten a day later", async () => {
    await open();
    happens();
    await aMinute();
    vi.setSystemTime(Date.now() + 1000);
    await arrives("test-1");
    await press();
    expect([...panel()!.querySelectorAll("a .font-semibold")].map((title) => title.textContent)).toEqual(["Test notification", "New order"]);
    const reload = async () => {
      act(() => root.unmount());
      vi.resetModules();
      bell = await import("./NotificationBell");
      root = createRoot(host);
      act(() => root.render(<><bell.BellKeeper /><bell.NotificationBell /></>));
      await settle();
      await press();
    };
    await reload();
    expect(label()).toBe("Notifications");
    expect(panel()!.textContent).toContain("Test notification");
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    await reload();
    expect(panel()!.textContent).not.toContain("Test notification");
    expect(panel()!.textContent).toContain("New order");
  });

  it("follows what another tab did with it, and is each member's own", async () => {
    await open();
    await arrives("test-1");
    const seen = JSON.parse(localStorage.getItem("bell-tests:u1")!).map((test: object) => ({ ...test, seen: true }));
    localStorage.setItem("bell-tests:u1", JSON.stringify(seen));
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: "bell-tests:u1" })));
    expect(label()).toBe("Notifications");
    who.identity = { user: { id: "u2" }, role: "staff", scopes: ["orders:read"] };
    act(() => root.render(<><bell.BellKeeper /><bell.NotificationBell /></>));
    await settle();
    await press();
    expect(panel()!.textContent).toContain("Nothing yet");
  });
});
