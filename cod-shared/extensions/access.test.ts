import { describe, expect, it } from "vitest";
import { ALL_SCOPES, SCOPES } from "../rbac/scopes";
import { ACCESS_LIMITS, FORBIDDEN_SCOPES, PERSONAL_DATA_SCOPES, checkAccessDeclaration, grantedScopes, hostAllowed, secretBinding, showsPersonalData } from "./access";
import { checkExtensions, defineExtension, type ExtensionPassport } from "./passport";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const affiliates = defineExtension({
  key: "affiliates",
  name: "Affiliates",
  version: "1.0.0",
  publisher: "Wocart",
  platform: ">=10.0.0",
  about: words("Pays partners for the orders they bring"),
  permissions: { view: words("See partners") },
  scopes: [SCOPES.ORDERS_READ, SCOPES.CUSTOMER_TAGS_MANAGE],
  hosts: ["api.chargily.io", "*.posthog.com"],
  secrets: { CHARGILY_KEY: words("Your Chargily secret key") },
});
const refusals = (change: Partial<Record<keyof ExtensionPassport, unknown>>) => checkExtensions([{ ...affiliates, ...change } as ExtensionPassport]).join("\n");

describe("what an extension declares it reaches", () => {
  it("accepts scopes, hosts, secrets and the store database when well formed", () => {
    expect(checkExtensions([affiliates])).toEqual([]);
    expect(refusals({ storeDb: true })).toBe("");
    expect(checkAccessDeclaration({})).toEqual([]);
  });

  it("never gives an extension what would let it act as the owner or reach keys", () => {
    for (const scope of Object.keys(FORBIDDEN_SCOPES)) expect(refusals({ scopes: [scope] })).toMatch(new RegExp(`"${scope}" is never given to an extension: it`));
    for (const scope of [SCOPES.TEAM_MANAGE, SCOPES.SETTINGS_TEAM, SCOPES.INTEGRATIONS_MANAGE, SCOPES.DELIVERY_UPDATE, SCOPES.TELEGRAM_MANAGE, SCOPES.TURNSTILE_MANAGE]) {
      expect(FORBIDDEN_SCOPES[scope]).toBeTruthy();
    }
    expect(grantedScopes([SCOPES.TEAM_MANAGE, SCOPES.DELIVERY_CREATE])).toEqual(new Set());
  });

  it("refuses a scope the platform does not have, the all-scope, or one listed twice", () => {
    expect(refusals({ scopes: ["orders:everything"] })).toMatch(/"orders:everything" is not one of the platform's/);
    expect(refusals({ scopes: ["*"] })).toMatch(/"\*" is not one of the platform's/);
    expect(refusals({ scopes: [SCOPES.ORDERS_READ, SCOPES.ORDERS_READ] })).toMatch(/listed twice/);
    expect(refusals({ scopes: SCOPES.ORDERS_READ })).toMatch(/list of the platform's scopes/);
    expect(grantedScopes(["orders:everything", "*"])).toEqual(new Set());
  });

  it("includes reading in writing, never more than reading", () => {
    expect(grantedScopes([SCOPES.ORDERS_UPDATE])).toEqual(new Set([SCOPES.ORDERS_UPDATE, SCOPES.ORDERS_READ]));
    expect(grantedScopes([SCOPES.PRODUCTS_MANAGE])).toEqual(new Set([SCOPES.PRODUCTS_MANAGE, SCOPES.PRODUCTS_READ]));
    expect(grantedScopes([SCOPES.ORDERS_READ_ASSIGNED])).toEqual(new Set([SCOPES.ORDERS_READ_ASSIGNED]));
    expect(grantedScopes([SCOPES.DASHBOARD_VIEW])).toEqual(new Set([SCOPES.DASHBOARD_VIEW]));
    for (const scope of ALL_SCOPES) for (const granted of grantedScopes([scope])) expect([scope, `${scope.split(":")[0]}:read`]).toContain(granted);
  });

  it("says when what it is given shows people's personal data, a write's reading included", () => {
    expect(showsPersonalData(grantedScopes([SCOPES.PRODUCTS_READ]))).toBe(false);
    expect(showsPersonalData(grantedScopes([SCOPES.CUSTOMERS_UPDATE]))).toBe(true);
    expect(showsPersonalData(grantedScopes([SCOPES.ORDERS_READ_ASSIGNED]))).toBe(true);
    for (const scope of [SCOPES.ORDERS_READ, SCOPES.CUSTOMERS_READ, SCOPES.TEAM_READ, SCOPES.REVIEWS_READ, SCOPES.ABANDONED_ORDERS_READ]) expect(PERSONAL_DATA_SCOPES.has(scope)).toBe(true);
  });

  it("accepts only plain host names, no more than the platform keeps", () => {
    for (const host of ["https://api.chargily.io", "api.chargily.io/v2", "api.chargily.io:443", "127.0.0.1", "localhost", "API.chargily.io", "*", "*.io", "a.*.io", "x.io.", "-a.io", "a".repeat(64) + ".io", ""]) {
      expect(refusals({ hosts: [host] }), host).toMatch(/is not a host name/);
    }
    expect(refusals({ hosts: [`${"a".repeat(60)}.`.repeat(4) + "io"] })).toBe("");
    expect(refusals({ hosts: [`${"a".repeat(60)}.`.repeat(5) + "io"] })).toMatch(/is not a host name/);
    expect(refusals({ hosts: ["a.io", "a.io"] })).toMatch(/listed twice/);
    expect(refusals({ hosts: "a.io" })).toMatch(/list of host names/);
    const many = Array.from({ length: ACCESS_LIMITS.hosts + 1 }, (_, i) => `h${i}.io`);
    expect(refusals({ hosts: many })).toMatch(/at most 16/);
    expect(refusals({ hosts: many.slice(1) })).toBe("");
  });

  it("allows a call only to a declared host, a `*.` host never covering its bare domain", () => {
    const hosts = ["api.chargily.io", "*.posthog.com"];
    expect(hostAllowed(hosts, "api.chargily.io")).toBe(true);
    expect(hostAllowed(hosts, "API.Chargily.io")).toBe(true);
    expect(hostAllowed(hosts, "eu.posthog.com")).toBe(true);
    expect(hostAllowed(hosts, "a.eu.posthog.com")).toBe(true);
    for (const host of ["posthog.com", "evilposthog.com", "chargily.io", "api.chargily.io.evil.com", "evil.com", "api.chargily.io."]) expect(hostAllowed(hosts, host), host).toBe(false);
    expect(hostAllowed([], "api.chargily.io")).toBe(false);
  });

  it("reads each secret from a name of its own, never the platform's or another extension's", () => {
    expect(secretBinding("affiliates", "CHARGILY_KEY")).toBe("EXT_AFFILIATES__CHARGILY_KEY");
    expect(secretBinding("a-b", "C_D")).not.toBe(secretBinding("a-b-c", "D"));
    expect(secretBinding("a-b", "C_D")).toBe("EXT_A_B__C_D");
    for (const name of ["chargily_key", "1KEY", "KEY__X", "_KEY", "KEY_", "A-B", "K".repeat(49)]) expect(refusals({ secrets: { [name]: words("x") } }), name).toMatch(/uppercase letters and digits/);
    expect(refusals({ secrets: { K: words("x") } })).toBe("");
    expect(refusals({ secrets: { KEY: { ar: "x", en: "x" } } })).toMatch(/its secret "KEY" has no fr text/);
    expect(refusals({ secrets: ["KEY"] })).toMatch(/NAME: what it is for/);
    const many = Object.fromEntries(Array.from({ length: ACCESS_LIMITS.secrets + 1 }, (_, i) => [`K${i}`, words("x")]));
    expect(refusals({ secrets: many })).toMatch(/at most 16/);
  });

  it("gives the store database only to an extension that says so plainly", () => {
    for (const storeDb of [false, "yes", 1]) expect(refusals({ storeDb })).toMatch(/storeDb is true or left out/);
  });

  it("asks for nothing it leaves out", () => {
    for (const field of ["scopes", "hosts", "secrets", "storeDb"]) expect(refusals({ [field]: undefined })).toBe("");
  });
});
