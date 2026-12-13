import { describe, expect, it } from "vitest";
import { planOrderLines, MAX_ORDER_LINES, type EditCatalog, type LineRequest, type LinesPlan, type OrderLineRow } from "./line-edit";
import type { CatalogOffer, CatalogProduct, CatalogVariant } from "../queries/catalog-snapshot";

const product = (id: string, over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id,
  name: `Product ${id}`,
  price: 2000,
  sku: `SKU-${id}`,
  trackInventory: true,
  inventory: 10,
  status: "ACTIVE",
  visibility: true,
  showInStore: true,
  hasVariants: false,
  variantOptions: null,
  ...over,
});

const variant = (id: string, productId: string, over: Partial<CatalogVariant> = {}): CatalogVariant => ({
  id,
  productId,
  price: 2000,
  sku: `SKU-${id}`,
  inventory: 10,
  variations: JSON.stringify({ Color: id }),
  active: true,
  position: 0,
  ...over,
});

/** "1 for 2,000 DA, 2 for 3,500 DA" on a product. */
const tiers = (productId: string, over: Partial<CatalogOffer> = {}): CatalogOffer => ({
  id: `tiers-${productId}`,
  name: "2 for 3,500",
  discountType: "quantity_price",
  triggerProductId: productId,
  triggerVariantId: null,
  triggerQuantity: 1,
  rewardProductId: null,
  rewardVariantId: null,
  rewardQuantity: 0,
  tiers: [
    { quantity: 1, price: 2000, freeShipping: false },
    { quantity: 2, price: 3500, freeShipping: false },
  ],
  ...over,
});

/** A product the fixture gives variants is sold by variant, its options the variants' combinations — unless the test says otherwise. */
function soldByVariants(product: CatalogProduct, variants: readonly CatalogVariant[]): CatalogProduct {
  const own = variants.filter((entry) => entry.productId === product.id);
  if (own.length === 0 || product.variantOptions !== null) return product;
  const values = new Map<string, Set<string>>();
  for (const entry of own) {
    for (const [name, value] of Object.entries(JSON.parse(entry.variations) as Record<string, string>)) {
      values.set(name, (values.get(name) ?? new Set()).add(value));
    }
  }
  const options = [...values].map(([name, set]) => ({ name, values: [...set].map((value) => ({ value })) }));
  return { ...product, hasVariants: true, variantOptions: JSON.stringify(options) };
}

function catalog(parts: { products?: CatalogProduct[]; variants?: CatalogVariant[]; offers?: CatalogOffer[] } = {}): EditCatalog {
  const variants = parts.variants ?? [];
  return {
    products: new Map((parts.products ?? []).map((row) => [row.id, soldByVariants(row, variants)])),
    variants: new Map(variants.map((row) => [row.id, row])),
    offers: parts.offers ?? [],
    variantRequired: new Set(variants.filter((row) => row.active).map((row) => row.productId)),
  };
}

const line = (id: string, over: Partial<OrderLineRow> = {}): OrderLineRow => ({
  id,
  productId: "p",
  variantId: null,
  productName: "Sold name",
  variantLabel: null,
  sku: "SOLD-SKU",
  quantity: 1,
  returnedQuantity: 0,
  pricePerUnit: 2000,
  lineTotal: 2000,
  discount: 0,
  offerId: null,
  offerName: null,
  reward: false,
  ...over,
});

const keep = (row: OrderLineRow, over: Partial<{ variantId: string | null; quantity: number }> = {}): LineRequest => ({ id: row.id, quantity: row.quantity, ...over });

function planned(current: OrderLineRow[], requested: LineRequest[], cat: EditCatalog): LinesPlan {
  const outcome = planOrderLines(current, requested, cat);
  if (!outcome.ok) throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome.plan;
}

const refusalOf = (current: OrderLineRow[], requested: LineRequest[], cat: EditCatalog) => {
  const outcome = planOrderLines(current, requested, cat);
  return outcome.ok ? null : outcome.refusal;
};

