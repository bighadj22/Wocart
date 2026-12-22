// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentNotice } from "../../../../cod-shared/push/recent";

const api = vi.hoisted(() => ({ apiFetch: vi.fn(), ApiError: class extends Error {} }));
vi.mock("@/lib/api", () => api);
const sound = vi.hoisted(() => ({ on: true, ring: vi.fn(async () => true), playSound: vi.fn(async () => true) }));
vi.mock("./sound", () => ({ ring: sound.ring, playSound: sound.playSound, readyOnFirstPress: () => () => undefined, soundIsOn: () => sound.on, setSound: (on: boolean) => (sound.on = on) }));
const who = vi.hoisted(() => ({ identity: null as unknown }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ useIdentity: () => who.identity, canScope: (identity: { scopes: string[] } | null, scope: string) => identity?.scopes.includes(scope) ?? false }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let bell: typeof import("./NotificationBell");
let host: HTMLDivElement;
let root: Root;
let log: RecentNotice[];
let hidden: boolean;
let toPage: ((event: unknown) => void) | undefined;

const happens = (type: RecentNotice["type"] = "order.created") => {
  const sequence = log.length + 1;
  log.push({ id: `e${sequence}`, sequence, type, occurredAt: new Date().toISOString(), order: { id: `o${sequence}`, number: `10${sequence}`, total: { amount: "4500.00", currency: "DZD" } } });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem("locale", "en");
  log = [];
  sound.on = true;
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  vi.stubGlobal("navigator", { userAgent: "Windows", serviceWorker: { addEventListener: (_: string, listener: typeof toPage) => (toPage = listener), removeEventListener: () => (toPage = undefined) } });
  who.identity = { user: { id: "u1" }, scopes: ["orders:read"] };
  api.apiFetch.mockImplementation(async (path: string) => {
    const after = Number(new URL(path, "https://x").searchParams.get("after"));
    return { data: { notices: log.filter((notice) => notice.sequence > after).reverse(), cursor: log.length } };
  });
  bell = await import("./NotificationBell");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const open = async () => {
  act(() => root.render(<><bell.BellKeeper /><bell.NotificationBell /><bell.NotificationBell /></>));
  await settle();
};
const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
const label = () => trigger().getAttribute("aria-label");
const press = () => act(async () => trigger().click());
const panel = () => document.querySelector<HTMLElement>('[role="menu"]');
const aMinute = async () => {
  await act(async () => void vi.advanceTimersByTime(60_000));
  await settle();
};

describe("the bell", () => {
  it("is not there for a member who sees no order, and asks the store nothing", async () => {
    who.identity = { user: { id: "u1" }, scopes: ["products:read"] };
    await open();
    expect(host.innerHTML).toBe("");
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
    expect(api.apiFetch).toHaveBeenLastCalledWith("/api/push/recent?after=1");
    expect(label()).toBe("Notifications, new: 1");
    expect(sound.ring).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ id: "e2", type: "order.callback_due" })]);
    expect(host.textContent).toBe("11");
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
    who.identity = { user: { id: "u2" }, scopes: ["orders:read"] };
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
    expect(postMessage).toHaveBeenCalledWith(true);
    await act(async () => finish());
    await settle();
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
