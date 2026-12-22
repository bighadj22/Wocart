// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ endpoint: null as string | null, publicKey: "KEY", next: 1, support: "ready" }));
vi.mock("./browser", () => {
  const current = () => (browser.endpoint ? { endpoint: browser.endpoint, keys: { p256dh: "p", auth: "a" }, fingerprint: `fp:${browser.endpoint}`, publicKey: browser.publicKey } : null);
  return {
    pushSupport: () => browser.support,
    deviceName: () => "Chrome · Android",
    currentSubscription: vi.fn(async () => current()),
    subscribe: vi.fn(async (key: string) => {
      if (!browser.endpoint || browser.publicKey !== key) Object.assign(browser, { endpoint: `e${browser.next++}`, publicKey: key });
      return current();
    }),
    unsubscribe: vi.fn(async () => void (browser.endpoint = null)),
  };
});

interface Device {
  id: string;
  userId: string;
  fingerprint: string;
  enabled: boolean;
  language: string;
}
const store = vi.hoisted(() => ({ me: "u1", publicKey: "KEY", devices: [] as Device[], calls: [] as string[], hangs: false }));
vi.mock("./api", () => ({
  myDevices: vi.fn(async () => (store.calls.push("list"), { publicKey: store.publicKey, devices: store.devices.filter((device) => device.userId === store.me) })),
  registerDevice: vi.fn(async ({ fingerprint }: { fingerprint: string }, _name: string, language: string, replaces?: string) => {
    store.calls.push("register");
    let device = store.devices.find((each) => each.id === replaces || each.fingerprint === fingerprint);
    if (!device) store.devices.push((device = { id: `d${store.devices.length + 1}`, userId: store.me, fingerprint, enabled: true, language }));
    return Object.assign(device, { userId: store.me, fingerprint, enabled: true, language });
  }),
  removeDevice: vi.fn((id: string) => {
    store.calls.push("remove");
    if (store.hangs) return new Promise(() => undefined);
    store.devices = store.devices.filter((device) => device.id !== id);
    return Promise.resolve();
  }),
}));

import { forgetOnSignOut, keepAgreed, turnOff, turnOn } from "./this-device";

let permission: NotificationPermission;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  permission = "granted";
  vi.stubGlobal("Notification", { get permission() { return permission; }, requestPermission: async () => permission });
  Object.assign(browser, { endpoint: null, publicKey: "KEY", next: 1, support: "ready" });
  Object.assign(store, { me: "u1", publicKey: "KEY", devices: [], calls: [], hangs: false });
});
const newTab = () => sessionStorage.clear();
const on = async () => {
  await turnOn("u1", "ar", "KEY");
  store.calls.length = 0;
};

describe("turning on and off", () => {
  it("does nothing when the person says no", async () => {
    permission = "denied";
    expect(await turnOn("u1", "ar", "KEY")).toBeNull();
    expect([browser.endpoint, store.devices, localStorage.length]).toEqual([null, [], 0]);
  });

  it("never uses again a subscription the push service ended", async () => {
    await on();
    const { id } = store.devices[0]!;
    store.devices[0]!.enabled = false;
    await turnOn("u1", "ar", "KEY", id);
    expect(store.devices).toMatchObject([{ id, enabled: true, fingerprint: "fp:e2" }]);
  });

  it("leaves nothing behind when turned off", async () => {
    await on();
    await turnOff(store.devices[0]!.id);
    expect([browser.endpoint, store.devices, localStorage.length]).toEqual([null, [], 0]);
  });
});

describe("while the member works", () => {
  it("asks the store nothing in a browser that takes no notifications, and once per tab in one that does", async () => {
    await keepAgreed("u1", "ar");
    expect(store.calls).toEqual([]);
    await on();
    await keepAgreed("u1", "ar");
    await keepAgreed("u1", "ar");
    expect(store.calls).toEqual(["list"]);
  });

  it.each(["replaced", "dropped"])("a subscription the browser %s is registered again as the same device", async (what) => {
    await on();
    const { id } = store.devices[0]!;
    browser.endpoint = what === "replaced" ? "renewed" : null;
    await keepAgreed("u1", "ar");
    expect(store.devices).toMatchObject([{ id, fingerprint: `fp:${browser.endpoint}` }]);
    newTab();
    store.calls.length = 0;
    await keepAgreed("u1", "ar");
    expect(store.calls).toEqual(["list"]);
  });

  it("one the push service gave up on gets a new subscription", async () => {
    await on();
    store.devices[0]!.enabled = false;
    await keepAgreed("u1", "ar");
    expect(store.devices).toMatchObject([{ enabled: true, fingerprint: "fp:e2" }]);
  });

  it("follows the store's key and the member's language", async () => {
    await on();
    store.publicKey = "NEW";
    await keepAgreed("u1", "ar");
    expect(browser.publicKey).toBe("NEW");
    await keepAgreed("u1", "fr");
    expect(store.devices).toMatchObject([{ language: "fr" }]);
  });

  it("one removed from another device stays off", async () => {
    await on();
    store.devices = [];
    await keepAgreed("u1", "ar");
    expect([browser.endpoint, store.devices, localStorage.length]).toEqual([null, [], 0]);
  });

  it("another member who signs in is told nothing of the first one's, nor turned on themselves", async () => {
    await on();
    store.me = "u2";
    await keepAgreed("u2", "ar");
    expect([browser.endpoint, localStorage.length]).toEqual([null, 0]);
    expect(store.calls).toEqual([]);
  });

  it("changes nothing once the person took the permission back", async () => {
    await on();
    permission = "denied";
    await keepAgreed("u1", "fr");
    expect(store.calls).toEqual([]);
  });
});

describe("signing out", () => {
  it("turns this browser off, and asks nothing when it was never on", async () => {
    await forgetOnSignOut();
    expect(store.calls).toEqual([]);
    await on();
    await forgetOnSignOut();
    expect([browser.endpoint, store.devices, localStorage.length]).toEqual([null, [], 0]);
  });

  it("is never held back by a server that does not answer", async () => {
    await on();
    store.hangs = true;
    vi.useFakeTimers();
    const leaving = forgetOnSignOut();
    await vi.advanceTimersByTimeAsync(3000);
    await leaving;
    vi.useRealTimers();
    expect(browser.endpoint).toBeNull();
  });
});
