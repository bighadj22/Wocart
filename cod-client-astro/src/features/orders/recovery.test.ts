import { describe, expect, it } from "vitest";
import { basketWords, canBecomeOrder, orderFromCheckout, recoveryChat, recoveryViewFrom } from "./recovery";

const nothing = { items: null, productName: null, variantLabel: null };
const store = { name: "Maysa", domain: null, logo: null, lang: "fr" as const };
const text = (url: string | null) => new URL(url!).searchParams.get("text");

describe("an abandoned checkout in the dashboard", () => {
  it("opens on the ones to contact, or the view the address names", () => {
    expect(recoveryViewFrom("")).toBe("to_contact");
    expect(recoveryViewFrom("?view=recovered")).toBe("recovered");
    expect(recoveryViewFrom("?view=other")).toBe("to_contact");
  });

  it("says its products as a member would: the number only above one, the variant beside", () => {
    const items = [
      { productId: "a", productName: "Robe", variantLabel: "Red / M", quantity: 2, unitPrice: 1 },
      { productId: "b", productName: "Sac", quantity: 1, unitPrice: 1 },
    ];
    expect(basketWords({ ...nothing, items })).toEqual(["2 × Robe (Red / M)", "Sac"]);
    expect(basketWords({ items: null, productName: "Montre", variantLabel: "Or" })).toEqual(["Montre (Or)"]);
    expect(basketWords(nothing)).toEqual([]);
  });

  it("writes to the shopper in the store's language, and opens an empty chat until the store is known", () => {
    const checkout = { ...nothing, phone: "0551234567", customerName: "Amel", productName: "Sac" };
    expect(text(recoveryChat(checkout, store))).toContain("Bonjour Amel, ici Maysa. Vous avez commencé une commande (Sac)");
    expect(recoveryChat(checkout, null)).toBe("https://wa.me/213551234567");
    expect(recoveryChat({ ...checkout, phone: "?" }, store)).toBeNull();
  });

  it("can become an order until it has one that exists", () => {
    for (const status of ["abandoned", "contacted", "lost", "pending"] as const) expect(canBecomeOrder({ status, convertedOrderId: null })).toBe(true);
    expect(canBecomeOrder({ status: "converted", convertedOrderId: "o" })).toBe(false);
    expect(canBecomeOrder({ status: "converted", convertedOrderId: null })).toBe(true);
    expect(orderFromCheckout("a b")).toBe("/orders/new?checkout=a%20b");
  });
});
