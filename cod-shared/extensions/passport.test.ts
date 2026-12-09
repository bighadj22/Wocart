import { describe, expect, it } from "vitest";
import { assertExtensions, checkExtensions, defineExtension, permissionsOf, type ExtensionPassport } from "./passport";
import { isRange, isVersion, satisfies } from "./versions";
import { PLATFORM_VERSION } from "../platform/version";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });

const reports = defineExtension({
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports"), export_csv: words("Export the reports") },
});

const variant = (change: Partial<Record<keyof ExtensionPassport, unknown>>): ExtensionPassport => ({ ...reports, ...change }) as ExtensionPassport;
const refusalsOf = (passport: ExtensionPassport, platform = "10.2.0") => checkExtensions([passport], platform);

describe("checkExtensions", () => {
  it("accepts no extension, and a well-formed one on a platform inside its range", () => {
    expect(checkExtensions([])).toEqual([]);
    expect(refusalsOf(reports)).toEqual([]);
  });

  it("names its permissions <key>:<action>", () => {
    expect(permissionsOf(reports)).toEqual(["sales-reports:view", "sales-reports:export_csv"]);
  });

  it.each([
    ["an uppercase key", "Reports"],
    ["a key with a trailing hyphen", "reports-"],
    ["a key with a double hyphen", "sales--reports"],
    ["a one-letter key", "r"],
    ["a key longer than 32", "a".repeat(33)],
    ["a key starting with a digit", "1reports"],
  ])("refuses %s", (_, key) => {
    expect(refusalsOf(variant({ key }))).toEqual([expect.stringContaining("its key must be 2–32 lowercase letters")]);
  });

  it.each([
    ["a reserved route name", "ext"],
    ["the resource of a core permission", "orders"],
    ["a resource whose permissions are hyphenated", "order-protection"],
    ["an App's key", "telegram"],
  ])("refuses %s as a key", (_, key) => {
    expect(refusalsOf(variant({ key }))).toEqual([expect.stringContaining("already the platform's")]);
  });

  it("accepts a 32-character key", () => {
    expect(refusalsOf(variant({ key: "a".repeat(32) }))).toEqual([]);
  });

  it("refuses a passport field this platform does not know, rather than ignore what the extension asks for", () => {
    expect(refusalsOf(variant({ storefront: { blocks: [] } } as Partial<Record<keyof ExtensionPassport, unknown>>))).toEqual([
      'Extension "sales-reports": its passport declares "storefront", which platform 10.2.0 does not know; it needs a newer platform',
    ]);
  });

  it("accepts the data an extension declares, and refuses a declaration the platform cannot build", () => {
    expect(refusalsOf(variant({ storage: { sales: { indexes: ["day", ["product", "day"]], unique: ["orderId"] } } }))).toEqual([]);
    expect(refusalsOf(variant({ storage: { "sales'": {}, sales: { indexes: ["id"] } } }))).toEqual([
      'Extension "sales-reports": its collection "sales\'" must be lowercase letters, digits and underscores, starting with a letter, at most 64',
      'Extension "sales-reports": its collection "sales": "id" is the platform\'s own field; it is searchable without an index',
    ]);
  });

  it("refuses two extensions with one key", () => {
    expect(checkExtensions([reports, reports], "10.2.0")).toEqual([expect.stringContaining("two extensions have this key")]);
  });

  it("refuses a version that is not semver", () => {
    expect(refusalsOf(variant({ version: "1.2" }))).toEqual([expect.stringContaining('its version "1.2" is not semver')]);
    expect(refusalsOf(variant({ version: "1.2.0-beta.1" }))).toEqual([]);
  });

  it("refuses a platform range it cannot read, and a platform outside the range", () => {
    expect(refusalsOf(variant({ platform: "10.x" }))).toEqual([expect.stringContaining("is not one the platform reads")]);
    expect(refusalsOf(variant({ platform: ">=11.0.0" }))).toEqual([expect.stringContaining("it works with platform >=11.0.0, and this is platform 10.2.0")]);
  });

  it("refuses a missing name or publisher", () => {
    expect(refusalsOf(variant({ name: " " }))).toEqual([expect.stringContaining("it has no name")]);
    expect(refusalsOf(variant({ publisher: "" }))).toEqual([expect.stringContaining("it has no publisher")]);
  });

  it("refuses a description or permission label missing in any dashboard language", () => {
    expect(refusalsOf(variant({ about: { ar: "تقارير", en: "Reports", fr: "" } }))).toEqual([expect.stringContaining("its description has no fr text")]);
    expect(refusalsOf(variant({ permissions: { view: { ar: "عرض", fr: "Voir" } } }))).toEqual([expect.stringContaining('its permission "view" has no en text')]);
  });

  it("refuses a malformed permission action", () => {
    expect(refusalsOf(variant({ permissions: { "View-All": words("See") } }))).toEqual([expect.stringContaining('its permission "View-All" must be lowercase')]);
  });

  it("gives every refusal at once, each naming its extension", () => {
    const refusals = refusalsOf(variant({ key: "orders", version: "one", publisher: "" }));
    expect(refusals).toHaveLength(3);
    expect(refusals.every((refusal) => refusal.startsWith('Extension "orders": '))).toBe(true);
  });

  it("is checked against this code's platform version by default", () => {
    expect(checkExtensions([variant({ platform: `=${PLATFORM_VERSION}` })])).toEqual([]);
  });
});

