// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductImage, ProductVariant, VariantOption } from "@/features/products/types";

const server = vi.hoisted(() => ({
  images: [] as ProductImage[],
  variants: [] as ProductVariant[],
  product: {} as Record<string, unknown>,
  nextId: 1,
}));

const api = vi.hoisted(() => ({
  createProduct: vi.fn(),
  deleteProductImage: vi.fn(),
  getProduct: vi.fn(),
  listProductGroups: vi.fn(),
  listProductImages: vi.fn(),
  listShippingProfiles: vi.fn(),
  listVariants: vi.fn(),
  reorderProductImages: vi.fn(),
  saveProductImage: vi.fn(),
  syncVariants: vi.fn(),
  updateProduct: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error {} }));
vi.mock("@/features/products/api", () => api);
vi.mock("@/features/collections/api", () => ({ listCollections: vi.fn(async () => []) }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: "admin", scopes: [] }),
  canScope: () => true,
}));
vi.mock("@/features/uploads/useImageUpload", () => ({
  useImageUpload: () => ({
    progress: null,
    upload: async (file: File) => ({ key: `products/${file.name}`, url: `https://cdn.test/products/${file.name}` }),
  }),
}));

import { ConfirmDialogProvider } from "@/components/ui";
import { planVariantSync } from "../../../../../cod-shared/catalog/variants";
import type { VariantSave } from "@/features/products/api";
import { ProductForm } from "./ProductForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PRODUCT_ID = "prod-1";

function image(id: string, position: number): ProductImage {
  return {
    id,
    productId: PRODUCT_ID,
    key: `products/${id}.webp`,
    url: `https://cdn.test/products/${id}.webp`,
    width: null,
    height: null,
    position,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

const ordered = () => [...server.images].sort((a, b) => a.position - b.position);

function serverRejects(status: number, code: string, fields: Array<{ path: string; message: string }> = []) {
  return Object.assign(new Error(code), { status, code, context: { fields } });
}

let host: HTMLDivElement;
let root: Root;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  for (const fn of Object.values(api)) fn.mockReset();
  server.images = [];
  server.variants = [];
  server.nextId = 1;
  server.product = {
    id: PRODUCT_ID,
    name: "Kaftan",
    handle: "kaftan",
    sku: "KAF-1",
    price: 4500,
    status: "ACTIVE",
    trackInventory: true,
    showInStore: true,
    hasVariants: false,
    inventory: 3,
    lowStockThreshold: 5,
    collectionIds: [],
  };

  api.getProduct.mockImplementation(async () => server.product);
  api.listVariants.mockImplementation(async () => [...server.variants]);
  api.syncVariants.mockImplementation(async (_id: string, rows: VariantSave[], options: VariantOption[]) => {
    const planned = planVariantSync({ options, existingIds: server.variants.map((v) => v.id), desired: rows });
    if (!planned.ok) throw serverRejects(planned.refusal.reason === "duplicate_sku" ? 409 : 400, planned.refusal.reason);
    server.product = { ...server.product, hasVariants: options.length > 0, variantOptions: options.length > 0 ? options : null };
    const before = new Map(server.variants.map((v) => [v.id, v]));
    server.variants = rows.map((row, index) => ({
      ...(row.id ? before.get(row.id)! : { id: `variant-${server.nextId++}`, productId: PRODUCT_ID, currency: "DZD", isDefault: false, createdAt: "", updatedAt: "" }),
      ...row,
      id: row.id ?? `variant-${server.nextId - 1}`,
      position: index + 1,
    })) as ProductVariant[];
    return { success: true, data: [...server.variants], removed: planned.plan.remove, pausedOfferIds: [] };
  });
  api.listProductGroups.mockResolvedValue([]);
  api.listShippingProfiles.mockResolvedValue([]);
  api.updateProduct.mockImplementation(async (_id: string, body: Record<string, unknown>) => {
    server.product = { ...server.product, ...body };
    return { data: { id: PRODUCT_ID } };
  });
  api.listProductImages.mockImplementation(async () => ordered());
  api.saveProductImage.mockImplementation(async (_id: string, body: { mediaKey: string; position?: number }) => {
    if (body.position !== undefined && (!Number.isInteger(body.position) || body.position < 1))
      throw serverRejects(400, "VALIDATION_FAILED", [{ path: "position", message: "Too small: expected number to be >=1" }]);
    const position = body.position ?? Math.max(0, ...server.images.map((img) => img.position)) + 1;
    const saved = { ...image(`saved-${server.nextId++}`, position), key: body.mediaKey, url: `https://cdn.test/${body.mediaKey}` };
    server.images.push(saved);
    return { data: saved };
  });
  api.deleteProductImage.mockImplementation(async (_id: string, imageId: string) => {
    if (!server.images.some((img) => img.id === imageId)) throw serverRejects(404, "NOT_FOUND");
    server.images = server.images.filter((img) => img.id !== imageId);
    return { data: null };
  });
  api.reorderProductImages.mockImplementation(async (_id: string, imageIds: string[]) => {
    const known = new Set(server.images.map((img) => img.id));
    if (imageIds.length !== known.size || imageIds.some((id) => !known.has(id)))
      throw serverRejects(422, "VALIDATION_FAILED");
    imageIds.forEach((id, index) => {
      server.images.find((img) => img.id === id)!.position = index + 1;
    });
    return { data: ordered() };
  });

  assign = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign, pathname: `/products/${PRODUCT_ID}/edit` },
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
}

