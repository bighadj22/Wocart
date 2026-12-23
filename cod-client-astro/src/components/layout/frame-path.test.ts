import { describe, expect, it } from "vitest";
import { isFramelessPath } from "./frame-path";

describe("routes without the dashboard frame", () => {
  it("are the root alone", () => {
    expect(isFramelessPath("/")).toBe(true);
  });

  it("leave every other page, detail pages included, inside the frame", () => {
    for (const path of ["/dashboard", "/orders", "/orders/ord_1", "/orders/abandoned/", "/landing-pages", "/landing-pages/new", "/landing-pages/lp_1", "/landing-pages/lp_1/studio", "/customers/c_1/edit"]) {
      expect(isFramelessPath(path), path).toBe(false);
    }
  });
});
