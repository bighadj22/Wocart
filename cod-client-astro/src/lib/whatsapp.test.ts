import { describe, expect, it } from "vitest";
import { ORDER_STAGES } from "../../../cod-shared/orders/stage";
import { STORE_LOCALES } from "../../../cod-shared/i18n/locales";
import { abandonedMessage, greetingMessage, orderMessage, productWords, whatsAppUrl } from "./whatsapp";

const text = (url: string | null) => new URL(url!).searchParams.get("text");

describe("the WhatsApp link", () => {
  it("opens the chat of the phone however it was typed", () => {
    for (const phone of ["0551234567", "0551 23 45 67", "+213551234567", "00213551234567", "213551234567"]) expect(whatsAppUrl(phone)).toBe("https://wa.me/213551234567");
  });

  it("carries the message whole, whatever is in it", () => {
    const message = "سلام & 100% ? #1\nRobe + sac";
    const url = whatsAppUrl("0551234567", message);
    expect(text(url)).toBe(message);
    expect(url).toMatch(/^https:\/\/wa\.me\/213551234567\?text=/);
  });

  it("is none for what is no phone number", () => {
    for (const phone of ["", "12", "call me", "0212345678"]) expect(whatsAppUrl(phone, "x")).toBeNull();
  });
});

describe("the message to a shopper who left", () => {
  const facts = { customer: " Amel ", store: "Maysa", products: ["2 × Robe", "Sac"] };

  it("is written in the store's language, with who, what, and how they pay", () => {
    expect(abandonedMessage("en", facts)).toBe("Hello Amel, this is Maysa. You started an order (2 × Robe, Sac) and did not finish it. Shall we confirm it for you? You pay on delivery.");
    expect(abandonedMessage("fr", facts)).toBe("Bonjour Amel, ici Maysa. Vous avez commencé une commande (2 × Robe, Sac) sans la terminer. Voulez-vous que nous la confirmions ? Paiement à la livraison.");
    expect(abandonedMessage("ar", facts)).toBe("السلام عليكم Amel، معك متجر Maysa. لاحظنا أنك بدأت طلب 2 × Robe، Sac ولم تكمله. هل نؤكده لك؟ الدفع عند الاستلام.");
  });

  it("says nothing of products that are not known", () => {
    for (const lang of ["ar", "fr", "en"] as const) {
      const message = abandonedMessage(lang, { customer: "Amel", store: "Maysa" });
      expect(message).toContain("Amel");
      expect(message).toContain("Maysa");
      expect(message).not.toMatch(/\(|undefined/);
      expect(message).not.toBe(abandonedMessage(lang, { customer: "Amel", store: "Maysa", products: ["Robe"] }));
    }
  });
});

describe("the message about an order", () => {
  const facts = { customer: " Amel ", store: "Maysa", order: "ORD-7", products: ["2 × Robe (Red)", "Sac"], total: "4,800 DA", stage: "new", needsAttention: false } as const;

  it("asks for what the store needs at each stage", () => {
    const says = (stage: (typeof ORDER_STAGES)[number], needsAttention = false) => orderMessage("en", { ...facts, stage, needsAttention }).replace("Hello Amel, this is Maysa. ", "");
    expect(says("new")).toBe("We received your order: 2 × Robe (Red), Sac, 4,800 DA with delivery. Do you confirm it? You pay on delivery.");
    expect(says("unreachable")).toBe("We called you about your order: 2 × Robe (Red), Sac, 4,800 DA with delivery, but could not reach you. Do you confirm it?");
    for (const stage of ["confirmed", "preparing", "ready_to_ship", "handoff_pending"] as const) expect(says(stage, true)).toBe("Your order ORD-7 is being prepared. To pay on delivery: 4,800 DA.");
    for (const stage of ["in_transit", "out_for_delivery"] as const) {
      expect(says(stage)).toBe("Your order ORD-7 is on its way. Please keep your phone on and have 4,800 DA ready.");
      expect(says(stage, true)).toBe("We are writing about the delivery of your order ORD-7. When can you receive it?");
    }
    expect(says("delivered")).toBe("Thank you for your order ORD-7. We hope you like it. If anything is wrong, write to us here.");
    for (const stage of ["returning", "returned", "delivery_cancelled", "cancelled"] as const) expect(says(stage, true)).toBe("We are writing about your order ORD-7.");
  });

  it("never promises what is not so, in any language", () => {
    for (const lang of STORE_LOCALES)
      for (const stage of ORDER_STAGES)
        for (const needsAttention of [true, false]) {
          const message = orderMessage(lang, { ...facts, stage, needsAttention });
          const waiting = stage === "new" || stage === "unreachable";
          const pays = waiting || ["confirmed", "preparing", "ready_to_ship", "handoff_pending"].includes(stage) || (!needsAttention && (stage === "in_transit" || stage === "out_for_delivery"));
          expect(message.startsWith(greetingMessage(lang, facts))).toBe(true);
          expect(message.includes("4,800 DA")).toBe(pays);
          expect(message.includes("Robe")).toBe(waiting);
          expect(message.includes("ORD-7")).toBe(!waiting);
          expect(message).not.toMatch(/undefined|null|\{|\}/);
        }
  });

  it("says nothing of paying when there is nothing to pay", () => {
    for (const lang of STORE_LOCALES)
      for (const stage of ORDER_STAGES) {
        const message = orderMessage(lang, { ...facts, stage, total: null });
        expect(message).not.toMatch(/undefined|null|DA|pay|pai|الدفع|المبلغ|المجموع|تحضير null/i);
        expect(message.trimEnd()).toBe(message);
      }
    expect(orderMessage("en", { ...facts, total: null })).toBe("Hello Amel, this is Maysa. We received your order: 2 × Robe (Red), Sac. Do you confirm it?");
  });

  it("is written in each language", () => {
    expect(orderMessage("fr", facts)).toBe("Bonjour Amel, ici Maysa. Nous avons reçu votre commande : 2 × Robe (Red), Sac, 4,800 DA livraison comprise. La confirmez-vous ? Paiement à la livraison.");
    expect(orderMessage("ar", facts)).toBe("السلام عليكم Amel، معك متجر Maysa. وصلنا طلبك: 2 × Robe (Red)، Sac، المجموع 4,800 DA مع التوصيل. هل تؤكده؟ الدفع عند الاستلام.");
  });
});

it("says a line with its quantity only when there are several", () => {
  expect(productWords([{ quantity: 1, productName: "Sac", variantLabel: null }, { quantity: 3, productName: "Robe", variantLabel: "Red / M" }])).toEqual(["Sac", "3 × Robe (Red / M)"]);
});

it("does not say twice that a store is a store", () => {
  const hello = (store: string) => greetingMessage("ar", { customer: "Amel", store });
  expect(hello("Maysa")).toBe("السلام عليكم Amel، معك متجر Maysa.");
  expect(hello("متجر النور")).toBe("السلام عليكم Amel، معك متجر النور.");
  expect(hello("متجرك")).toBe("السلام عليكم Amel، معك متجر متجرك.");
});