describe("lines nobody touched", () => {
  it("come out exactly as they were: nothing changed, no stock moves", () => {
    const sold = line("l1", { quantity: 2, pricePerUnit: 1800, lineTotal: 3600, productName: "Old name", sku: "OLD" });
    const plan = planned([sold], [keep(sold)], catalog({ products: [product("p", { price: 2500, name: "New name" })] }));
    expect(plan.changed).toBe(false);
    expect(plan.removed).toEqual([]);
    expect(plan.stock).toEqual([]);
    expect(plan.lines).toEqual([
      { id: "l1", change: "kept", variantChanged: false, productId: "p", variantId: null, productName: "Old name", variantLabel: null, sku: "OLD", quantity: 2, pricePerUnit: 1800, lineTotal: 3600, discount: 0, offerId: null, offerName: null, reward: false },
    ]);
    expect(plan.price).toBe(3600);
  });

  it("a product none of whose lines changed keeps its offer and coupon while another product changes", () => {
    const tiered = line("a", { productId: "a", quantity: 2, pricePerUnit: 1650, lineTotal: 3300, discount: 200, offerId: "old-tier", offerName: "Old tier" });
    const other = line("b", { productId: "b", quantity: 1 });
    const plan = planned([tiered, other], [keep(tiered), keep(other, { quantity: 2 })], catalog({ products: [product("a", { price: 9999 }), product("b")], offers: [tiers("a")] }));
    expect(plan.lines[0]).toMatchObject({ id: "a", change: "kept", lineTotal: 3300, discount: 200, offerId: "old-tier", offerName: "Old tier" });
    expect(plan.lines[1]).toMatchObject({ id: "b", change: "changed", quantity: 2, lineTotal: 4000 });
    expect(plan.couponDiscount).toBe(200);
    expect(plan.price).toBe(7300);
  });

  it("a variant left out stays the line's own; null on a product without variants is the same", () => {
    const plain = line("l1");
    expect(planned([plain], [{ id: "l1", quantity: 1, variantId: null }], catalog({ products: [product("p")] })).changed).toBe(false);
    const red = line("l2", { productId: "v", variantId: "red" });
    expect(planned([red], [{ id: "l2", quantity: 1 }], catalog({ products: [product("v")], variants: [variant("red", "v")] })).changed).toBe(false);
  });
});

describe("a quantity changed", () => {
  it("up: priced from the catalog, names from the catalog, the extra units out of stock", () => {
    const sold = line("l1", { quantity: 1 });
    const plan = planned([sold], [keep(sold, { quantity: 3 })], catalog({ products: [product("p", { price: 2500, name: "Robe" })] }));
    expect(plan.lines[0]).toMatchObject({ id: "l1", change: "changed", variantChanged: false, quantity: 3, pricePerUnit: 2500, lineTotal: 7500, productName: "Robe", sku: "SKU-p" });
    expect(plan.stock).toEqual([{ productId: "p", variantId: null, delta: -2, available: 10 }]);
    expect(plan.price).toBe(7500);
    expect(plan.changed).toBe(true);
  });

  it("down: the units no longer taken go back", () => {
    const sold = line("l1", { quantity: 3, lineTotal: 6000 });
    const plan = planned([sold], [keep(sold, { quantity: 1 })], catalog({ products: [product("p")] }));
    expect(plan.stock).toEqual([{ productId: "p", variantId: null, delta: 2, available: 10 }]);
    expect(plan.price).toBe(2000);
  });

  it("a product the store does not count stock of moves no stock", () => {
    const sold = line("l1");
    expect(planned([sold], [keep(sold, { quantity: 4 })], catalog({ products: [product("p", { trackInventory: false, inventory: 0 })] })).stock).toEqual([]);
  });

  it("more than the stock holds is a shortfall; exactly what it holds is not", () => {
    const sold = line("l1");
    const cat = catalog({ products: [product("p", { inventory: 2 })] });
    expect(planned([sold], [keep(sold, { quantity: 4 })], cat).shortfalls).toEqual([{ productId: "p", variantId: null, delta: -3, available: 2 }]);
    expect(planned([sold], [keep(sold, { quantity: 3 })], cat).shortfalls).toEqual([]);
  });
});