async function mountEditor() {
  await act(async () => {
    root.render(
      <ConfirmDialogProvider>
        <ProductForm productId={PRODUCT_ID} />
      </ConfirmDialogProvider>,
    );
  });
  await settle();
}

const tiles = () =>
  Array.from(host.querySelectorAll<HTMLImageElement>(".aspect-square img")).map((img) => img.getAttribute("src"));

const tileButton = (index: number, label: string) =>
  host.querySelectorAll(".aspect-square")[index].querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

async function click(button: HTMLButtonElement) {
  await act(async () => { button.click(); });
  await settle();
}

async function addImage(name: string) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([new Uint8Array(16)], name, { type: "image/png" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
}

const saveButton = () =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) => /^Save$|^Saving/.test(b.textContent?.trim() ?? ""))!;

async function save() {
  await click(saveButton());
}

const savedSources = () => ordered().map((img) => img.url);
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? "";

describe("editing a product's images saves exactly what the merchant sees", () => {
  it("replaces the only image: a new one added, the old one removed", async () => {
    server.images = [image("old", 1)];
    await mountEditor();

    await addImage("new.png");
    await click(tileButton(0, "Remove"));
    expect(tiles()).toEqual(["https://cdn.test/products/new.png"]);
    await save();

    expect(alertText()).toBe("");
    expect(savedSources()).toEqual(["https://cdn.test/products/new.png"]);
    expect(assign).toHaveBeenCalledWith(`/products/${PRODUCT_ID}`);
  });

  it("keeps every position at 1 or more when several images are removed and added", async () => {
    server.images = [image("a", 1), image("b", 2), image("c", 3)];
    await mountEditor();

    await click(tileButton(0, "Remove"));
    await click(tileButton(0, "Remove"));
    await addImage("d.png");
    await addImage("e.png");
    expect(tiles()).toEqual([
      "https://cdn.test/products/c.webp",
      "https://cdn.test/products/d.png",
      "https://cdn.test/products/e.png",
    ]);
    await save();

    expect(alertText()).toBe("");
    expect(savedSources()).toEqual([
      "https://cdn.test/products/c.webp",
      "https://cdn.test/products/d.png",
      "https://cdn.test/products/e.png",
    ]);
    for (const img of server.images) expect(img.position).toBeGreaterThanOrEqual(1);
  });

  it("retries a save that failed part-way without re-deleting or duplicating images", async () => {
    server.images = [image("old", 1)];
    await mountEditor();

    await addImage("one.png");
    await addImage("two.png");
    await click(tileButton(0, "Remove"));
    const realSave = api.saveProductImage.getMockImplementation()!;
    api.saveProductImage
      .mockImplementationOnce(realSave)
      .mockImplementationOnce(async () => { throw serverRejects(503, "SERVICE_UNAVAILABLE"); });
    await save();
    expect(alertText()).not.toBe("");
    expect(assign).not.toHaveBeenCalled();

    await save();

    expect(alertText()).toBe("");
    expect(savedSources()).toEqual(["https://cdn.test/products/one.png", "https://cdn.test/products/two.png"]);
    expect(api.deleteProductImage.mock.calls.map(([, imageId]) => imageId)).toEqual(["old"]);
    expect(api.saveProductImage.mock.calls.map(([, body]) => body.mediaKey)).toEqual([
      "products/one.png",
      "products/two.png",
      "products/two.png",
    ]);
    expect(assign).toHaveBeenCalledWith(`/products/${PRODUCT_ID}`);
  });

  it("removes an image and reorders the rest, then saves both changes together", async () => {
    server.images = [image("a", 1), image("b", 2), image("c", 3)];
    await mountEditor();

    await click(tileButton(0, "Remove"));
    await click(tileButton(1, "Move earlier"));
    expect(tiles()).toEqual(["https://cdn.test/products/c.webp", "https://cdn.test/products/b.webp"]);
    expect(api.reorderProductImages).not.toHaveBeenCalled();
    expect(savedSources()).toHaveLength(3);
    await save();

    expect(alertText()).toBe("");
    expect(savedSources()).toEqual(["https://cdn.test/products/c.webp", "https://cdn.test/products/b.webp"]);
  });

  it("makes a newly added image the main one when it is moved first", async () => {
    server.images = [image("a", 1)];
    await mountEditor();

    await addImage("main.png");
    await click(tileButton(1, "Move earlier"));
    expect(tiles()).toEqual(["https://cdn.test/products/main.png", "https://cdn.test/products/a.webp"]);
    await save();

    expect(alertText()).toBe("");
    expect(savedSources()).toEqual(["https://cdn.test/products/main.png", "https://cdn.test/products/a.webp"]);
  });
});