describe("assertExtensions", () => {
  it("throws one error listing every refusal, and nothing for accepted extensions", () => {
    expect(() => assertExtensions([reports], "10.2.0")).not.toThrow();
    expect(() => assertExtensions([variant({ key: "orders" })], "10.2.0")).toThrow(/refused:\n- Extension "orders": its key is already the platform's/);
    expect(() => assertExtensions([variant({ key: "orders" }), variant({ key: "x", version: "2" })], "10.2.0")).toThrow(
      /refused:\n- Extension "orders": .*\n- Extension "x": .*\n- Extension "x": /,
    );
  });
});

describe("versions", () => {
  it("reads semver versions", () => {
    expect(["0.0.1", "10.2.0", "1.0.0-rc.1", "1.0.0+build.5"].every(isVersion)).toBe(true);
    expect(["1.0", "01.0.0", "v1.0.0", "1.0.0-", ""].some(isVersion)).toBe(false);
  });

  it("reads comparator ranges, all of which must hold", () => {
    expect(satisfies("10.2.0", ">=10.0.0 <11.0.0")).toBe(true);
    expect(satisfies("11.0.0", ">=10.0.0 <11.0.0")).toBe(false);
    expect(satisfies("9.9.9", ">=10.0.0 <11.0.0")).toBe(false);
    expect(satisfies("10.2.0", ">10.2.0")).toBe(false);
    expect(satisfies("10.2.1", ">10.2.0")).toBe(true);
    expect(satisfies("10.2.0", "<=10.2.0")).toBe(true);
    expect(satisfies("10.2.1", "<=10.2.0")).toBe(false);
    expect(satisfies("10.2.0", "=10.2.0")).toBe(true);
    expect(satisfies("10.2.1", "=10.2.0")).toBe(false);
  });

  it("reads caret ranges as npm does, including below 1.0.0", () => {
    expect(satisfies("10.9.0", "^10.2.0")).toBe(true);
    expect(satisfies("11.0.0", "^10.2.0")).toBe(false);
    expect(satisfies("10.1.9", "^10.2.0")).toBe(false);
    expect(satisfies("0.2.9", "^0.2.3")).toBe(true);
    expect(satisfies("0.3.0", "^0.2.3")).toBe(false);
    expect(satisfies("0.0.3", "^0.0.3")).toBe(true);
    expect(satisfies("0.0.4", "^0.0.3")).toBe(false);
  });

  it("reads nothing else", () => {
    expect(["", "10.x", "~10.2.0", ">=10", "^10", ">= 10.0.0", "10.0.0 - 11.0.0", ">=10.0.0 || <9.0.0"].some(isRange)).toBe(false);
    expect(satisfies("10.2.0", "~10.2.0")).toBe(false);
    expect(satisfies("10.2", ">=10.0.0")).toBe(false);
  });
});
