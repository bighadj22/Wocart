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
type Page = { url: string; focus: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn>; postMessage: (message: unknown, ports: MessagePort[]) => void };
let windows: Page[];
let openWindow: ReturnType<typeof vi.fn>;

beforeEach(() => {
  on = {};
  shown = [];
  windows = [];
  openWindow = vi.fn();
  runInNewContext(source, {
    URL,
    MessageChannel,
    setTimeout,
    self: {
      skipWaiting: vi.fn(),
      location: { origin: ORIGIN },
      addEventListener: (type: string, handler: Handler) => (on[type] = handler),
      registration: { showNotification: async (title: string, options: Record<string, any>) => shown.push([title, options]) },
      clients: { matchAll: async () => windows, openWindow },
    },
  });
});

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
const tab = (path: string, rang: boolean | null = null): Page => ({ url: `${ORIGIN}${path}`, focus: vi.fn(), navigate: vi.fn(), postMessage: (_message, [port]) => rang !== null && port!.postMessage(rang) });
const hello = { json: () => ({ notification: { title: "Hello", tag: "e1" } }) };

describe("the service worker", () => {
  it("never stands between the dashboard and its server", () => {
    expect(Object.keys(on).sort()).toEqual(["install", "notificationclick", "push"]);
  });

  it("shows what the store wrote", async () => {
    const event = { id: "evt-1", type: "order.created", data: { order: { id: "o/1", number: "1024", total: { amount: "4500.00", currency: "DZD" } } } } as unknown as Parameters<typeof pushMessage>[0];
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
    windows = [{ ...tab("/orders"), postMessage: (message, [port]) => (told(message), port!.postMessage(true)) }];
    const event = { id: "evt-1", type: "order.callback_due", data: { order: { id: "o1", number: "1024", total: { amount: "4500.00", currency: "DZD" } } } } as unknown as Parameters<typeof pushMessage>[0];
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
    windows = answers.map((rang) => tab("/orders", rang));
    await push(hello);
    expect(shown).toEqual([["Hello", expect.objectContaining({ tag: "e1", silent })]]);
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
