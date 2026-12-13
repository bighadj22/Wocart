/**
 * Every order form on the page (`form[data-checkout]`) goes through the SDK's
 * one door, `bindCheckoutForm`: one checkout attempt places one order, the
 * order carries the visit's landing page and closes the checkout the tab
 * recorded, and a checkout the shopper leaves is recorded for a callback.
 * The basket checkout (`data-checkout="basket"`) is recorded as the basket;
 * a product's form as its product, never the drawer's basket.
 */

import { bindCheckoutForm } from "@wocart/storefront";
import { onEachPage } from "@wocart/theme/lifecycle";
import { cartSubtotal, getCart, subscribe } from "./cart";

const basket = { getLines: () => getCart(), getSubtotal: () => cartSubtotal(), subscribe };

export function bindCheckoutForms(root: ParentNode = document): () => void {
  const unbinds = Array.from(root.querySelectorAll<HTMLFormElement>("form[data-checkout]"), (form) =>
    bindCheckoutForm(form, form.dataset.checkout === "basket" ? { basket } : {}),
  );
  return () => unbinds.forEach((unbind) => unbind());
}

onEachPage(() => bindCheckoutForms());
