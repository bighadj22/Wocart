import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { combinationKey, planVariantSync, variantFits, variantOffered } from "./variants";

const options = (...entries: [string, ...string[]][]) =>
  entries.map(([name, ...values]) => ({ name, values: values.map((value) => ({ value })) }));

describe("a variant fits its product's options", () => {
  const colorSize = options(["Color", "Red", "Blue"], ["Size", "S", "M"]);

  it("when it names every option once, with one of its values", () => {
    expect(variantFits(colorSize, { Color: "Red", Size: "M" })).toBe(true);
    expect(variantFits(colorSize, { Size: "M", Color: "Red" })).toBe(true);
  });

  it("whatever spaces older saves kept", () => {
    expect(variantFits(colorSize, { "Color ": " Red", Size: "M " })).toBe(true);
    expect(variantFits(options([" Color ", " Red "]), { Color: "Red" })).toBe(true);
  });

  it.each([
    ["a removed value", { Color: "Grreen", Size: "M" }],
    ["an option missing (one was added since)", { Color: "Red" }],
    ["an option the product does not have", { Color: "Red", Size: "M", Fit: "Slim" }],
    ["a renamed option's old name", { Colour: "Red", Size: "M" }],
    ["nothing", {}],
  ])("not with %s", (_name, variations) => {
    expect(variantFits(colorSize, variations)).toBe(false);
  });

  it("never, on a product without options", () => {
    expect(variantFits([], {})).toBe(false);
    expect(variantFits(options(["Color"]), { Color: "" })).toBe(false);
  });

  it("not when two names are the same once trimmed", () => {
    expect(variantFits(options(["Color", "Red"]), { Color: "Red", "Color ": "Red" })).toBe(false);
  });
});

describe("a variant the product offers", () => {
  it("fits its declared options, or is any variant when none are declared", () => {
    expect(variantOffered(options(["Color", "Red"]), { Color: "Red" })).toBe(true);
    expect(variantOffered(options(["Color", "Red"]), { Color: "Grreen" })).toBe(false);
    expect(variantOffered([], { Color: "Grreen" })).toBe(true);
    expect(variantOffered(options(["Color"]), { Anything: "x" })).toBe(true);
  });
});

describe("a combination's identity", () => {
  it("ignores the order of its options and their spaces", () => {
    expect(combinationKey({ Color: "Red", Size: "M" })).toBe(combinationKey({ " Size": "M ", Color: "Red" }));
    expect(combinationKey({ Color: "Red" })).not.toBe(combinationKey({ Colour: "Red" }));
  });
});

describe("saving a list as the product's variants", () => {
  const sizes = options(["Size", "S", "M", "L"]);
  const v = (Size: string, sku: string, id?: string) => ({ id, variations: { Size }, sku });

  it("removes what it leaves out, keeps and adds the rest in its order", () => {
    const result = planVariantSync({ options: sizes, existingIds: ["s", "m", "xl"], desired: [v("M", "B", "m"), v("L", "C"), v("S", "A", "s")] });
    expect(result).toEqual({
      ok: true,
      plan: {
        remove: ["xl"],
        update: [{ id: "m", position: 1, row: v("M", "B", "m") }, { id: "s", position: 3, row: v("S", "A", "s") }],
        create: [{ position: 2, row: v("L", "C") }],
      },
    });
  });

  it("an empty list removes every variant, with or without options", () => {
    expect(planVariantSync({ options: [], existingIds: ["a", "b"], desired: [] })).toEqual({ ok: true, plan: { remove: ["a", "b"], update: [], create: [] } });
  });

  it.each([
    ["variants on a product without options", { options: [], existingIds: [], desired: [v("S", "A")] }, "no_options"],
    ["another product's variant", { options: sizes, existingIds: ["s"], desired: [v("S", "A", "theirs")] }, "not_a_variant_of_product"],
    ["one variant twice", { options: sizes, existingIds: ["s"], desired: [v("S", "A", "s"), v("M", "B", "s")] }, "listed_twice"],
    ["a combination the options do not offer", { options: sizes, existingIds: [], desired: [v("XL", "A")] }, "does_not_fit"],
    ["a combination twice", { options: sizes, existingIds: ["s"], desired: [v("S", "A", "s"), v(" S", "B")] }, "duplicate_combination"],
    ["a SKU twice", { options: sizes, existingIds: [], desired: [v("S", "A "), v("M", "A")] }, "duplicate_sku"],
  ] as const)("refuses %s", (_name, input, reason) => {
    const result = planVariantSync(input as never);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.refusal.reason).toBe(reason);
  });

  it("every saved variant is kept, updated or removed exactly once", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom("a", "b", "c", "d", "e"), { maxLength: 5 }),
        fc.subarray(["S", "M", "L"]),
        (existingIds, values) => {
          const desired = values.map((value, i) => v(value, `SKU-${value}`, existingIds[i]));
          const result = planVariantSync({ options: sizes, existingIds, desired });
          if (!result.ok) return;
          const touched = [...result.plan.remove, ...result.plan.update.map((u) => u.id)].sort();
          expect(touched).toEqual([...existingIds].sort());
          expect([...result.plan.update, ...result.plan.create].map((entry) => entry.position).sort()).toEqual(desired.map((_, i) => i + 1));
        },
      ),
    );
  });
});
