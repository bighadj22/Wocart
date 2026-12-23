import { describe, expect, it } from "vitest";
import type { Locale } from "@/i18n/config";
import { makeT } from "@/i18n/core";
import { getDict, type Namespace } from "@/i18n/dictionaries";
import type { Cell, Sheet } from "@/lib/xlsx";
import { orderSheets } from "./export";
import type { ExportedOrder } from "./types";

const wordsIn = (locale: Locale) => {
  const t = (ns: Namespace) => makeT(getDict(locale, ns), getDict("en", ns), locale);
  return { locale, file: t("export"), orders: t("orders") };
};
const EN = wordsIn("en");
/** A sheet's row by its titles. */
const read = (sheet: Sheet, row = 1): Record<string, Cell> => Object.fromEntries(sheet.cells[0]!.map((title, column) => [title, sheet.cells[row]![column]!]));

const order = (more: Partial<ExportedOrder> = {}) =>
  ({
    id: "o1", orderNumber: "ORD-1", createdAt: "2026-12-22T09:00:00.000Z", updatedAt: "", customerId: "c1", customerName: "Karim", phone: "0555123456", wilayaId: 16, wilaya: "الجزائر", communeId: "c-16-001", commune: "الجزائر الوسطى", city: null,
    address: "12 rue Didouche", price: 9000, deliveryFee: 400, codAmount: 1400, paymentMethod: "chargily", paidOnline: 9000, refundedOnline: 1000, paymentTest: false, status: "ready", orderType: "online", deliveryType: "home", stationCode: null, driverName: null, notes: "Call before", landingPageId: null, customerEmail: "k@example.com",
    customFieldsJson: JSON.stringify([{ id: "q1", label: "Size", type: "text", value: "M" }, { id: "q2", label: "Gift", type: "text", value: "yes" }]), archivedAt: null, stage: "delivered", needsAttention: false, unansweredCalls: 0, assigneeName: "Lina",
    shipmentId: "s1", shipmentKind: "carrier", carrierName: "Yalidine", trackingNumber: "yal-1", source: { channel: "paid_social", platform: "meta", app: "ig", adName: "Winter", campaignName: "Sales" }, deliveredAt: "2026-12-24T10:00:00.000Z",
    lines: [
      { productName: "Robe", variantLabel: "Rouge / M", sku: "R-M", quantity: 3, returnedQuantity: 1, pricePerUnit: 2500, lineTotal: 7500 },
      { productName: "Sac", variantLabel: null, sku: null, quantity: 1, returnedQuantity: 0, pricePerUnit: 1500, lineTotal: 1500 },
    ],
    ...more,
  }) as ExportedOrder;

describe("the orders' file", () => {
  it("has a row for each order, with all that is known of it", () => {
    const [orders] = orderSheets([order()], EN);
    expect(orders!.name).toBe("Orders");
    expect(read(orders!)).toEqual({
      Order: "ORD-1", Date: new Date("2026-12-22T09:00:00.000Z"), Status: "Delivered", Customer: "Karim", Phone: "0555123456", Wilaya: "Alger", Commune: "Alger Centre", Address: "12 rue Didouche",
      Products: "Robe (Rouge / M) × 3 + Sac × 1", Units: 4, "Products total": 9000, "Delivery fee": 400, Total: 9400, Payment: "Chargily", "Paid online": 8000, "Left to collect": 1400, "Delivery type": "Home delivery", "Delivered by": "Yalidine", "Tracking number": "yal-1", "Delivered on": new Date("2026-12-24T10:00:00.000Z"),
      Source: "Instagram ad · Winter", "Followed by": "Lina", Email: "k@example.com", Answers: "Size: M · Gift: yes", Notes: "Call before",
    });
  });

  it("leaves empty what an order has not", () => {
    const bare = order({ wilayaId: null, wilaya: "Alger", communeId: null, commune: null, address: null, notes: null, customerEmail: undefined, customFieldsJson: null, assigneeName: undefined, shipmentKind: null, carrierName: null, trackingNumber: null, deliveredAt: null, source: null, lines: [], stage: "unreachable", unansweredCalls: 2 });
    const row = read(orderSheets([bare], EN)[0]!);
    expect(Object.entries(row).filter(([, value]) => value === null).map(([title]) => title)).toEqual(["Commune", "Address", "Products", "Delivered by", "Tracking number", "Delivered on", "Source", "Followed by", "Email", "Answers", "Notes"]);
    expect([row.Units, row.Wilaya, row.Status]).toEqual([0, "Alger", "No answer · Call 2"]);
  });

  it("names the store's own driver, and the campaign when the ad has no name", () => {
    const row = read(orderSheets([order({ shipmentKind: "driver", carrierName: null, driverName: "Amine B", source: { channel: "paid_social", platform: "meta", app: null, adName: null, campaignName: "Sales" } as never })], EN)[0]!);
    expect([row["Delivered by"], row.Source]).toEqual(["Amine B", "Facebook or Instagram ad · Sales"]);
  });

  it("then a row for each product sold, with its order", () => {
    const [, products] = orderSheets([order(), order({ orderNumber: "ORD-2", lines: [order().lines[1]!] })], EN);
    expect(products!.name).toBe("Products sold");
    expect(products!.cells).toHaveLength(4);
    expect(read(products!)).toEqual({ Order: "ORD-1", Date: new Date("2026-12-22T09:00:00.000Z"), Status: "Delivered", Product: "Robe", Variant: "Rouge / M", SKU: "R-M", Quantity: 3, "Units returned": 1, "Unit price": 2500, Total: 7500 });
    expect(read(products!, 3)).toMatchObject({ Order: "ORD-2", Product: "Sac", Variant: null, SKU: null });
  });

  it.each(["en", "fr", "ar"] as const)("is all in %s, its sheets named as Excel allows", (locale) => {
    const sheets = orderSheets([order()], wordsIn(locale));
    for (const { name, cells } of sheets) {
      expect(name).toMatch(/^[^[\]:*?/\\]{1,31}$/);
      expect(new Set(cells[0]).size).toBe(cells[0]!.length);
      expect(cells.flat().filter((cell) => typeof cell === "string" && /columns\.|stage\.|delivery_type\.|source\./.test(cell))).toEqual([]);
    }
  });

  it("names places in the reader's language", () => {
    const [orders] = orderSheets([order()], wordsIn("ar"));
    expect(orders!.cells[1]!.slice(5, 7)).toEqual(["الجزائر", "الجزائر الوسطى"]);
  });
});
