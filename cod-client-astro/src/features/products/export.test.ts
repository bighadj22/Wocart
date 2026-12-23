import { expect, it } from "vitest";
import { makeT } from "@/i18n/core";
import { getDict } from "@/i18n/dictionaries";
import { stockSheets } from "./export";
import type { StockAlertItem } from "./types";

const t = (ns: "export" | "products") => makeT(getDict("en", ns), getDict("en", ns), "en");
const item = (more: Partial<StockAlertItem>): StockAlertItem => ({ productId: "p", variantId: null, productName: "Robe", variantLabel: null, sku: null, price: 2500, inventory: 20, lowStockThreshold: 5, isOutOfStock: false, updatedAt: "", ...more });

it("the stock's file has a row for each product or variant: how many, what they are worth, and which need care", () => {
  const [sheet] = stockSheets([item({}), item({ variantLabel: "Rouge / M", sku: "R-M", inventory: 3, updatedAt: "2026-12-01T00:00:00.000Z" }), item({ inventory: 0, isOutOfStock: true })], { file: t("export"), products: t("products") });
  expect(sheet!.name).toBe("Stock");
  expect(sheet!.cells).toEqual([
    ["Product", "Variant", "SKU", "Status", "Stock", "Alert at", "Unit price", "Stock value", "Last change"],
    ["Robe", null, null, "In stock", 20, 5, 2500, 50000, null],
    ["Robe", "Rouge / M", "R-M", "Low stock", 3, 5, 2500, 7500, new Date("2026-12-01T00:00:00.000Z")],
    ["Robe", null, null, "Out of stock", 0, 5, 2500, 0, null],
  ]);
});
