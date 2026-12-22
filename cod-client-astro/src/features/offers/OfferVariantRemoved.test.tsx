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
  offer: null as null | Record<string, unknown>,
  refuseToggle: false,
  product: "there" as "there" | "gone" | "unreachable",
  calls: [] as Array<{ method: string; path: string; body?: any }>,
}));
vi.mock("@/lib/api", () => {
  class ApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
      public category?: string,
      public context?: Record<string, unknown>,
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
      if (method === "GET" && path === "/api/offers") return { success: true, data: [server.offer], count: 1 };
      if (method === "GET" && path === "/api/offers/offer-1") return { success: true, data: server.offer };
      if (method === "PATCH" && path === "/api/offers/offer-1") {
        if (server.refuseToggle) throw new ApiError("Refused in English", 409, "OFFER_VARIANT_REMOVED", "conflict");
        server.offer = { ...server.offer, ...body, pausedReason: null, state: body.status === "active" ? "live" : "inactive" };
        return { success: true, data: server.offer };
      }
      if (method === "GET" && path === "/api/products/prod-1") {
        if (server.product === "gone") throw new ApiError("No such product", 404, "PRODUCT_NOT_FOUND");
        if (server.product === "unreachable") throw new ApiError("Down", 500);
        return { success: true, data: PRODUCT };
      }
      if (method === "GET" && path.startsWith("/api/products?")) return { success: true, data: [MUG], total: 1 };
      throw new Error(`unexpected ${method} ${path}`);
    }),
  };
});
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), flashSuccess: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import { typeIn, until } from "@/test-utils/until";
import OffersPageApp from "./components/OffersPageApp";
import OfferFormPageApp from "./components/OfferFormPageApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PRODUCT = {
  id: "prod-1",
  name: "Shirt",
  handle: "shirt",
  price: 2000,
  status: "ACTIVE",
  hasVariants: true,
  variants: [{ id: "var-red", variations: { Color: "Red" }, active: true, price: 2000, inventory: 5 }],
};
const MUG = { ...PRODUCT, id: "prod-250", name: "Mug", hasVariants: false, variants: [] };
const PAUSED = {
  id: "offer-1",
  name: "Gift with a shirt",
  status: "inactive",
  state: "inactive",
  pausedReason: "variant_removed",
  discountType: "free",
  triggerQuantity: 2,
  rewardQuantity: 1,
  tiers: [],
  startsAt: null,
  endsAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  triggerProduct: { id: "prod-1", name: "Shirt", handle: "shirt" },
  triggerVariant: null,
  rewardProduct: { id: "prod-1", name: "Shirt", handle: "shirt" },
  rewardVariant: null,
};
const ADMIN = { user: { id: "u1", name: "Amel", email: "amel@example.com" }, role: "admin", scopes: [] };

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  server.offer = { ...PAUSED };
  server.refuseToggle = false;
  server.product = "there";
  server.calls = [];
  notifications.success.mockClear();
  notifications.error.mockClear();
  session.knownIdentity.mockReturnValue(ADMIN);
  session.fetchIdentity.mockResolvedValue(ADMIN);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  }
};
const text = () => document.body.textContent ?? "";
const click = async (element: Element | null | undefined) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
  await settle();
};
const variantSelect = (anyValue: string) =>
  Array.from(document.querySelectorAll("select")).find((select) => Array.from(select.options).some((option) => option.value === anyValue))!;
