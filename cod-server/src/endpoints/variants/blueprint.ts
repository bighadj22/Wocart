import { and, eq, ne } from "drizzle-orm";
import { products, productVariants } from "@/db/schema";
import type { AppDb } from "@/db";
import type { VariantOption } from "../../../../cod-shared/i18n/translations";

function optionsOf(text: string | null): VariantOption[] {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const listed = (values: readonly string[]) => values.map((value) => `"${value}"`).join(", ");

/**
 * Why a variant's combination does not fit its product, or null: an agent's
 * variant names each of the product's options once, with one of its values,
 * and no other variant of the product is that combination.
 */
export async function variationsProblem(
  db: AppDb,
  productId: string,
  variations: Record<string, string>,
  excludeVariantId: string | null,
): Promise<string | null> {
  const product = await db
    .select({ variantOptions: products.variantOptions })
    .from(products)
    .where(eq(products.id, productId))
    .get();
  if (!product) return `Product not found with ID: ${productId}.`;
  const options = optionsOf(product.variantOptions);
  if (options.length === 0) {
    return `This product has no options yet. Give it variantOptions first with updateProductDetails (hasVariants: true, variantOptions: [{"name": "Color", "values": [{"value": "Black"}]}]), then add a variant for each combination.`;
  }
  const names = options.map((option) => option.name);
  for (const key of Object.keys(variations)) {
    if (!names.includes(key)) return `"${key}" is not one of this product's options (${listed(names)}). Name each option exactly as the product does.`;
  }
  for (const option of options) {
    const value = variations[option.name];
    const values = option.values.map((entry) => entry.value);
    if (value === undefined) return `The variant has no value for the option "${option.name}" (${listed(values)}). A variant names every option once.`;
    if (!values.includes(value)) {
      return `"${value}" is not a value of the option "${option.name}" (${listed(values)}). Add it to the product's variantOptions with updateProductDetails first, or pick one of these.`;
    }
  }
  const siblings = await db
    .select({ id: productVariants.id, variations: productVariants.variations })
    .from(productVariants)
    .where(excludeVariantId ? and(eq(productVariants.productId, productId), ne(productVariants.id, excludeVariantId)) : eq(productVariants.productId, productId))
    .all();
  const same = siblings.find((sibling) => {
    try {
      const theirs = JSON.parse(sibling.variations) as Record<string, string>;
      return names.every((name) => theirs[name] === variations[name]);
    } catch {
      return false;
    }
  });
  return same ? `Variant ${same.id} is already that combination; change it with updateVariant instead.` : null;
}
