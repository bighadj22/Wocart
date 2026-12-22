/**
 * The lines of an order being entered, at the catalog's prices and names of
 * today, whether a member picks them or they come from an abandoned checkout.
 */
import type { LinesStockChange } from "./api";
import type { AbandonedOrder, Product, ProductVariant } from "./types";

export interface LineItem {
  id: string;
  productId: string;
  productName: string;
  variantId?: string;
  variantLabel?: string;
  quantity: number;
  pricePerUnit: number;
  lineTotal: number;
  /** How many the store has; null when it does not count them. */
  stock: number | null;
}

export const variantName = (variant: Pick<ProductVariant, "variations">) => Object.values(variant.variations).join(" / ");

export const activeVariants = (product: Product) => product.variants.filter((variant) => variant.active);

/** How many of it the store has; null when it does not count them. */
export const stockOf = (product: Product, variant: ProductVariant | null) => (product.trackInventory ? (variant?.inventory ?? product.totalInventory ?? product.inventory) : null);

export const isShort = (line: Pick<LineItem, "quantity" | "stock">) => line.stock !== null && line.quantity > line.stock;

export function lineOf(product: Product, variant: ProductVariant | null, quantity: number): LineItem {
  const pricePerUnit = variant?.price ?? product.price;
  return {
    id: crypto.randomUUID(),
    productId: product.id,
    productName: product.name,
    variantId: variant?.id,
    variantLabel: variant ? variantName(variant) : undefined,
    quantity,
    pricePerUnit,
    lineTotal: quantity * pricePerUnit,
    stock: stockOf(product, variant),
  };
}

export const withQuantity = (line: LineItem, quantity: number): LineItem => ({ ...line, quantity, lineTotal: quantity * line.pricePerUnit });

/** The lines with the stock the server just counted, once it refused the order for it. */
export const withStock = (lines: readonly LineItem[], shortfalls: readonly LinesStockChange[]): LineItem[] =>
  lines.map((line) => {
    const short = shortfalls.find((one) => one.productId === line.productId && one.variantId === (line.variantId ?? null));
    return short ? { ...line, stock: short.available } : line;
  });

export interface CheckoutDraft {
  lines: LineItem[];
  /** What can no longer be sold as it was chosen: the product or the variant is gone or switched off. */
  unavailable: string[];
  /** The storefront kept no quantity: one is assumed, to be checked with the shopper. */
  quantityUnknown: boolean;
}

/** The products a checkout names, to read from the catalog. */
export function checkoutProductIds(checkout: Pick<AbandonedOrder, "items" | "productId">): string[] {
  return [...new Set(checkout.items?.map((item) => item.productId) ?? (checkout.productId ? [checkout.productId] : []))];
}

/** What the shopper wanted, as lines; what the store no longer sells is named, so the member can offer something else. */
export function draftFromCheckout(checkout: Pick<AbandonedOrder, "items" | "productId" | "productName" | "variantId" | "variantLabel">, products: readonly Product[]): CheckoutDraft {
  const wanted = checkout.items ?? (checkout.productName ? [{ ...checkout, productName: checkout.productName, quantity: 1 }] : []);
  let lines: LineItem[] = [];
  const unavailable: string[] = [];
  for (const item of wanted) {
    const product = products.find((one) => one.id === item.productId && one.status === "ACTIVE");
    const variants = product ? activeVariants(product) : [];
    const variant = variants.find((one) => one.id === item.variantId) ?? null;
    if (product && (variant || (variants.length === 0 && !item.variantId))) lines = addLine(lines, lineOf(product, variant, item.quantity));
    else unavailable.push(item.variantLabel ? `${item.productName} (${item.variantLabel})` : item.productName);
  }
  return { lines, unavailable, quantityUnknown: !checkout.items && lines.length > 0 };
}

/** A line added to the order: more of the one that already holds this product and variant, else a new one at the end. */
export function addLine(lines: readonly LineItem[], added: LineItem): LineItem[] {
  const same = lines.find((line) => line.productId === added.productId && line.variantId === added.variantId);
  return same ? lines.map((line) => (line === same ? withQuantity(line, line.quantity + added.quantity) : line)) : [...lines, added];
}
