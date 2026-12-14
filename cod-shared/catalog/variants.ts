/**
 * A product's variants are exactly the combinations of its options.
 *
 * A product sold by variant names its options (`products.variant_options`:
 * Color = Red, Blue; Size = S, M) and keeps one variant row per combination
 * it sells. A variant that no longer fits the options (its value was removed,
 * an option was added) is a leftover: no button on the product page can pick
 * it, and it must never be sold. These rules are read the same way by the
 * merchant's save (`planVariantSync`) and by the storefront (`variantFits`).
 *
 * Names and values are compared trimmed: older saves kept what the merchant
 * typed, spaces included, on the variant while the options kept it trimmed.
 */
import type { VariantOption } from "../i18n/translations";

const clean = (text: string) => text.trim();

/** The options as they are compared: trimmed, without empty names or values, each value once. */
export function normalizedOptions(options: readonly VariantOption[]): { name: string; values: string[] }[] {
  return options
    .map((option) => ({
      name: clean(option.name),
      values: [...new Set(option.values.map((value) => clean(value.value)).filter(Boolean))],
    }))
    .filter((option) => option.name && option.values.length > 0);
}

/** One option per name, the same option however its entries are ordered or spaced: the identity of a combination. */
export function combinationKey(variations: Readonly<Record<string, string>>): string {
  return JSON.stringify(
    Object.entries(variations)
      .map(([name, value]) => [clean(name), clean(value)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** The variant names every option once, with one of its values, and nothing else. */
export function variantFits(options: readonly VariantOption[], variations: Readonly<Record<string, string>>): boolean {
  const wanted = normalizedOptions(options);
  if (wanted.length === 0) return false;
  const given = new Map(Object.entries(variations).map(([name, value]) => [clean(name), clean(value)]));
  if (given.size !== Object.keys(variations).length || given.size !== wanted.length) return false;
  return wanted.every((option) => {
    const value = given.get(option.name);
    return value !== undefined && option.values.includes(value);
  });
}

/**
 * The storefront's question: is this variant one of the combinations the
 * product offers? When the product declares options, only one that fits them.
 * A product sold by variant with none declared (its variants added through
 * the API, one by one) offers every variant it has, as it always has.
 */
export function variantOffered(options: readonly VariantOption[], variations: Readonly<Record<string, string>>): boolean {
  return normalizedOptions(options).length === 0 || variantFits(options, variations);
}

/** A variant as the merchant wants it kept: `id` names one the product already has. */
export interface DesiredVariant {
  id?: string | null;
  variations: Record<string, string>;
  sku: string;
}

export type VariantSyncRefusal =
  | { reason: "no_options"; count: number }
  | { reason: "not_a_variant_of_product"; variantId: string }
  | { reason: "listed_twice"; variantId: string }
  | { reason: "does_not_fit"; index: number; variations: Record<string, string> }
  | { reason: "duplicate_combination"; index: number; variations: Record<string, string> }
  | { reason: "duplicate_sku"; index: number; sku: string };

export interface VariantSyncPlan<T extends DesiredVariant> {
  /** Ids of the product's variants the list leaves out: they are removed. */
  remove: string[];
  /** Listed variants the product has, with their place (1-based). */
  update: { id: string; position: number; row: T }[];
  /** Listed variants it does not have yet, with their place. */
  create: { position: number; row: T }[];
}

/**
 * What saving `desired` as the product's whole list of variants does: the
 * variants it leaves out are removed, the others kept or added, each in the
 * place the list gives it. Refused when the list could not be the product's
 * variants: a combination that does not fit its options or appears twice, a
 * SKU twice, or an id that is not one of the product's variants.
 */
export function planVariantSync<T extends DesiredVariant>(input: {
  options: readonly VariantOption[];
  existingIds: readonly string[];
  desired: readonly T[];
}): { ok: true; plan: VariantSyncPlan<T> } | { ok: false; refusal: VariantSyncRefusal } {
  const { options, desired } = input;
  if (desired.length > 0 && normalizedOptions(options).length === 0) {
    return { ok: false, refusal: { reason: "no_options", count: desired.length } };
  }
  const existing = new Set(input.existingIds);
  const listed = new Set<string>();
  const combinations = new Set<string>();
  const skus = new Set<string>();
  const plan: VariantSyncPlan<T> = { remove: [], update: [], create: [] };

  for (const [index, row] of desired.entries()) {
    const id = row.id ?? null;
    if (id !== null) {
      if (!existing.has(id)) return { ok: false, refusal: { reason: "not_a_variant_of_product", variantId: id } };
      if (listed.has(id)) return { ok: false, refusal: { reason: "listed_twice", variantId: id } };
      listed.add(id);
    }
    if (!variantFits(options, row.variations)) {
      return { ok: false, refusal: { reason: "does_not_fit", index, variations: row.variations } };
    }
    const key = combinationKey(row.variations);
    if (combinations.has(key)) {
      return { ok: false, refusal: { reason: "duplicate_combination", index, variations: row.variations } };
    }
    combinations.add(key);
    const sku = row.sku.trim();
    if (skus.has(sku)) return { ok: false, refusal: { reason: "duplicate_sku", index, sku } };
    skus.add(sku);

    const position = index + 1;
    if (id !== null) plan.update.push({ id, position, row });
    else plan.create.push({ position, row });
  }
  plan.remove = input.existingIds.filter((id) => !listed.has(id));
  return { ok: true, plan };
}