describe("quantity pricing, counted over every unit of the product", () => {
  const cat = () => catalog({ products: [product("p")], offers: [tiers("p")] });

  it("2 for 3,500 taken down to one costs one unit's price, and the offer leaves the line", () => {
    const sold = line("l1", { quantity: 2, pricePerUnit: 1750, lineTotal: 3500, offerId: "tiers-p", offerName: "2 for 3,500" });
    const plan = planned([sold], [keep(sold, { quantity: 1 })], cat());
    expect(plan.lines[0]).toMatchObject({ quantity: 1, lineTotal: 2000, pricePerUnit: 2000, offerId: null, offerName: null });
  });

  it("one taken up to two reaches the tier", () => {
    const sold = line("l1", { quantity: 1 });
    const plan = planned([sold], [keep(sold, { quantity: 2 })], cat());
    expect(plan.lines[0]).toMatchObject({ quantity: 2, lineTotal: 3500, pricePerUnit: 1750, offerId: "tiers-p", offerName: "2 for 3,500" });
  });

  it("beyond the highest tier, every unit at its per-unit price", () => {
    const sold = line("l1", { quantity: 2, pricePerUnit: 1750, lineTotal: 3500, offerId: "tiers-p" });
    expect(planned([sold], [keep(sold, { quantity: 3 })], cat()).lines[0]).toMatchObject({ lineTotal: 5250, offerId: "tiers-p" });
  });

  it("removing one of two variants reprices the other, which nobody touched", () => {
    const variants = [variant("red", "p"), variant("blue", "p")];
    const red = line("red", { variantId: "red", pricePerUnit: 1750, lineTotal: 1750, offerId: "tiers-p" });
    const blue = line("blue", { variantId: "blue", pricePerUnit: 1750, lineTotal: 1750, offerId: "tiers-p" });
    const plan = planned([red, blue], [keep(red)], catalog({ products: [product("p")], variants, offers: [tiers("p")] }));
    expect(plan.removed.map((row) => row.id)).toEqual(["blue"]);
    expect(plan.lines).toEqual([expect.objectContaining({ id: "red", change: "changed", lineTotal: 2000, offerId: null, productName: "Sold name" })]);
    expect(plan.stock).toEqual([{ productId: "p", variantId: "blue", delta: 1, available: 10 }]);
  });

  it("adding a second variant reaches the tier on both, shared by quantity", () => {
    const variants = [variant("red", "p"), variant("blue", "p")];
    const red = line("red", { variantId: "red" });
    const plan = planned([red], [keep(red), { productId: "p", variantId: "blue", quantity: 1 }], catalog({ products: [product("p")], variants, offers: [tiers("p")] }));
    expect(plan.lines.map((row) => [row.id, row.change, row.lineTotal, row.offerId])).toEqual([
      ["red", "changed", 1750, "tiers-p"],
      [null, "added", 1750, "tiers-p"],
    ]);
    expect(plan.price).toBe(3500);
  });

  it("an offer that is not quantity pricing never prices or names a line", () => {
    const gift: CatalogOffer = { ...tiers("p"), id: "gift", discountType: "free", triggerQuantity: 1, rewardProductId: "p", rewardQuantity: 1, tiers: [] };
    const shipping: CatalogOffer = { ...tiers("p"), id: "ship", discountType: "free_shipping", triggerQuantity: 1, tiers: [] };
    const sold = line("l1");
    expect(planned([sold], [keep(sold, { quantity: 2 })], catalog({ products: [product("p")], offers: [gift, shipping] })).lines[0]).toMatchObject({ lineTotal: 4000, offerId: null });
  });

  it("another product's quantity pricing does not touch this one", () => {
    const sold = line("l1");
    expect(planned([sold], [keep(sold, { quantity: 2 })], catalog({ products: [product("p"), product("q")], offers: [tiers("q")] })).lines[0]).toMatchObject({ lineTotal: 4000, offerId: null });
  });

  it("the offer the line had wins among two that qualify", () => {
    const other = { ...tiers("p"), id: "a-cheaper", name: "Cheaper", tiers: [{ quantity: 2, price: 3000, freeShipping: false }] };
    const sold = line("l1", { quantity: 2, pricePerUnit: 1750, lineTotal: 3500, offerId: "tiers-p" });
    const cat = catalog({ products: [product("p")], offers: [other, tiers("p")] });
    expect(planned([sold], [keep(sold, { quantity: 3 })], cat).lines[0]).toMatchObject({ offerId: "tiers-p", lineTotal: 5250 });
    const fresh = line("l1", { quantity: 1 });
    expect(planned([fresh], [keep(fresh, { quantity: 3 })], cat).lines[0]).toMatchObject({ offerId: "a-cheaper", lineTotal: 4500 });
  });
});

