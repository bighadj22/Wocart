import { describe, expect, it } from "vitest";
import { abandonedMessage, whatsAppUrl } from "./whatsapp";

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
