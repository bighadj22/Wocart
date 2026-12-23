/**
 * The dashboard's client-routed addresses: one static shell (/index.html)
 * answers each of them and the app reads the address itself. Cloudflare does
 * this for every unknown address (not_found_handling = "single-page-application");
 * the dev server and a Vercel build need the list. A real static page with the
 * same prefix (/orders/new, /products/stock) is served first on every host.
 */
export const DETAIL_ROUTES = [
  { pattern: "^/orders/[^/]+/?$", except: ["/orders/new", "/orders/abandoned", "/orders/spam", "/orders/team"] },
  { pattern: "^/customers/[^/]+(?:/edit)?/?$", except: ["/customers/new"] },
  { pattern: "^/customer-groups/[^/]+(?:/edit)?/?$", except: ["/customer-groups/new"] },
  { pattern: "^/customer-tags/[^/]+(?:/edit)?/?$", except: ["/customer-tags/new"] },
  { pattern: "^/products/[^/]+(?:/edit)?/?$", except: ["/products/new", "/products/stock"] },
  { pattern: "^/product-groups/[^/]+/edit/?$", except: [] },
  { pattern: "^/offers/[^/]+/?$", except: ["/offers/new"] },
  { pattern: "^/coupons/[^/]+/?$", except: ["/coupons/new"] },
  { pattern: "^/delivery/drivers/[^/]+(?:/(?:edit|compensations))?/?$", except: ["/delivery/drivers/new"] },
  { pattern: "^/delivery/companies/[^/]+(?:/(?:credentials|stop-desks))?/?$", except: [] },
  { pattern: "^/delivery/shipping-profiles/[^/]+(?:/edit)?/?$", except: ["/delivery/shipping-profiles/new"] },
  { pattern: "^/team/[^/]+/?$", except: [] },
  { pattern: "^/landing-pages/[^/]+(?:/studio)?/?$", except: ["/landing-pages/new"] },
];

/** Whether the shell answers `pathname` (a static page of its own never does). */
export function isDetailPath(pathname) {
  const bare = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return DETAIL_ROUTES.some((route) => new RegExp(route.pattern).test(pathname) && !route.except.includes(bare));
}

/**
 * A Vercel Build Output config with the shell answering every detail address:
 * the routes go right after the filesystem phase, so static files win and the
 * server function sees only its own routes. Applying it twice changes nothing.
 */
export function withDetailRoutes(config) {
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const filesystem = routes.findIndex((route) => route.handle === "filesystem");
  if (filesystem === -1) throw new Error("The Vercel build output has no filesystem phase.");
  const ours = DETAIL_ROUTES.map((route) => ({ src: route.pattern, dest: "/index.html" }));
  const isOurs = (route) => ours.some((own) => own.src === route.src && own.dest === route.dest);
  const others = routes.filter((route) => !isOurs(route));
  const at = others.findIndex((route) => route.handle === "filesystem") + 1;
  return { ...config, routes: [...others.slice(0, at), ...ours, ...others.slice(at)] };
}
