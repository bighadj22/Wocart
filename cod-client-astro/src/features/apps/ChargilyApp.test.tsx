// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => undefined),
  currentJwt: vi.fn(),
  refreshJwt: vi.fn(),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/lib/session", () => session);

const server = vi.hoisted(() => ({
  setup: null as null | Record<string, unknown>,
  refuse: null as null | string,
  unreadable: false,
  calls: [] as Array<{ method: string; path: string; body?: any }>,
}));
vi.mock("@/lib/api", () => {
  class ApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    apiFetch: vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      server.calls.push({ method, path, ...(body === undefined ? {} : { body }) });
      if (method !== "GET" && server.refuse) throw new ApiError("Refused in English", 409, server.refuse);
      if (method === "GET" && path === "/api/apps") return { success: true, data: [{ key: "chargily", category: "payments", status: server.setup ? "on" : "not_set_up" }] };
      if (method === "GET" && path === "/api/apps/chargily") {
        if (server.unreadable) throw new ApiError("down", 500);
        return { success: true, data: server.setup };
      }
      if (method === "PUT" && path === "/api/apps/chargily") {
        const live = body.secretKey ? body.secretKey.startsWith("live") : server.setup!.live;
        server.setup = { secretKeyMasked: "••••9xyz", live, feePayer: body.feePayer, enabled: body.enabled, confirmPaidOrders: body.confirmPaidOrders, createdAt: "2026-12-23T10:00:00.000Z", updatedAt: "2026-12-23T10:00:00.000Z" };
        return { success: true, data: server.setup };
      }
      if (method === "POST" && path === "/api/apps/chargily/test") return { success: true, data: body.secretKey === "bad" ? { ok: false, reason: "invalid_key" } : { ok: true, live: false } };
      if (method === "GET" && path === "/api/event-consumers") return { success: true, data: [] };
      throw new Error(`unexpected ${method} ${path}`);
    }),
  };
});
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import AppPageApp from "./components/AppPageApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SETUP = { secretKeyMasked: "••••9xyz", live: true, feePayer: "shopper", enabled: true, confirmPaidOrders: false, createdAt: "2026-12-23T10:00:00.000Z", updatedAt: "2026-12-23T10:00:00.000Z" };
const member = (role: "admin" | "staff", scopes: string[] = []) => ({ user: { id: "u2", name: "Samira", email: "samira@example.com" }, role, scopes });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  Object.assign(server, { setup: null, refuse: null, unreadable: false, calls: [] });
  notifications.success.mockClear();
  notifications.error.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => void (await vi.dynamicImportSettled()));
};
async function open(who = member("admin")) {
  session.knownIdentity.mockReturnValue(who);
  session.fetchIdentity.mockResolvedValue(who);
  await act(async () => root.render(<AppPageApp appKey="chargily" />));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((one) => one.textContent?.trim() === label);
const payer = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((one) => one.textContent?.startsWith(label))!;
const chosen = () => Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map((one) => one.textContent);
const keyInput = () => document.querySelector<HTMLInputElement>('input[aria-label="Secret key"]')!;
const click = async (element: Element | undefined) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
  await settle();
};
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(keyInput(), value);
    keyInput().dispatchEvent(new Event("input", { bubbles: true }));
  });
const writes = () => server.calls.filter((call) => call.method !== "GET");

describe("the Chargily App's page", () => {
  it("chooses no one to pay the fee, and saves nothing until the merchant has", async () => {
    await open();
    expect(text()).toContain("open Developers Corner");
    expect(chosen()).toEqual([]);
    await type("test_sk_mine");
    await click(button("Save changes"));
    expect(writes()).toEqual([]);
    expect(text()).toContain("Choose who pays Chargily's fee.");
  });

  it("saves the key, who pays the fee, and that paid orders confirm themselves", async () => {
    await open();
    await type(" test_sk_mine ");
    await click(payer("Half each"));
    await click(button("Save changes"));
    expect(writes()).toEqual([{ method: "PUT", path: "/api/apps/chargily", body: { secretKey: "test_sk_mine", feePayer: "shared", enabled: true, confirmPaidOrders: true } }]);
    expect(keyInput().value).toBe("");
    expect(keyInput().placeholder).toBe("••••9xyz");
    expect(text()).toContain("Your store uses a test key.");
    expect(text()).not.toContain("open Developers Corner");
  });

  it("keeps the stored key when none is typed", async () => {
    server.setup = SETUP;
    await open();
    expect(text()).toContain("Live key: real payments");
    expect(text()).not.toContain("Your store uses a test key.");
    expect(chosen()).toEqual([expect.stringContaining("The shopper")]);
    await click(payer("My store"));
    await click(button("Save changes"));
    expect(writes()[0]!.body).toEqual({ feePayer: "store", enabled: true, confirmPaidOrders: false });
  });

  it("tries a key before it is saved", async () => {
    await open();
    expect(button("Check key")!.disabled).toBe(true);
    await type("test_sk_mine");
    await click(button("Check key"));
    expect(writes()).toEqual([{ method: "POST", path: "/api/apps/chargily/test", body: { secretKey: "test_sk_mine" } }]);
    expect(text()).toContain("It is a test key: no money moves.");
    await type("bad");
    expect(text()).not.toContain("The key works.");
    await click(button("Check key"));
    expect(text()).toContain("Chargily does not accept this key.");
  });

  it.each([
    ["PAYMENT_KEY_REFUSED", "Chargily does not accept this key."],
    ["PAYMENTS_WAITING", "Shoppers are paying with this key right now."],
    ["NO_WAY_TO_PAY", "Your store takes online payments only."],
    ["EXTERNAL_API_FAILURE", "Chargily did not answer."],
  ])("says %s in the member's language", async (code, said) => {
    server.setup = SETUP;
    server.refuse = code;
    await open();
    await type("live_sk_other");
    await click(button("Save changes"));
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining(said));
    expect(keyInput().value).toBe("live_sk_other");
  });

  it.each([
    ["PAYMENTS_WAITING", "Shoppers are paying with this key right now."],
    ["NO_WAY_TO_PAY", "First turn cash on delivery back on"],
  ])("says why it cannot be removed: %s", async (code, said) => {
    server.setup = SETUP;
    await open();
    server.refuse = code;
    await click(button("Remove app"));
    await click(button("Remove"));
    expect(writes().at(-1)).toMatchObject({ method: "DELETE", path: "/api/apps/chargily" });
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining(said));
  });

  it("shows no empty form when the setup could not be read", async () => {
    server.setup = SETUP;
    server.unreadable = true;
    await open();
    expect(keyInput()).toBeNull();
    expect(button("Save changes")).toBeUndefined();
  });

  it("lets a member who may only look see it, and change nothing", async () => {
    server.setup = SETUP;
    await open(member("staff", ["chargily:read"]));
    expect(button("Save changes")).toBeUndefined();
    expect(document.querySelector("fieldset")!.disabled).toBe(true);
  });
});
