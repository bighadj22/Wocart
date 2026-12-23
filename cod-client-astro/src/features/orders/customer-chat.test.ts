import { describe, expect, it } from "vitest";
import { orderChat, type ChatOrder } from "./customer-chat";

const STORE = { name: "Maysa", domain: null, logo: null, lang: "fr" } as const;
const ORDER: ChatOrder = {
  phone: "0551234567",
  customerName: "Amel",
  orderNumber: "ORD-7",
  price: 4_200,
  deliveryFee: 600,
  codAmount: null,
  stage: "new",
  needsAttention: false,
  locale: "en",
  products: [{ quantity: 2, productName: "Robe", variantLabel: null }],
  shipment: null,
};
const says = (order: Partial<ChatOrder>) => new URL(orderChat({ ...ORDER, ...order }, STORE)!).searchParams.get("text")!;

describe("the chat about an order", () => {
  it("is in the language the customer ordered in, else the store's", () => {
    expect(says({})).toBe("Hello Amel, this is Maysa. We received your order: 2 × Robe, 4,800 DA with delivery. Do you confirm it? You pay on delivery.");
    expect(says({ locale: null })).toMatch(/^Bonjour Amel, ici Maysa\. /);
  });

  it("asks for the amount the courier collects once a parcel exists", () => {
    expect(says({ stage: "in_transit", shipment: { codAmount: 5_000 } })).toContain("5,000 DA");
    expect(says({ stage: "in_transit", shipment: { codAmount: 0 } })).toBe("Hello Amel, this is Maysa. Your order ORD-7 is on its way. Please keep your phone on.");
  });

  it("asks when to deliver a parcel that is stuck", () => {
    expect(says({ stage: "out_for_delivery", needsAttention: true })).toContain("When can you receive it?");
  });

  it("opens an empty chat until the store is known, and none for a number that is on no mobile", () => {
    expect(orderChat(ORDER, null)).toBe("https://wa.me/213551234567");
    expect(orderChat({ ...ORDER, phone: "021234567" }, STORE)).toBeNull();
  });
});
