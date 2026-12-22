/** Quantities typed in the stock list and not saved yet, whatever page or search they were typed on. */
import { latinDigits } from "@/lib/digits";
import { HIGHEST_COUNT } from "../../../../cod-shared/inventory/list-view";
import type { StockAlertItem, StockCount, StockMoved } from "./types";

export interface StockDraft {
  productId: string;
  variantId: string | null;
  name: string;
  /** The stock shown when it was typed over: what the server compares with before writing. */
  seen: number;
  typed: string;
}

export type StockDrafts = ReadonlyMap<string, StockDraft>;

type Which = Pick<StockAlertItem, "productId" | "variantId">;

export const NO_DRAFTS: StockDrafts = new Map();
export const stockKey = ({ productId, variantId }: Which) => `${productId}/${variantId ?? ""}`;
export const stockName = ({ productName, variantLabel }: Pick<StockAlertItem, "productName" | "variantLabel">) => (variantLabel ? `${productName} · ${variantLabel}` : productName);

/** What was typed as a quantity: digits alone, in any script, without zeros in front, and no more than can be written. */
export const quantityTyped = (text: string) =>
  latinDigits(text)
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, String(HIGHEST_COUNT).length);

const without = (drafts: StockDrafts, key: string): StockDrafts => new Map([...drafts].filter(([other]) => other !== key));

/** Typing over a row's stock; typing its own number back leaves nothing to save. */
export function withTyped(drafts: StockDrafts, item: StockAlertItem, text: string): StockDrafts {
  const key = stockKey(item);
  const { productId, variantId } = item;
  const seen = drafts.get(key)?.seen ?? item.inventory;
  const typed = quantityTyped(text);
  return typed === String(seen) ? without(drafts, key) : new Map(drafts).set(key, { productId, variantId, name: stockName(item), seen, typed });
}

/** Leaving a row: an emptied one takes its number back. */
export const leftEmpty = (drafts: StockDrafts, item: Which): StockDrafts => (drafts.get(stockKey(item))?.typed === "" ? without(drafts, stockKey(item)) : drafts);

export const undone = (drafts: StockDrafts, item: Which): StockDrafts => without(drafts, stockKey(item));

export const countsOf = (drafts: StockDrafts): StockCount[] =>
  [...drafts.values()].filter(({ typed }) => typed !== "").map(({ productId, variantId, seen, typed }) => ({ productId, variantId, seen, inventory: Number(typed) }));

/** After a save: what was written is done; what moved meanwhile stays typed, over the stock it has now, unless it is gone. */
export function afterSave(drafts: StockDrafts, sent: readonly StockCount[], moved: readonly StockMoved[]): StockDrafts {
  const now = new Map(moved.map((row) => [stockKey(row), row.inventory]));
  const next = new Map(drafts);
  for (const count of sent) {
    const key = stockKey(count);
    const inventory = now.get(key);
    const draft = next.get(key);
    if (draft && typeof inventory === "number") next.set(key, { ...draft, seen: inventory });
    else next.delete(key);
  }
  return next;
}
