import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pushMessage } from "../../../../cod-shared/push/messages";

const ORIGIN = "https://app.acme.dz";
const source = readFileSync(resolve(__dirname, "../../../public/sw.js"), "utf8");
type Handler = (event: Record<string, unknown>) => void;
let on: Record<string, Handler>;
let shown: Array<[string, Record<string, any>]>;
type Answer = { quiet: boolean; shown: boolean };
type Page = { url: string; focused: boolean; focus: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn>; postMessage: (message: unknown, ports: MessagePort[]) => void };
let windows: Page[];
let openWindow: ReturnType<typeof vi.fn>;

const CHROME = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
const load = (userAgent: string) => {
  on = {};
  shown = [];
  windows = [];
  openWindow = vi.fn();
  runInNewContext(source, {
    URL,
    MessageChannel,
    setTimeout,
    self: {
      navigator: { userAgent },
      skipWaiting: vi.fn(),
      location: { origin: ORIGIN },
      addEventListener: (type: string, handler: Handler) => (on[type] = handler),
      registration: { showNotification: async (title: string, options: Record<string, any>) => shown.push([title, options]) },
      clients: { matchAll: async () => windows, openWindow },
    },
  });
};
beforeEach(() => load(CHROME));

const push = async (data: unknown) => {
  const waits: Promise<unknown>[] = [];
  on.push!({ data, waitUntil: (work: Promise<unknown>) => waits.push(work) });
  await Promise.all(waits);
  expect(waits).toHaveLength(1);
};
const click = async (navigate: unknown) => {
  const waits: Promise<unknown>[] = [];
  const close = vi.fn();
  on.notificationclick!({ notification: { close, data: { navigate } }, waitUntil: (work: Promise<unknown>) => waits.push(work) });
  await Promise.all(waits);
  expect(close).toHaveBeenCalled();
};
const tab = (path: string, answer: Answer | null = null, focused = false): Page => ({ url: `${ORIGIN}${path}`, focused, focus: vi.fn(), navigate: vi.fn(), postMessage: (_message, [port]) => answer && port!.postMessage(answer) });
const hello = { json: () => ({ notification: { title: "Hello", tag: "e1" } }) };

describe("the service worker", () => {
  it("never stands between the dashboard and its server", () => {
    expect(Object.keys(on).sort()).toEqual(["install", "notificationclick", "push"]);
  });

  it("shows what the store wrote", async () => {
    const event = { id: "evt-1", type: "order.created", data: { order: { id: "o/1", number: "1024", subtotal: { amount: "4100.00", currency: "DZD" }, deliveryFee: { amount: "400.00", currency: "DZD" }, total: { amount: "4500.00", currency: "DZD" } } } } as unknown as Parameters<typeof pushMessage>[0];
    const text = pushMessage(event, "ar", ORIGIN);
    await push({ json: () => JSON.parse(text) });
    expect(shown).toEqual([["🛒 طلب جديد رقم 1024", expect.objectContaining({ lang: "ar", dir: "rtl", tag: "evt-1", icon: "/icons/icon-192.png", data: { navigate: `${ORIGIN}/orders/o%2F1` } })]]);
  });

  it("always shows something, or browsers take the permission back", async () => {
    await push(null);
    await push({ json: () => JSON.parse("not json") });
    await push({ json: () => ({ web_push: 8030 }) });
    expect(shown.map(([title]) => title)).toEqual(["Wocart", "Wocart", "Wocart"]);
  });

  it("tells an open page which sound it is for", async () => {
    const told = vi.fn();
    windows = [{ ...tab("/orders"), postMessage: (message, [port]) => (told(message), port!.postMessage({ quiet: true, shown: false })) }];
    const event = { id: "evt-1", type: "order.callback_due", data: { order: { id: "o1", number: "1024", subtotal: { amount: "4100.00", currency: "DZD" }, deliveryFee: { amount: "400.00", currency: "DZD" }, total: { amount: "4500.00", currency: "DZD" } } } } as unknown as Parameters<typeof pushMessage>[0];
    await push({ json: () => JSON.parse(pushMessage(event, "en", ORIGIN)) });
    expect(told).toHaveBeenCalledWith({ type: "store-notification", id: "evt-1", event: "order.callback_due" });
  });

  it.each([
    ["no page is open", [], false],
    ["an open page rang", [false, true], true],
    ["one rang and another sleeps", [true, null], true],
    ["the open pages could not", [false, false], false],
    ["the open page sleeps", [null], false],
  ] as const)("makes one sound in all: when %s", async (_when, answers, silent) => {
    windows = answers.map((quiet) => tab("/orders", quiet === null ? null : { quiet, shown: false }));
    await push(hello);
    expect(shown).toEqual([["Hello", expect.objectContaining({ tag: "e1", silent })]]);
  });

  it.each([
    ["the page in use shows it and rang", CHROME, { quiet: true, shown: true }, 0],
    ["the page in use shows it in Firefox", "Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/150.0", { quiet: true, shown: true }, 0],
    ["Safari, which wants its own each time", "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15", { quiet: true, shown: true }, 1],
    ["the page shows it and could not ring", CHROME, { quiet: false, shown: true }, 1],
    ["the page in use does not show it", CHROME, { quiet: true, shown: false }, 1],
  ] as const)("is not shown twice to a person using the dashboard: %s", async (_when, userAgent, answer, times) => {
    load(userAgent);
    windows = [tab("/orders", answer, true)];
    await push(hello);
    expect(shown).toHaveLength(times);
  });

  it("makes one sound for a burst with the dashboard closed, and one for each test", async () => {
    const order = (id: string) => ({ json: () => ({ notification: { title: id, tag: id, data: { event: "order.assigned" } } }) });
    await Promise.all(["e1", "e2", "e3"].map((id) => push(order(id))));
    await push({ json: () => ({ notification: { title: "Test", tag: "test-1" } }) });
    expect(shown.map(([, { silent }]) => silent)).toEqual([false, true, true, false]);
  });

  it("waits for the page in use, though a hidden one rang first", async () => {
    const slow = tab("/orders", null, true);
    slow.postMessage = (_message, [port]) => void setTimeout(() => port!.postMessage({ quiet: true, shown: true }), 60);
    windows = [tab("/products", { quiet: true, shown: false }), slow];
    await push(hello);
    expect(shown).toEqual([]);
  });

  it("goes to the page when it is open, and opens it beside any other, whose work is never lost", async () => {
    windows = [tab("/products/p1/edit"), tab("/orders/o1")];
    await click(`${ORIGIN}/orders/o1`);
    expect(windows[1]!.focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    await click(`${ORIGIN}/orders/o2`);
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/orders/o2`);
    expect(windows[0]!.navigate).not.toHaveBeenCalled();
  });

  it("opens only this dashboard, whatever address the message has", async () => {
    await click("https://elsewhere.example/orders/o1");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/orders/o1`);
    await click(undefined);
    expect(openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/orders`);
  });
});