function variant(id: string, size: string, sku: string): ProductVariant {
  return {
    id,
    productId: PRODUCT_ID,
    variations: { Size: size },
    currency: "DZD",
    price: 4500,
    sku,
    inventory: 2,
    lowStockThreshold: 5,
    isDefault: false,
    active: true,
    position: 1,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const buttonLabelled = (label: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === label)!;

const sizes = (...values: string[]) => [{ name: "Size", values: values.map((value) => ({ value })) }];
const saved = () => server.variants.map((item) => [item.id, item.variations, item.sku]);
const inputWithValue = (value: string) =>
  Array.from(host.querySelectorAll<HTMLInputElement>("input")).find((input) => input.value === value)!;
const removeValueButton = (value: string) =>
  inputWithValue(value).parentElement!.querySelector<HTMLButtonElement>('button[aria-label="Cancel"]')!;
const variantSkuInputs = () => Array.from(host.querySelectorAll<HTMLInputElement>('input[placeholder="e.g., PROD-001"]'));
const offRows = () => Array.from(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).filter((box) => !box.checked);
async function switchOnEveryRow() {
  for (let box = offRows()[0]; box; box = offRows()[0]) await click(box as unknown as HTMLButtonElement);
}

describe("editing a product's variants", () => {
  it("retries a save that failed part-way without creating a variant twice", async () => {
    server.product = { ...server.product, hasVariants: true, variantOptions: sizes("M", "L", "XL") };
    server.variants = [variant("variant-m", "M", "KAF-M")];
    await mountEditor();

    await switchOnEveryRow();
    type(host.querySelector<HTMLInputElement>('input[placeholder="SKU prefix"]')!, "KAF");
    await click(buttonLabelled("Auto SKU"));
    api.syncVariants.mockImplementationOnce(async () => { throw serverRejects(503, "SERVICE_UNAVAILABLE"); });
    await save();
    expect(alertText()).toContain("The variants could not be saved");
    expect(saved()).toEqual([["variant-m", { Size: "M" }, "KAF-M"]]);

    await save();

    expect(alertText()).toBe("");
    expect(server.variants.map((item) => [item.variations.Size, item.sku])).toEqual([
      ["M", "KAF-001"],
      ["L", "KAF-002"],
      ["XL", "KAF-003"],
    ]);
    expect(server.variants[0]!.id).toBe("variant-m");
    expect(assign).toHaveBeenCalledWith(`/products/${PRODUCT_ID}`);
  });

  it("removing a value added by mistake removes its variant and keeps the others", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M", "L", "XLL") };
    server.variants = [variant("variant-m", "M", "KAF-M"), variant("variant-l", "L", "KAF-L"), variant("variant-xll", "XLL", "KAF-XLL")];
    await mountEditor();

    await click(removeValueButton("XLL"));
    await save();

    expect(api.syncVariants).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([
      ["variant-m", { Size: "M" }, "KAF-M"],
      ["variant-l", { Size: "L" }, "KAF-L"],
    ]);
    expect(server.product.variantOptions).toEqual([{ name: "Size", values: [{ value: "M", hexColor: null }, { value: "L", hexColor: null }] }]);
  });

  it("fixing a mistyped value saves under its old SKU, with no leftover", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M", "Lrg") };
    server.variants = [variant("variant-m", "M", "KAF-M"), variant("variant-lrg", "Lrg", "KAF-L")];
    await mountEditor();

    type(inputWithValue("Lrg"), "L");
    for (const input of variantSkuInputs().filter((input) => input.value === "")) type(input, "KAF-L");
    await save();

    expect(alertText()).toBe("");
    expect(server.variants.map((item) => [item.variations, item.sku])).toEqual([
      [{ Size: "M" }, "KAF-M"],
      [{ Size: "L" }, "KAF-L"],
    ]);
  });

  it("renaming an option keeps every variant, its SKU and its stock", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M", "L") };
    server.variants = [{ ...variant("variant-m", "M", "KAF-M"), inventory: 7 }, variant("variant-l", "L", "KAF-L")];
    await mountEditor();

    type(inputWithValue("Size"), "Taille");
    await save();

    expect(server.variants.map((item) => [item.id, item.variations, item.sku, item.inventory])).toEqual([
      ["variant-m", { Taille: "M" }, "KAF-M", 7],
      ["variant-l", { Taille: "L" }, "KAF-L", 2],
    ]);
  });

  it("reordering the options keeps every variant", async () => {
    server.product = {
      ...server.product, hasVariants: true, sku: null,
      variantOptions: [{ name: "Size", values: [{ value: "M" }] }, { name: "Color", values: [{ value: "Red" }] }],
    };
    server.variants = [{ ...variant("variant-red-m", "M", "KAF-RM"), variations: { Color: "Red", Size: "M" } }];
    await mountEditor();
    await save();

    expect(saved()).toEqual([["variant-red-m", { Size: "M", Color: "Red" }, "KAF-RM"]]);
  });

  it("a variant saved with spaces in its value is kept by a plain save", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M") };
    server.variants = [{ ...variant("variant-m", "M", "KAF-M"), variations: { Size: "M " } }];
    await mountEditor();
    await save();

    expect(saved()).toEqual([["variant-m", { Size: "M" }, "KAF-M"]]);
  });
});

