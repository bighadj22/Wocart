// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const seam = vi.hoisted(() => ({ calls: [] as Array<{ method: string; path: string; body: unknown }>, answer: (_path: string): unknown => null }));
vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: async (path: string, init: RequestInit = {}) => {
    seam.calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return seam.answer(path);
  },
}));
vi.mock("@/features/auth/components/RequireAuth", () => ({ useIdentity: () => ({ role: "admin", scopes: [] }), canScope: () => true }));

import { typeIn, until } from "@/test-utils/until";
import { ConfirmDialogProvider } from "@/components/ui";
import { CustomerGroupDetail } from "@/features/customer-groups/components/CustomerGroupDetail";
import { CustomerTagDetail } from "@/features/customer-tags/components/CustomerTagDetail";

const AMEL = { id: "c900", name: "Amel", phone: "0550000900" };
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.setItem("locale", "en");
  seam.calls = [];
  seam.answer = (path) => ({ success: true, data: path.startsWith("/api/customers?") ? [AMEL] : { id: "one", name: "VIP", color: "#111111", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", members: [], customers: [], memberCount: 0, customerCount: 0 } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it.each([
  ["group", <CustomerGroupDetail groupId="one" />, "exceptGroupId=one", "/api/customer-groups/one/members"],
  ["tag", <CustomerTagDetail tagId="one" />, "exceptTagId=one", "/api/customer-tags/one/assignments"],
])("a %s finds any customer of the store that is not in it yet, and adds them", async (_name, page, filter, address) => {
  await act(async () => root.render(<ConfirmDialogProvider>{page}</ConfirmDialogProvider>));
  const add = await until(() => [...document.querySelectorAll("button")].find((button) => /add customer|assign/i.test(button.textContent ?? "")));
  await act(async () => add.click());
  const field = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  await act(async () => field.focus());
  await typeIn(field, "amel");
  await until(() => seam.calls.some((call) => call.path.includes("search=amel")));
  expect(seam.calls.at(-1)!.path).toBe(`/api/customers?limit=20&offset=0&search=amel&${filter}`);
  const found = await until(() => document.querySelector<HTMLElement>('[role="option"] button'));
  await act(async () => found.click());
  await until(() => seam.calls.some((call) => call.method === "POST"));
  expect(seam.calls.find((call) => call.method === "POST")).toEqual({ method: "POST", path: address, body: { customerId: "c900" } });
});