describe("a line of a changed product that did not change itself", () => {
  it("keeps the unit price it was sold at, not today's catalog price", () => {
    const variants = [variant("red", "p", { price: 2500 }), variant("blue", "p", { price: 2500 })];
    const red = line("red", { variantId: "red", pricePerUnit: 1800, lineTotal: 1800 });
    const plan = planned([red], [keep(red), { productId: "p", variantId: "blue", quantity: 1 }], catalog({ products: [product("p")], variants }));
    expect(plan.lines.map((row) => [row.id, row.change, row.lineTotal])).toEqual([
      ["red", "kept", 1800],
      [null, "added", 2500],
    ]);
  });

  it("its coupon share counts in what it was sold at", () => {
    const variants = [variant("red", "p"), variant("blue", "p")];
    const red = line("red", { variantId: "red", pricePerUnit: 1800, lineTotal: 1800, discount: 200 });
    const plan = planned([red], [keep(red), { productId: "p", variantId: "blue", quantity: 1 }], catalog({ products: [product("p")], variants }));
    expect(plan.lines[0]).toMatchObject({ id: "red", change: "kept", lineTotal: 1800, discount: 200 });
  });
});

describe("a variant swapped", () => {
  const variants = [variant("red", "p", { price: 2000, inventory: 4, variations: JSON.stringify({ Color: "Red", Size: "M" }) }), variant("blue", "p", { price: 2200, inventory: 6, sku: "BLUE", variations: JSON.stringify({ Color: "Blue", Size: "L" }) })];

  it("is the same line, at the new variant's price and name, the stock moved between the two", () => {
    const red = line("l1", { variantId: "red", variantLabel: "Red / M", quantity: 2, lineTotal: 4000 });
    const plan = planned([red], [keep(red, { variantId: "blue" })], catalog({ products: [product("p", { name: "Chemise" })], variants }));
    expect(plan.lines[0]).toMatchObject({ id: "l1", change: "changed", variantChanged: true, variantId: "blue", variantLabel: "Blue / L", sku: "BLUE", productName: "Chemise", lineTotal: 4400 });
    expect(plan.stock).toEqual([
      { productId: "p", variantId: "red", delta: 2, available: 4 },
      { productId: "p", variantId: "blue", delta: -2, available: 6 },
    ]);
    expect(plan.removed).toEqual([]);
  });

  it("keeps its coupon share", () => {
    const red = line("l1", { variantId: "red", lineTotal: 1700, discount: 300 });
    expect(planned([red], [keep(red, { variantId: "blue" })], catalog({ products: [product("p")], variants })).lines[0]).toMatchObject({ discount: 300, lineTotal: 1900 });
  });

  it("only to an active variant of the same product", () => {
    const red = line("l1", { variantId: "red" });
    const cat = catalog({ products: [product("p"), product("q")], variants: [...variants, variant("off", "p", { active: false }), variant("other", "q")] });
    expect(refusalOf([red], [keep(red, { variantId: "off" })], cat)).toEqual({ reason: "variant_not_found", productId: "p", variantId: "off" });
    expect(refusalOf([red], [keep(red, { variantId: "other" })], cat)).toEqual({ reason: "variant_not_found", productId: "p", variantId: "other" });
    expect(refusalOf([red], [keep(red, { variantId: "gone" })], cat)).toEqual({ reason: "variant_not_found", productId: "p", variantId: "gone" });
    expect(refusalOf([red], [keep(red, { variantId: null })], cat)).toEqual({ reason: "variant_required", productId: "p" });
  });

  it("a line whose variant went inactive can be kept as it is, not changed", () => {
    const off = line("l1", { variantId: "off" });
    const cat = catalog({ products: [product("p")], variants: [variant("off", "p", { active: false }), variant("on", "p")] });
    expect(planned([off], [keep(off)], cat).changed).toBe(false);
    expect(refusalOf([off], [keep(off, { quantity: 2 })], cat)).toEqual({ reason: "variant_not_found", productId: "p", variantId: "off" });
  });
});

