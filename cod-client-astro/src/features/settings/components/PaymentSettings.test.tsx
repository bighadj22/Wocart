// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  choice: {} as { cashOnDelivery: boolean; online: { method: string; name: string; minimum: number; test: boolean }[] },
  refuse: [] as string[],
  unreadable: false,
  writes: [] as unknown[],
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
      if (path !== "/api/stores/me/payment-choice") throw new Error(`unexpected ${path}`);
      if (init.method !== "PUT") {
        if (server.unreadable) throw new ApiError("down", 500);
        return { success: true, data: server.choice };
      }
      const body = JSON.parse(String(init.body));
      server.writes.push(body);
      const code = server.refuse.shift();
      if (code) throw new ApiError("Refused in English", 409, code);
      server.choice = { ...server.choice, cashOnDelivery: body.cashOnDelivery };
      return { success: true, data: server.choice };
    }),
  };
});
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import { button, clear, press, show, words } from "@/test-utils/screen";
import { until } from "@/test-utils/until";
import { PaymentSettings } from "./PaymentSettings";

const CHARGILY = { method: "chargily", name: "Chargily", minimum: 50, test: false };
const cash = () => until(() => document.querySelector<HTMLButtonElement>('[role="switch"]'));
const save = () => press(button("Save changes"));

beforeEach(() => {
  Object.assign(server, { choice: { cashOnDelivery: true, online: [CHARGILY] }, refuse: [], unreadable: false, writes: [] });
  notifications.success.mockClear();
  notifications.error.mockClear();
});
afterEach(clear);

describe("how shoppers pay", () => {
  it("turns cash on delivery off, after saying what that means", async () => {
    await show(<PaymentSettings />);
    expect((await cash()).getAttribute("aria-checked")).toBe("true");
    expect(words()).not.toContain("only be able to pay online");
    await press(cash());
    expect(words()).toContain("When Chargily is down, or when an order is under");
    expect(words()).toContain("50");
    expect(words()).not.toContain("test key");
    expect(server.writes).toEqual([]);
    await save();
    await until(() => notifications.success.mock.calls.length);
    expect(server.writes).toEqual([{ cashOnDelivery: false }]);
    expect((await cash()).getAttribute("aria-checked")).toBe("false");
  });

  it("keeps cash on while nothing online is on, and says where to turn something on", async () => {
    server.choice = { cashOnDelivery: true, online: [] };
    await show(<PaymentSettings />);
    expect((await cash()).disabled).toBe(true);
    expect(words()).toContain("first turn on a payment app");
    expect(document.querySelector('a[href="/apps"]')).toBeTruthy();
  });

  it("never locks a store out of turning cash back on", async () => {
    server.choice = { cashOnDelivery: false, online: [] };
    await show(<PaymentSettings />);
    expect((await cash()).disabled).toBe(false);
    await press(cash());
    await save();
    await until(() => notifications.success.mock.calls.length);
    expect(server.writes).toEqual([{ cashOnDelivery: true }]);
  });

  it("warns that a test key moves no money", async () => {
    server.choice.online = [{ ...CHARGILY, test: true }];
    await show(<PaymentSettings />);
    await press(cash());
    expect(words()).toContain("Chargily uses a test key: no money moves.");
  });

  it("does not warn about a test key while another way takes real money, and names the lowest minimum", async () => {
    server.choice.online = [{ ...CHARGILY, test: true }, { method: "other", name: "Other", minimum: 20, test: false }];
    await show(<PaymentSettings />);
    await press(cash());
    expect(words()).not.toContain("no money moves");
    expect(words()).toMatch(/When Chargily and Other is down, or when an order is under\D+20\b/);
  });

  it("asks before going on with a theme it could not check, and goes on only when told to", async () => {
    server.refuse = ["STOREFRONT_NOT_CHECKED", "STOREFRONT_NOT_CHECKED"];
    await show(<PaymentSettings />);
    await press(cash());
    await save();
    await press(button("Cancel"));
    await until(async () => !(await button("Save changes")).disabled);
    expect(server.writes).toEqual([{ cashOnDelivery: false }]);
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    await save();
    await press(button("Turn cash off anyway"));
    await until(() => notifications.success.mock.calls.length);
    expect(server.writes.slice(1)).toEqual([{ cashOnDelivery: false }, { cashOnDelivery: false, uncheckedStorefront: true }]);
  });

  it("says when the theme only knows cash on delivery", async () => {
    server.refuse = ["STOREFRONT_TAKES_CASH_ONLY"];
    await show(<PaymentSettings />);
    await press(cash());
    await save();
    await until(() => notifications.error.mock.calls.length);
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining("Your theme only knows cash on delivery."));
  });

  it("reads the choice again when the last way to pay online was turned off meanwhile", async () => {
    await show(<PaymentSettings />);
    await press(cash());
    server.refuse = ["NO_WAY_TO_PAY"];
    server.choice = { cashOnDelivery: true, online: [] };
    await save();
    await until(() => words().includes("first turn on a payment app"));
    expect((await cash()).getAttribute("aria-checked")).toBe("true");
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining("No way to pay online is on."));
  });

  it("says any other failure in the member's language", async () => {
    server.refuse = ["SOMETHING_ELSE"];
    await show(<PaymentSettings />);
    await press(cash());
    await save();
    await until(() => notifications.error.mock.calls.length);
    expect(notifications.error).toHaveBeenCalledWith("Failed to save. Please try again.");
  });

  it("offers to read it again when it could not be read", async () => {
    server.unreadable = true;
    await show(<PaymentSettings />);
    await until(() => words().includes("Could not load store settings"));
    server.unreadable = false;
    await press(button("Retry"));
    expect(await cash()).toBeTruthy();
  });
});
