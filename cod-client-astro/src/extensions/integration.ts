/**
 * The dashboard's extensions at build time: checked, their pages injected,
 * and `#extensions` pointed at the build's own list so the sidebar and the
 * Team page read the same extensions the pages came from. The dev server
 * reads only the files Vite allows; each extension's own project joins the
 * dashboard's there, found by Vite's own rule.
 */
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { searchForWorkspaceRoot } from "vite";
import { checkDashboardExtensions, type DashboardExtension } from "./slots";

export function extensionsIntegration(extensions: readonly DashboardExtension[], module: string): AstroIntegration {
  return {
    name: "wocart-extensions",
    hooks: {
      "astro:config:setup": ({ config, injectRoute, updateConfig }) => {
        const refusals = checkDashboardExtensions(extensions);
        if (refusals.length > 0) throw new Error(`The dashboard's extensions were refused:\n- ${refusals.join("\n- ")}`);
        const pages = extensions.flatMap((extension) => extension.pages ?? []);
        for (const page of pages) injectRoute({ pattern: page.pattern, entrypoint: page.entrypoint, prerender: true });
        const alias = { "#extensions": module };
        if (extensions.length === 0) {
          updateConfig({ vite: { resolve: { alias } } });
          return;
        }
        const dashboard = searchForWorkspaceRoot(fileURLToPath(config.root));
        const projects = [module, ...pages.map((page) => page.entrypoint)].map((file) => searchForWorkspaceRoot(dirname(file)));
        updateConfig({ vite: { resolve: { alias }, server: { fs: { allow: [...new Set([dashboard, ...projects])] } } } });
      },
    },
  };
}
