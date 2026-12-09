import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, envField, passthroughImageService } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { isDetailPath } from "./detail-routes.mjs";
import { extensionsIntegration } from "./src/extensions/integration.ts";

const orderDetailFallback = {
  name: "order-detail-static-fallback",
  // Vite resolves plugin hooks (including configureServer) in enforce-sorted
  // order: pre plugins install their dev middleware before the Cloudflare
  // runtime proxy, which otherwise handles every request first.
  enforce: "en",
  configureServer(server) {
    server.middlewares.use(async (request, response, next) => {
      const pathname = request.url?.split("?", 1)[0] ?? "";
      const isDetail = isDetailPath(pathname);
      // Host-level SPA fallback: mirror production's
      // assets.not_found_handling = "single-page-application" (wrangler.toml)
      // by serving the client index for detail loads. Mutating-and-forwarding
      // cannot work here: the adapter stack restores the request URL after
      // the middleware chain, so we serve the proven root page directly.
      if (!isDetail || request.method !== "GET") return next();
       const base = server.resolvedUrls?.local?.[0];
       if (!base) return next();
       try {
         const upstream = await fetch(base, { headers: { accept: "text/html" } });
         response.statusCode = upstream.status;
         response.setHeader("content-type", upstream.headers.get("content-type") ?? "text/html; charset=utf-8");
         response.end(Buffer.from(await upstream.arrayBuffer()));
       } catch {
         next();
       }
    });
  },
};

// Static-first: every page prerenders at build time except routes that opt out
// with `export const prerender = false` (sign-in, the MCP relay, the reset link).
// `astro dev` keeps its own dependency cache. `astro check` and `astro build`
// run Vite against this same project and rewrite a shared cache with their own,
// smaller scan — under a running dev server that leaves every open page
// importing deleted files (404s, islands that never hydrate, a blank page).
const devServer = process.argv.includes("dev");

// The dashboard runs on any host: pages are static, and its one server route
// forwards sign-in to cod-server. DEPLOY_TARGET picks the host's adapter.
const deployTarget = process.env.DEPLOY_TARGET ?? "cloudflare";
const devConfig = process.env.WOCART_DASHBOARD_CONFIG;
if (!["cloudflare", "vercel"].includes(deployTarget)) {
  throw new Error(`DEPLOY_TARGET must be "cloudflare" or "vercel", not "${deployTarget}".`);
}
const storeExtensions = fileURLToPath(new URL("../extensions/dashboard.ts", import.meta.url));
const extensionsModule = resolve(process.env.WOCART_EXTENSIONS ?? (existsSync(storeExtensions) ? storeExtensions : fileURLToPath(new URL("./src/extensions/none.ts", import.meta.url))));
const { default: extensions } = await import(/* @vite-ignore */ pathToFileURL(extensionsModule).href);

const adapter =
  deployTarget === "vercel"
    ? (await import("@astrojs/vercel")).default()
    : (await import("@astrojs/cloudflare")).default({ imageService: "passthrough", ...(devConfig ? { configPath: devConfig } : {}) });

export default defineConfig({
  output: "static",
  // No Astro.session usage (sign-in is forwarded to cod-server) — docs:
  // session:false skips SESSION KV provisioning and drops the session
  // runtime from the Worker bundle.
  session: false,
  // No page resizes an image on any host: no image service ships in the
  // server code (on Vercel, the default one would carry sharp's native code).
  image: { service: passthroughImageService() },
  redirects: {
    "/whatsapp": "/apps/whatsapp-button",
  },
  env: {
    schema: {
      PUBLIC_API_URL: envField.string({ context: "client", access: "public" }),
      // Read at run time on the dashboard's host: sign-in is forwarded to this
      // server, signed with this secret (cod-shared/lib/forwarded-request.ts).
      COD_SERVER_URL: envField.string({ context: "server", access: "secret", optional: true }),
      AUTH_FORWARD_SECRET: envField.string({ context: "server", access: "secret", optional: true }),
    },
  },
  integrations: [react(), extensionsIntegration(extensions, extensionsModule)],
  adapter,
  vite: {
    cacheDir: devServer ? "node_modules/.vite-dev" : undefined,
    // Mirror production's assets.not_found_handling = "single-page-application"
    // (wrangler.toml): Vite's first-class SPA fallback serves the client index
    // for unmatched HTML requests during astro dev only.
    appType: "spa",
    plugins: [orderDetailFallback, tailwindcss()],
    // Pre-bundle the dependencies of every source module at startup, not only
    // the ones Vite's scan reaches from the pages. A component loaded with
    // `lazy(() => import(...))` (the rich-text editors) is otherwise
    // discovered on first use, mid-request: Vite re-bundles, and the editor's
    // in-flight imports point at files that no longer exist (404, the editor
    // never loads). Dev only — the production build bundles everything.
    optimizeDeps: {
      entries: ["src/**/*.{ts,tsx}", "!src/**/*.test.{ts,tsx}"],
      // Astro's own client modules, reached from its generated page scripts
      // rather than from any source file the scan reads.
      include: [
        "astro/virtual-modules/transitions-events.js",
        "astro/virtual-modules/transitions-router.js",
        "astro/virtual-modules/transitions-swap-functions.js",
        "astro/virtual-modules/transitions-types.js",
      ],
    },
    // The server half has the same race on a cold start: these are discovered
    // after the first scan, the worker re-bundles, and the dev server can exit
    // before it is ready — or briefly hold two copies of React, which breaks
    // every hook. Declared up front, they are bundled with the rest. Vite 8
    // reads this under `environments.ssr`; the legacy `vite.ssr.optimizeDeps`
    // key is ignored with the Cloudflare adapter (Theme-00 hit the same).
    environments: {
      ssr: {
        optimizeDeps: {
          include: [
            "astro/assets/services/noop",
            "astro/logger/console",
          ],
        },
      },
    },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
  },
});