describe("the options travel with the variants", () => {
  it("an edit saves the options in the variants' write, never in the product's", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M", "XLL") };
    server.variants = [variant("variant-m", "M", "KAF-M"), variant("variant-xll", "XLL", "KAF-XLL")];
    await mountEditor();

    await click(removeValueButton("XLL"));
    await save();

    const patch = api.updateProduct.mock.calls[0]![1] as Record<string, unknown>;
    expect(patch).not.toHaveProperty("hasVariants");
    expect(patch).not.toHaveProperty("variantOptions");
    expect(api.syncVariants).toHaveBeenCalledWith(PRODUCT_ID, [expect.objectContaining({ id: "variant-m" })], [{ name: "Size", values: [{ value: "M", hexColor: null }] }]);
  });

  it("a refused list leaves the options as they were", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: sizes("M", "XLL") };
    server.variants = [variant("variant-m", "M", "KAF-M"), variant("variant-xll", "XLL", "KAF-XLL")];
    await mountEditor();

    await click(removeValueButton("XLL"));
    api.syncVariants.mockImplementationOnce(async () => { throw serverRejects(409, "DUPLICATE_SKU"); });
    await save();

    expect(alertText()).toContain("The variants could not be saved");
    expect(server.product.variantOptions).toEqual(sizes("M", "XLL"));
    expect(saved()).toEqual([["variant-m", { Size: "M" }, "KAF-M"], ["variant-xll", { Size: "XLL" }, "KAF-XLL"]]);
  });
});