describe("the coupon never gives more than it did", () => {
  const cat = () => catalog({ products: [product("p")] });

  it("down: the share follows the units the line still has", () => {
    const sold = line("l1", { quantity: 3, lineTotal: 5700, discount: 300 });
    expect(planned([sold], [keep(sold, { quantity: 1 })], cat()).lines[0]).toMatchObject({ discount: 100, lineTotal: 1900, pricePerUnit: 1900 });
  });

  it("down, rounded in the store's favour", () => {
    const sold = line("l1", { quantity: 3, lineTotal: 5900, discount: 100 });
    expect(planned([sold], [keep(sold, { quantity: 2 })], cat()).lines[0]).toMatchObject({ discount: 66, lineTotal: 3934 });
  });

  it("up: the share stays what it was", () => {
    const sold = line("l1", { quantity: 1, lineTotal: 1700, discount: 300 });
    expect(planned([sold], [keep(sold, { quantity: 4 })], cat()).lines[0]).toMatchObject({ discount: 300, lineTotal: 7700, pricePerUnit: 1925 });
  });

  it("never more than the line costs", () => {
    const sold = line("l1", { quantity: 1, lineTotal: 0, discount: 2000 });
    expect(planned([sold], [keep(sold, { quantity: 2 }), { productId: "q", variantId: null, quantity: 1 }], catalog({ products: [product("p", { price: 500 }), product("q")] })).lines[0]).toMatchObject({ discount: 1000, lineTotal: 0 });
  });

  it("a line an offer prices takes none; an added line has none", () => {
    const sold = line("l1", { quantity: 1, lineTotal: 1800, discount: 200 });
    const plan = planned([sold], [keep(sold, { quantity: 2 }), { productId: "q", variantId: null, quantity: 1 }], catalog({ products: [product("p"), product("q")], offers: [tiers("p")] }));
    expect(plan.lines.map((row) => [row.discount, row.lineTotal])).toEqual([
      [0, 3500],
      [0, 2000],
    ]);
    expect(plan.couponDiscount).toBe(0);
  });

  it("a removed line takes its share with it", () => {
    const a = line("a", { productId: "a", lineTotal: 1800, discount: 200 });
    const b = line("b", { productId: "b", lineTotal: 1900, discount: 100 });
    const plan = planned([a, b], [keep(b)], catalog({ products: [product("a"), product("b")] }));
    expect(plan.couponDiscount).toBe(100);
    expect(plan.price).toBe(1900);
  });
});

describe("a line added", () => {
  it("at the catalog price and names, the units out of stock", () => {
    const sold = line("l1");
    const plan = planned([sold], [keep(sold), { productId: "q", variantId: null, quantity: 2 }], catalog({ products: [product("p"), product("q", { price: 900, name: "Sac", sku: "SAC" })] }));
    expect(plan.lines[1]).toEqual({ id: null, change: "added", variantChanged: false, productId: "q", variantId: null, productName: "Sac", variantLabel: null, sku: "SAC", quantity: 2, pricePerUnit: 900, lineTotal: 1800, discount: 0, offerId: null, offerName: null, reward: false });
    expect(plan.lines[0]!.change).toBe("kept");
    expect(plan.stock).toEqual([{ productId: "q", variantId: null, delta: -2, available: 10 }]);
    expect(plan.price).toBe(3800);
  });

  it("of a product sold by variant, names an active variant of it", () => {
    const sold = line("l1");
    const cat = catalog({ products: [product("p"), product("v")], variants: [variant("red", "v")] });
    expect(refusalOf([sold], [keep(sold), { productId: "v", quantity: 1 }], cat)).toEqual({ reason: "variant_required", productId: "v" });
    expect(planned([sold], [keep(sold), { productId: "v", variantId: "red", quantity: 1 }], cat).lines[1]).toMatchObject({ variantId: "red", variantLabel: "red" });
  });

  it("of a product the catalog does not have is refused", () => {
    const sold = line("l1");
    expect(refusalOf([sold], [keep(sold), { productId: "gone", quantity: 1 }], catalog({ products: [product("p")] }))).toEqual({ reason: "product_not_found", productId: "gone" });
  });

  it("of a draft or archived product is refused: it is not for sale", () => {
    const sold = line("l1");
    for (const status of ["DRAFT", "ARCHIVED"]) {
      const cat = catalog({ products: [product("p"), product("copy", { status })] });
      expect(refusalOf([sold], [keep(sold), { productId: "copy", quantity: 1 }], cat)).toEqual({ reason: "product_not_found", productId: "copy" });
    }
  });

  it("is refused for a draft product, but a line already sold of one still changes", () => {
    const sold = line("l1");
    const cat = catalog({ products: [product("p", { status: "DRAFT" })] });
    expect(planned([sold], [keep(sold, { quantity: 2 })], cat).lines[0]).toMatchObject({ change: "changed", quantity: 2 });
  });

  it("that is already a line is refused: one more unit is that line's quantity", () => {
    const sold = line("l1");
    expect(refusalOf([sold], [keep(sold), { productId: "p", quantity: 1 }], catalog({ products: [product("p")] }))).toEqual({ reason: "duplicate_line", productId: "p", variantId: null });
    expect(refusalOf([], [{ productId: "p", quantity: 1 }, { productId: "p", variantId: null, quantity: 2 }], catalog({ products: [product("p")] }))).toEqual({ reason: "duplicate_line", productId: "p", variantId: null });
  });

  it("two variants of one product are two lines", () => {
    const cat = catalog({ products: [product("v")], variants: [variant("red", "v"), variant("blue", "v")] });
    expect(planned([], [{ productId: "v", variantId: "red", quantity: 1 }, { productId: "v", variantId: "blue", quantity: 1 }], cat).lines).toHaveLength(2);
  });
});

