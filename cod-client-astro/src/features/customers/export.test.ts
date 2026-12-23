import { expect, it } from "vitest";
import { makeT } from "@/i18n/core";
import { getDict } from "@/i18n/dictionaries";
import { customerSheets } from "./export";
import type { Customer } from "./types";

const file = makeT(getDict("en", "export"), getDict("en", "export"), "en");
const customer: Customer = {
  id: "c1", name: "Karim", phone: "0555123456", phone2: "0661000000", email: "k@example.com", wilayaId: 16, communeId: "c-16-001", wilaya: "الجزائر", commune: "x", address: "12 rue Didouche",
  totalOrders: 5, totalSpent: 18000, createdAt: "2026-08-26T00:00:00.000Z", lastOrderAt: "2026-12-01T00:00:00.000Z", deliveryRecord: { orders: 5, delivered: 1, returned: 3 },
};

it("the customers' file has a row for each: how to reach them, what they ordered, how their deliveries went", () => {
  const fresh: Customer = { ...customer, phone2: null, email: null, wilayaId: null, wilaya: "Alger", communeId: null, commune: null, address: null, totalOrders: 0, totalSpent: 0, lastOrderAt: null, deliveryRecord: { orders: 0, delivered: 0, returned: 0 } };
  const [sheet] = customerSheets([customer, fresh, { ...customer, deliveryRecord: undefined }], { locale: "fr", file });
  expect(sheet!.name).toBe("Customers");
  expect(sheet!.cells).toEqual([
    ["Customer", "Phone", "Second phone", "Email", "Wilaya", "Commune", "Address", "Orders", "Delivered", "Returned", "Return rate (%)", "Total spent", "Last order", "Customer since"],
    ["Karim", "0555123456", "0661000000", "k@example.com", "Alger", "Alger Centre", "12 rue Didouche", 5, 1, 3, 75, 18000, new Date("2026-12-01T00:00:00.000Z"), new Date("2026-08-26T00:00:00.000Z")],
    ["Karim", "0555123456", null, null, "Alger", null, null, 0, 0, 0, null, 0, null, new Date("2026-08-26T00:00:00.000Z")],
    expect.arrayContaining([null, null, null, 18000]),
  ]);
});
