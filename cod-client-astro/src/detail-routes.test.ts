import { describe, expect, it } from "vitest";
import { DETAIL_ROUTES, isDetailPath, withDetailRoutes } from "../detail-routes.mjs";

describe("the dashboard's detail addresses", () => {
  it("are answered by the app shell", () => {
    for (const path of [
      "/orders/ord_123",
      "/orders/ord_123/",
      "/customers/c1",
      "/customers/c1/edit",
      "/customer-groups/g1/edit",
      "/customer-tags/t1",
      "/products/p1/edit",
      "/product-groups/pg1/edit",
      "/offers/o1",
      "/coupons/k1",
      "/delivery/drivers/d1/compensations",
      "/delivery/companies/yalidine/stop-desks",
      "/delivery/shipping-profiles/s1/edit",
      "/team/u1",
      "/landing-pages/lp1",
      "/landing-pages/lp1/studio",
    ]) {
      expect(isDetailPath(path), path).toBe(true);
    }
  });

  it("leave real pages and other addresses alone", () => {
    for (const path of ["/", "/orders", "/orders/new", "/orders/abandoned", "/orders/spam/", "/orders/team", "/products/stock", "/products/new", "/customers/new", "/delivery/drivers/new", "/orders/a/b", "/api/auth/get-session", "/product-groups/pg1", "/landing-pages", "/landing-pages/new", "/landing-pages/lp1/studio/x"]) {
      expect(isDetailPath(path), path).toBe(false);
    }
  });
});

describe("a Vercel build", () => {
  const astroOutput = {
    version: 3,
    routes: [
      { src: "^/whatsapp$", headers: { Location: "/apps/whatsapp-button" }, status: 301 },
      { handle: "filesystem" },
      { src: "^/api/auth(?:/(.*?))?/?$", dest: "_render" },
      { src: "^/.*$", dest: "_render" },
    ],
  };

  it("answers the detail addresses with the shell right after the static files, before the server function", () => {
    const { routes } = withDetailRoutes(astroOutput);
    const filesystem = routes.findIndex((r: { handle?: string }) => r.handle === "filesystem");
    const shell = routes.slice(filesystem + 1, filesystem + 1 + DETAIL_ROUTES.length);
    expect(shell).toEqual(DETAIL_ROUTES.map((r) => ({ src: r.pattern, dest: "/index.html" })));
    expect(routes.slice(filesystem + 1 + DETAIL_ROUTES.length)).toEqual(astroOutput.routes.slice(2));
    expect(routes[0]).toEqual(astroOutput.routes[0]);
    const catchAll = routes.findIndex((r: { src?: string }) => r.src === "^/.*$");
    const signIn = routes.findIndex((r: { src?: string }) => r.src?.startsWith("^/api/auth"));
    expect(signIn).toBeLessThan(catchAll);
    for (const r of shell) expect(new RegExp(r.src).test("/api/auth/get-session")).toBe(false);
  });

  it("changes nothing when applied twice, and refuses an output it does not understand", () => {
    expect(withDetailRoutes(withDetailRoutes(astroOutput))).toEqual(withDetailRoutes(astroOutput));
    expect(() => withDetailRoutes({ routes: [{ src: "^/.*$", dest: "_render" }] })).toThrow(/filesystem/);
  });
});