const choose = async (select: HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
};
const save = () => click(Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Save"));
const menuItems = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
const openMenu = () => click(document.querySelector('button[aria-label^="Actions: Gift with a shirt"]'));

describe("an offer switched off because its variant was removed", () => {
  it("says so in the list, and its menu leads to choosing the variant instead of switching it on", async () => {
    await act(async () => root.render(<OffersPageApp />));
    await settle();
    expect(text()).toContain("Variant removed");

    await openMenu();
    const labels = menuItems().map((item) => item.textContent?.trim());
    expect(labels).toContain("Choose variant");
    expect(labels).not.toContain("Activate");
    const choose = menuItems().find((item) => item.textContent?.trim() === "Choose variant")!;
    expect(choose.getAttribute("href")).toBe("/offers/offer-1");
  });

  it("a switch refused because the list was stale says what to do", async () => {
    server.offer = { ...PAUSED, pausedReason: null };
    server.refuseToggle = true;
    await act(async () => root.render(<OffersPageApp />));
    await settle();
    await openMenu();
    await click(menuItems().find((item) => item.textContent?.trim() === "Activate"));
    expect(notifications.error).toHaveBeenCalledWith(
      "A variant this offer was locked to was removed. Open the offer, choose its variants again, then switch it on.",
    );
  });

  it("its form explains, and will not switch the offer on until its variants are chosen", async () => {
    await act(async () => root.render(<OfferFormPageApp offerId="offer-1" />));
    await settle();
    expect(text()).toContain("A variant this offer was locked to was removed, so it was switched off instead of applying to every variant.");
    expect(variantSelect("__any__").value).toBe("");
    expect(variantSelect("__default__").value).toBe("");

    await click(document.querySelector('[aria-labelledby="offer-active"]'));
    await save();
    expect(server.calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(text()).toContain("Choose a variant here before switching the offer on.");
  });

  it("saved while still off, it keeps the variants and the reason it was switched off", async () => {
    await act(async () => root.render(<OfferFormPageApp offerId="offer-1" />));
    await settle();
    await save();
    const patch = server.calls.find((call) => call.method === "PATCH");
    expect(patch?.body.status).toBe("inactive");
    expect(patch?.body).not.toHaveProperty("triggerVariantId");
    expect(patch?.body).not.toHaveProperty("rewardVariantId");
  });

  it("once each variant is chosen, “Any variant” included, they travel with the offer switched on", async () => {
    await act(async () => root.render(<OfferFormPageApp offerId="offer-1" />));
    await settle();
    await choose(variantSelect("__any__"), "__any__");
    await choose(variantSelect("__default__"), "var-red");
    await click(document.querySelector('[aria-labelledby="offer-active"]'));
    await save();
    const patch = server.calls.find((call) => call.method === "PATCH");
    expect(patch?.body).toMatchObject({ status: "active", triggerVariantId: null, rewardVariantId: "var-red" });
  });

  it("an offer the platform never switched off shows no notice", async () => {
    server.offer = { ...PAUSED, pausedReason: null };
    await act(async () => root.render(<OfferFormPageApp offerId="offer-1" />));
    await settle();
    expect(text()).not.toContain("was locked to was removed");
  });
});

describe("the products an offer names", () => {
  const open = async () => {
    await act(async () => root.render(<OfferFormPageApp offerId="offer-1" />));
    await settle();
  };
  const asked = () => server.calls.filter((call) => call.path.startsWith("/api/products")).map((call) => call.path);

  it("are read by themselves, the same one once", async () => {
    await open();
    expect(asked()).toEqual(["/api/products/prod-1"]);
    expect(text().match(/Shirt/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("any active product is found on the server and saved, without the old one's variant", async () => {
    server.offer = { ...PAUSED, pausedReason: null, triggerVariant: { id: "var-red" }, rewardVariant: { id: "var-red" } };
    await open();
    await click(document.querySelector('button[aria-label="Clear"]'));
    const field = document.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Trigger product"]')!;
    await act(async () => field.focus());
    await typeIn(field, "mug");
    await until(() => asked().at(-1)?.includes("search=mug"));
    expect(asked().at(-1)).toBe("/api/products?limit=20&offset=0&status=ACTIVE&search=mug");
    await click(await until(() => document.querySelector('[role="option"] button')));
    await save();
    expect(server.calls.find((call) => call.method === "PATCH")?.body).toMatchObject({ triggerProductId: "prod-250", triggerVariantId: null, rewardProductId: "prod-1", rewardVariantId: "var-red" });
  });

  it("one deleted since has to be chosen again", async () => {
    server.product = "gone";
    await open();
    await save();
    expect(text()).toContain("Please select a trigger product");
    expect(server.calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("one that could not be read stops the form instead of looking deleted", async () => {
    server.product = "unreachable";
    await open();
    expect(document.querySelector('input[role="combobox"]')).toBeNull();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });
});
