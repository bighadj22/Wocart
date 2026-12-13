/**
 * Every order form goes through the SDK's door: the checkout key (the same
 * one while the shopper changes nothing, a new one once they change a field),
 * the visit's landing page, and the checkout recorded for a callback — the
 * basket checkout as the basket, a product's form as its product. No other
 * form is touched.
 */

/// <reference types="vitest/globals" />

import { bindCheckoutForms } from "../checkout-form";
import { addLine, clearCart } from "../cart";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function page(): void {
  document.body.innerHTML = `
    <form method="POST" action="/_actions/placeOrder" class="order-form" data-checkout>
      <input name="customerName" value="" />
      <input name="phone" value="" />
      <input type="hidden" name="productId" value="robe" />
      <input type="hidden" name="productName" value="Robe" />
      <input type="hidden" name="pricePerUnit" value="3000" />
      <input type="hidden" name="landingPageSlug" value="" />
    </form>
    <form method="POST" action="/_actions/placeOrder" id="checkout-form" data-checkout="basket">
      <input name="customerName" value="" />
      <input name="phone" value="" />
      <input type="hidden" name="items" value="" />
    </form>
    <form method="POST" action="/_actions/lookupOrder" id="track">
      <input name="orderNumber" value="C-1" />
    </form>`;
}

/** A submission's entries, as a browser builds them: happy-dom has no `formdata` event, so it is fired here. */
function submission(selector: string) {
  const form = document.querySelector<HTMLFormElement>(selector)!;
  const formData = new FormData(form);
  form.dispatchEvent(Object.assign(new Event("formdata"), { formData }));
  return formData;
}
const keyOf = (selector: string) => submission(selector).get("checkoutKey");

function type(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

let unbind: () => void;
let posted: Array<Record<string, unknown>>;
let beaconed: Array<Record<string, unknown>>;
beforeEach(() => {
  sessionStorage.clear();
  clearCart();
  posted = [];
  beaconed = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    posted.push(JSON.parse(String(init.body)));
    return new Response(null, { status: 204 });
  }));
  vi.spyOn(navigator, "sendBeacon").mockImplementation((_url, body) => {
    void (body as Blob).text().then((text) => beaconed.push(JSON.parse(text)));
    return true;
  });
  page();
  unbind = bindCheckoutForms();
});
afterEach(() => {
  unbind();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("puts a key on every order form's submission, each its own", () => {
  const product = keyOf(".order-form");
  const basket = keyOf("#checkout-form");
  expect(product).toMatch(UUID);
  expect(basket).toMatch(UUID);
  expect(product).not.toBe(basket);
});

it("keeps it while nothing changes, and draws a new one once a field changes", () => {
  const first = keyOf(".order-form");
  expect(keyOf(".order-form")).toBe(first);
  type(".order-form [name=customerName]", "Amel K.");
  const second = keyOf(".order-form");
  expect(second).not.toBe(first);
  expect(keyOf(".order-form")).toBe(second);
});

it("credits the visit's landing page to an order placed from any form", () => {
  sessionStorage.setItem("wocart:landing", "robe-promo");
  expect(submission(".order-form").get("landingPageSlug")).toBe("robe-promo");
  expect(submission("#checkout-form").get("landingPageSlug")).toBe("robe-promo");
});

it("records the basket checkout as the basket, and a product's form as its product", async () => {
  vi.useFakeTimers();
  unbind();
  addLine({ productId: "sac", productName: "Sac", variantId: null, variantLabel: null, quantity: 2, unitPrice: 1000 });
  unbind = bindCheckoutForms();
  type("#checkout-form [name=customerName]", "Amel Kaci");
  type("#checkout-form [name=phone]", "0551234567");
  await vi.advanceTimersByTimeAsync(3000);
  expect(posted.at(-1)).toMatchObject({ items: [{ productId: "sac", quantity: 2, unitPrice: 1000 }], price: 2000 });
  expect(posted.at(-1)).not.toHaveProperty("productId");

  type(".order-form [name=customerName]", "Amel Kaci");
  type(".order-form [name=phone]", "0551234567");
  await vi.advanceTimersByTimeAsync(3000);
  expect(posted.at(-1)).toMatchObject({ productId: "robe", productName: "Robe", price: 3000 });
  expect(posted.at(-1)).not.toHaveProperty("items");
});

it("leaves every other form alone", () => {
  expect(keyOf("#track")).toBeNull();
});

it("records what the shopper typed when they leave the page, and stops", async () => {
  type(".order-form [name=customerName]", "Amel Kaci");
  type(".order-form [name=phone]", "0551234567");
  unbind();
  await vi.waitFor(() => expect(beaconed).toHaveLength(1));
  expect(beaconed[0]).toMatchObject({ customerName: "Amel Kaci", productId: "robe" });
  expect(keyOf(".order-form")).toBeNull();
});
