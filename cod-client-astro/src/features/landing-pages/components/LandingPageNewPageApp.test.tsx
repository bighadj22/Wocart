// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const seam = vi.hoisted(() => ({ listProducts: vi.fn(), createLandingPage: vi.fn() }));
vi.mock("@/features/products/api", () => ({ listProducts: seam.listProducts }));
vi.mock("@/features/landing-pages/api", () => ({ createLandingPage: seam.createLandingPage }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ RequireAuth: ({ children }: { children: React.ReactNode }) => children, useIdentity: () => ({}), canScope: () => true }));

import { typeIn, until } from "@/test-utils/until";
import LandingPageNewPageApp from "./LandingPageNewPageApp";

const CATALOG = Array.from({ length: 130 }, (_, n) => ({ id: `p${n}`, name: `Shoe ${n}`, price: 1000, images: [] }));
let root: Root;
let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.includes(text));
const press = async (text: string) => {
  await act(async () => button(text)!.click());
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.setItem("locale", "en");
  seam.listProducts.mockImplementation(async ({ search, limit, offset }: { search: string; limit: number; offset: number }) => ({ data: CATALOG.filter(({ name }) => name.includes(search)).slice(offset, offset + limit) }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<LandingPageNewPageApp />));
  await until(() => button("Shoe 0"));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

it("shows more products until the last one", async () => {
  expect(button("Shoe 23")).toBeTruthy();
  expect(button("Shoe 24")).toBeUndefined();
  for (let pages = 0; button("Show more products"); pages += 1) {
    expect(pages).toBeLessThan(6);
    await press("Show more products");
    await until(() => button(`Shoe ${Math.min(24 * (pages + 2), 130) - 1}`));
  }
  expect(button("Shoe 129")).toBeTruthy();
  expect(host.textContent!.split("Shoe ").length - 1).toBe(130);
});

it("finds a product past the first pages, and makes its page", async () => {
  seam.createLandingPage.mockReturnValue(new Promise(() => {}));
  await typeIn(host.querySelector<HTMLInputElement>('input[type="search"]')!, "Shoe 127");
  await until(() => button("Shoe 127"));
  expect(button("Show more products")).toBeUndefined();
  await press("Shoe 127");
  expect(seam.createLandingPage).toHaveBeenCalledWith({ name: "Shoe 127", productId: "p127" });
});

it("keeps the products shown when the next page fails, and reads it again", async () => {
  seam.listProducts.mockRejectedValueOnce(new Error("offline"));
  await press("Show more products");
  await until(() => host.querySelector('[role="alert"]'));
  expect(button("Shoe 23")).toBeTruthy();
  await press("Retry");
  await until(() => button("Shoe 47"));
  expect(host.querySelector('[role="alert"]')).toBeNull();
});