describe("variants made through the API, with no options declared", () => {
  const made = (id: string, variations: Record<string, string>, sku: string): ProductVariant => ({ ...variant(id, "", sku), variations });

  it("are kept by a plain save, with the options they name", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: null };
    server.variants = [made("variant-red", { Color: "Red" }, "KAF-R"), made("variant-blue", { Color: "Blue" }, "KAF-B")];
    await mountEditor();
    await save();

    expect(alertText()).toBe("");
    expect(saved()).toEqual([["variant-red", { Color: "Red" }, "KAF-R"], ["variant-blue", { Color: "Blue" }, "KAF-B"]]);
    expect(server.product.variantOptions).toEqual([{ name: "Color", values: [{ value: "Red", hexColor: null }, { value: "Blue", hexColor: null }] }]);
  });

  it("a combination they do not have is shown off, and a save does not make it", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: null };
    server.variants = [made("variant-red-s", { Color: "Red", Size: "S" }, "KAF-RS"), made("variant-blue-m", { Color: "Blue", Size: "M" }, "KAF-BM")];
    await mountEditor();
    expect(offRows().length).toBeGreaterThan(0);
    expect(host.textContent).toContain("Combinations switched off with no SKU are not created.");

    await save();

    expect(alertText()).toBe("");
    expect(saved()).toEqual([
      ["variant-red-s", { Color: "Red", Size: "S" }, "KAF-RS"],
      ["variant-blue-m", { Color: "Blue", Size: "M" }, "KAF-BM"],
    ]);
  });

  it("a missing combination switched on needs its SKU, then is made", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: null };
    server.variants = [made("variant-red-s", { Color: "Red", Size: "S" }, "KAF-RS"), made("variant-blue-m", { Color: "Blue", Size: "M" }, "KAF-BM")];
    await mountEditor();

    await switchOnEveryRow();
    await save();
    expect(host.textContent).toContain("Every variant needs a SKU");
    expect(api.syncVariants).not.toHaveBeenCalled();

    const empty = variantSkuInputs().filter((input) => input.value === "");
    expect(empty.length).toBeGreaterThan(0);
    for (const [index, input] of variantSkuInputs().entries()) if (input.value === "") type(input, `KAF-NEW-${index}`);
    await save();
    expect(server.variants).toHaveLength(4);
    expect(server.variants.slice(0, 1).concat(server.variants.slice(3)).map((v) => v.id)).toEqual(["variant-red-s", "variant-blue-m"]);
  });

  it("variants that do not all name the same options are shown as they are and left alone", async () => {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: null };
    server.variants = [made("variant-red", { Color: "Red" }, "KAF-R"), made("variant-red-s", { Color: "Red", Size: "S" }, "KAF-RS")];
    await mountEditor();
    expect(host.textContent).toContain("do not all name the same options");

    await save();
    expect(alertText()).toBe("");
    expect(api.syncVariants).not.toHaveBeenCalled();
    expect((api.updateProduct.mock.calls[0]![1] as Record<string, unknown>).lowStockThreshold).toBeUndefined();
    expect(saved()).toEqual([["variant-red", { Color: "Red" }, "KAF-R"], ["variant-red-s", { Color: "Red", Size: "S" }, "KAF-RS"]]);
  });
});

describe("a variant's cost", () => {
  it("shows the product's cost where a variant has none, and saves each variant's own cost or none", async () => {
    server.product = {
      ...server.product,
      costPrice: 1200,
      hasVariants: true,
      variantOptions: [{ name: "Size", values: [{ value: "M" }, { value: "L" }] }],
    };
    server.variants = [{ ...variant("variant-m", "M", "KAF-M"), costPrice: 1500 }, variant("variant-l", "L", "KAF-L")];
    await mountEditor();

    const costs = () => Array.from(host.querySelectorAll<HTMLInputElement>('input[aria-label="Cost"]'));
    expect(costs().map((input) => [input.value, input.placeholder])).toEqual([
      ["1500", "1200"],
      ["", "1200"],
    ]);

    type(costs()[0]!, "");
    type(costs()[1]!, "1350");
    await save();

    expect(server.variants.map((item) => [item.variations.Size, item.costPrice])).toEqual([
      ["M", null],
      ["L", 1350],
    ]);
  });
});

describe("turning a product's options off", () => {
  async function turnOptionsOff() {
    server.product = { ...server.product, hasVariants: true, sku: null, variantOptions: [{ name: "Size", values: [{ value: "M" }] }] };
    server.variants = [variant("variant-m", "M", "KAF-M")];
    await mountEditor();
    await click(host.querySelector<HTMLButtonElement>('[role="switch"][aria-checked="true"]')!);
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Yes, remove variants")!);
  }

  it("asks for the product's own SKU before saving, since the store orders it by that SKU", async () => {
    await turnOptionsOff();
    await save();
    expect(host.textContent).toContain("Enter a SKU for this product");
    expect(api.updateProduct).not.toHaveBeenCalled();
  });

  it("saves once the SKU is typed", async () => {
    await turnOptionsOff();
    type(host.querySelector<HTMLInputElement>('input[placeholder="e.g., PROD-001"]')!, "KAF");
    await save();
    expect(api.updateProduct).toHaveBeenCalledWith(PRODUCT_ID, expect.objectContaining({ sku: "KAF" }));
    expect(api.syncVariants).toHaveBeenCalledWith(PRODUCT_ID, [], []);
    expect(server.variants).toEqual([]);
    expect(server.product).toMatchObject({ hasVariants: false, variantOptions: null });
  });
});

describe("saving keeps what the merchant set", () => {
  it("an alert threshold of 0 stays 0, and the tags are kept", async () => {
    server.product = { ...server.product, lowStockThreshold: 0, tags: ["été", "sport"] };
    await mountEditor();
    await save();
    expect(api.updateProduct).toHaveBeenCalledWith(PRODUCT_ID, expect.objectContaining({ lowStockThreshold: 0, tags: ["été", "sport"] }));
  });
});