describe("a line removed", () => {
  it("goes, with its units back in stock and its price off the order", () => {
    const a = line("a", { productId: "a", quantity: 2, lineTotal: 4000 });
    const b = line("b", { productId: "b" });
    const plan = planned([a, b], [keep(b)], catalog({ products: [product("a"), product("b")] }));
    expect(plan.removed).toEqual([a]);
    expect(plan.lines.map((row) => row.id)).toEqual(["b"]);
    expect(plan.stock).toEqual([{ productId: "a", variantId: null, delta: 2, available: 10 }]);
    expect(plan.price).toBe(2000);
    expect(plan.changed).toBe(true);
  });

  it("puts back only the units not already back", () => {
    const a = line("a", { productId: "a", quantity: 3, returnedQuantity: 1 });
    const b = line("b", { productId: "b" });
    expect(planned([a, b], [keep(b)], catalog({ products: [product("a"), product("b")] })).stock).toEqual([{ productId: "a", variantId: null, delta: 2, available: 10 }]);
  });

  it("whose product was removed moves no stock", () => {
    const orphan = line("o", { productId: null });
    const b = line("b", { productId: "b" });
    const plan = planned([orphan, b], [keep(b)], catalog({ products: [product("b")] }));
    expect(plan.removed).toEqual([orphan]);
    expect(plan.stock).toEqual([]);
  });
});

describe("gifts and lines whose product was removed", () => {
  const gift = line("g", { productId: "gift", pricePerUnit: 0, lineTotal: 0, reward: true, offerId: "bxgy", offerName: "Gift" });
  const paid = line("l1");
  const cat = () => catalog({ products: [product("p"), product("gift")] });

  it("a gift is kept as it is, even when its offer's product changes", () => {
    const plan = planned([paid, gift], [keep(paid, { quantity: 2 }), keep(gift)], cat());
    expect(plan.lines[1]).toEqual(expect.objectContaining({ id: "g", change: "kept", reward: true, offerId: "bxgy", lineTotal: 0 }));
  });

  it("a gift can be removed, its units back in stock", () => {
    const plan = planned([paid, gift], [keep(paid)], cat());
    expect(plan.removed).toEqual([gift]);
    expect(plan.stock).toEqual([{ productId: "gift", variantId: null, delta: 1, available: 10 }]);
    expect(plan.lines[0]!.change).toBe("kept");
  });

  it("a gift is never changed", () => {
    expect(refusalOf([paid, gift], [keep(paid), keep(gift, { quantity: 2 })], cat())).toEqual({ reason: "locked_line", lineId: "g" });
  });

  it("a gift is not a paid line: an order keeps at least one", () => {
    expect(refusalOf([paid, gift], [keep(gift)], cat())).toEqual({ reason: "no_lines" });
  });

  it("a gift and a paid line of the same item are two lines", () => {
    const sameItem = line("g2", { productId: "p", reward: true, lineTotal: 0, pricePerUnit: 0 });
    expect(planned([paid, sameItem], [keep(paid), keep(sameItem)], cat()).changed).toBe(false);
  });

  it("a line whose product was removed is kept as it is, or removed, never changed", () => {
    const orphan = line("o", { productId: null, productName: "Gone" });
    expect(planned([orphan], [keep(orphan)], cat()).lines[0]).toMatchObject({ change: "kept", productName: "Gone" });
    expect(refusalOf([orphan], [keep(orphan, { quantity: 2 })], cat())).toEqual({ reason: "locked_line", lineId: "o" });
  });
});

