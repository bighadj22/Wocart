import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

import { isCurrentPath } from "./nav";

describe("the current page in the navigation", () => {
  it("reads a path with a trailing slash like the same path without it", () => {
    expect(isCurrentPath("/orders/abandoned/", "/orders")).toBe(false);
    expect(isCurrentPath("/orders/spam/", "/orders")).toBe(false);
    expect(isCurrentPath("/orders/spam/", "/orders/spam")).toBe(true);
    expect(isCurrentPath("/orders/abandoned/", "/orders/abandoned")).toBe(true);
    expect(isCurrentPath("/orders/team/", "/orders")).toBe(false);
    expect(isCurrentPath("/orders/team/", "/orders/team")).toBe(true);
    expect(isCurrentPath("/products/stock/", "/products")).toBe(false);
    expect(isCurrentPath("/products/stock/", "/products/stock")).toBe(true);
    expect(isCurrentPath("/customers/", "/customers")).toBe(true);
    expect(isCurrentPath("/orders/", "/orders")).toBe(true);
  });

  it("lights a section for its own pages and nothing else", () => {
    expect(isCurrentPath("/orders/ord_1", "/orders")).toBe(true);
    expect(isCurrentPath("/orders/abandoned", "/orders")).toBe(false);
    expect(isCurrentPath("/customer-groups", "/customers")).toBe(false);
    expect(isCurrentPath("/", "/")).toBe(true);
    expect(isCurrentPath("/dashboard/", "/")).toBe(false);
  });
});

describe("the menu", () => {
  it("leads only to pages that exist", () => {
    const addresses = [...readFileSync("src/components/layout/nav.tsx", "utf8").matchAll(/href: "(\/[^"]*)"/g)].map(([, href]) => href!);
    expect(addresses.length).toBeGreaterThan(20);
    expect(addresses.filter((href) => !existsSync(`src/pages${href}.astro`) && !existsSync(`src/pages${href}/index.astro`))).toEqual([]);
  });
});
