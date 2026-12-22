import { describe, expect, it } from "vitest";
import { afterSave, countsOf, leftEmpty, NO_DRAFTS, quantityTyped, stockKey, undone, withTyped } from "./stock-drafts";
import type { StockAlertItem } from "./types";

const item = (productId: string, inventory: number, variantId: string | null = null): StockAlertItem => ({
  productId, variantId, productName: `Robe ${productId}`, variantLabel: variantId && "Rouge / M", sku: null, price: 100, inventory, lowStockThreshold: 5, isOutOfStock: inventory <= 0, updatedAt: "",
});
const bag = item("bag", 3);
const red = item("robe", 40, "robe-m");

describe("a quantity typed", () => {
  it("is digits alone, whatever the keyboard", () => {
    expect(["12", "٣٠", "1 200", "-4", "007", "0", "", "abc", "12345678", "1.5"].map(quantityTyped)).toEqual(["12", "30", "1200", "4", "7", "0", "", "", "123456", "15"]);
  });

  it("is kept with the stock it was typed over, though the list has changed since", () => {
    let drafts = withTyped(NO_DRAFTS, bag, "1");
    drafts = withTyped(drafts, { ...bag, inventory: 9 }, "12");
    expect(countsOf(withTyped(drafts, red, "38"))).toEqual([
      { productId: "bag", variantId: null, seen: 3, inventory: 12 },
      { productId: "robe", variantId: "robe-m", seen: 40, inventory: 38 },
    ]);
    expect(drafts.get(stockKey(bag))!.name).toBe("Robe bag");
    expect(withTyped(NO_DRAFTS, red, "1").get(stockKey(red))!.name).toBe("Robe robe · Rouge / M");
  });

  it("back to its own number, or undone, leaves nothing to save", () => {
    const drafts = withTyped(NO_DRAFTS, bag, "12");
    expect([withTyped(drafts, bag, "3").size, undone(drafts, bag).size, undone(drafts, red).size]).toEqual([0, 0, 1]);
  });

  it("emptied counts for nothing, and takes its number back once left", () => {
    const drafts = withTyped(withTyped(NO_DRAFTS, bag, ""), red, "0");
    expect(countsOf(drafts)).toEqual([{ productId: "robe", variantId: "robe-m", seen: 40, inventory: 0 }]);
    expect([...leftEmpty(drafts, bag).keys()]).toEqual([stockKey(red)]);
    expect(leftEmpty(drafts, red)).toBe(drafts);
  });
});

it("after a save keeps only what was not sent, and what moved, over its stock now", () => {
  const gone = item("gone", 1);
  const other = item("other", 7);
  const typed = [bag, red, gone].reduce((drafts, one) => withTyped(drafts, one, "20"), NO_DRAFTS);
  const sent = countsOf(typed);
  const left = afterSave(withTyped(typed, other, "8"), sent, [{ productId: "robe", variantId: "robe-m", inventory: 0 }, { productId: "gone", variantId: null, inventory: null }]);
  expect(countsOf(left)).toEqual([
    { productId: "robe", variantId: "robe-m", seen: 0, inventory: 20 },
    { productId: "other", variantId: null, seen: 7, inventory: 8 },
  ]);
});