describe("what an edit asks for", () => {
  it("at least one line", () => {
    expect(refusalOf([line("l1")], [], catalog())).toEqual({ reason: "no_lines" });
  });

  it("at most the most lines an order has", () => {
    const many = Array.from({ length: MAX_ORDER_LINES + 1 }, (_, index) => ({ productId: `p${index}`, quantity: 1 }));
    expect(refusalOf([], many, catalog())).toEqual({ reason: "too_many_lines", max: MAX_ORDER_LINES });
    const most = many.slice(0, MAX_ORDER_LINES);
    expect(planOrderLines([], most, catalog({ products: most.map((entry) => product(entry.productId)) })).ok).toBe(true);
  });

  it("only the order's own lines, each once", () => {
    const sold = line("l1");
    expect(refusalOf([sold], [{ id: "other", quantity: 1 }], catalog({ products: [product("p")] }))).toEqual({ reason: "line_not_found", lineId: "other" });
    expect(refusalOf([sold], [keep(sold), keep(sold)], catalog({ products: [product("p")] }))).toEqual({ reason: "duplicate_line", productId: "p", variantId: null });
    const gift = line("g", { productId: "gift", reward: true, lineTotal: 0, pricePerUnit: 0 });
    expect(refusalOf([sold, gift], [keep(sold), keep(gift), keep(gift)], catalog({ products: [product("p"), product("gift")] }))).toEqual({ reason: "duplicate_line", productId: "gift", variantId: null });
  });

  it("the lines come out in the order asked", () => {
    const a = line("a", { productId: "a" });
    const b = line("b", { productId: "b" });
    expect(planned([a, b], [keep(b), keep(a)], catalog({ products: [product("a"), product("b")] })).lines.map((row) => row.id)).toEqual(["b", "a"]);
  });
});

describe("a line that comes out as it was is kept; any difference makes it changed", () => {
  it("a share of the tier that moved, the offer the same", () => {
    const offer = tiers("p", { tiers: [{ quantity: 2, price: 3500, freeShipping: false }, { quantity: 3, price: 4500, freeShipping: false }] });
    const variants = [variant("red", "p"), variant("blue", "p")];
    const red = line("red", { variantId: "red", pricePerUnit: 1750, lineTotal: 1750, offerId: offer.id });
    const blue = line("blue", { variantId: "blue", pricePerUnit: 1750, lineTotal: 1750, offerId: offer.id });
    const plan = planned([red, blue], [keep(red), keep(blue, { quantity: 2 })], catalog({ products: [product("p")], variants, offers: [offer] }));
    expect(plan.lines.map((row) => [row.id, row.change, row.lineTotal, row.offerId])).toEqual([
      ["red", "changed", 1500, offer.id],
      ["blue", "changed", 3000, offer.id],
    ]);
  });

  it("one more unit at the same total — a tier that gives the third free — is still one more unit", () => {
    const offer = tiers("p", { tiers: [{ quantity: 2, price: 3500, freeShipping: false }, { quantity: 3, price: 3500, freeShipping: false }] });
    const sold = line("l1", { quantity: 2, pricePerUnit: 1750, lineTotal: 3500, offerId: offer.id });
    const plan = planned([sold], [keep(sold, { quantity: 3 })], catalog({ products: [product("p")], offers: [offer] }));
    expect(plan.lines[0]).toMatchObject({ change: "changed", quantity: 3, lineTotal: 3500 });
    expect(plan.changed).toBe(true);
    expect(plan.stock).toEqual([{ productId: "p", variantId: null, delta: -1, available: 10 }]);
  });

  it("the same total under another offer records the offer that prices it now", () => {
    const variants = [variant("red", "p"), variant("blue", "p"), variant("green", "p")];
    const red = line("red", { variantId: "red", pricePerUnit: 1750, lineTotal: 1750, offerId: "gone", offerName: "Old" });
    const blue = line("blue", { variantId: "blue", pricePerUnit: 1750, lineTotal: 1750, offerId: "gone", offerName: "Old" });
    const plan = planned([red, blue], [keep(red), keep(blue, { variantId: "green" })], catalog({ products: [product("p")], variants, offers: [tiers("p")] }));
    expect(plan.lines[0]).toMatchObject({ id: "red", change: "changed", lineTotal: 1750, offerId: "tiers-p", offerName: "2 for 3,500" });
  });
});
