/**
 * The dashboard's extensions at build time: checked, a page made around each
 * screen (`./pages`), `#extensions` pointed at the build's own list so the
 * sidebar and the Team page read the same extensions, and `wocart:dashboard`
 * and `wocart:dashboard/ui` at what screens may use. The dev server reads
 * only the files Vite allows;
 * each extension's own project joins the dashboard's there, found by Vite's
 * own rule. A screen runs on the dashboard's React, whichever copy its own
 * project installs.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { searchForWorkspaceRoot } from "vite";
import { generateExtension } from "./pages";
import { checkDashboardExtensions, type DashboardExtension } from "./slots";

const projectOf = (folder: string) => searchForWorkspaceRoot(folder);

/** The nearest folder above `file` with a package.json, or the file's own folder. */
function packageOf(file: string): string {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "package.json"))) return folder;
    if (dirname(folder) === folder) return dirname(file);
  }
}

export function extensionsIntegration(extensions: readonly DashboardExtension[], module: string): AstroIntegration {
  return {
    name: "wocart-extensions",
    hooks: {
      "astro:config:setup": ({ config, createCodegenDir, injectRoute, updateConfig }) => {
        const refusals = checkDashboardExtensions(extensions);
        if (refusals.length > 0) throw new Error(`The dashboard's extensions were refused:\n- ${refusals.join("\n- ")}`);
        const root = fileURLToPath(config.root);
        const runtime = join(root, "src", "extensions", "runtime");
        const alias = [
          { find: /^#extensions$/, replacement: module },
          { find: /^wocart:dashboard$/, replacement: join(runtime, "index.ts") },
          { find: /^wocart:dashboard\/ui$/, replacement: join(runtime, "ui.ts") },
        ];
        if (extensions.length === 0) {
          updateConfig({ vite: { resolve: { alias } } });
          return;
        }
        const codegen = fileURLToPath(createCodegenDir());
        rmSync(codegen, { recursive: true, force: true });
        const files = { runtime, stylesheet: join(root, "src", "styles", "globals.css") };
        const read: string[] = [];
        for (const extension of extensions) {
          const pages = extension.pages ?? [];
          if (pages.length === 0) continue;
          const sources = extension.sources ?? [...new Set(pages.map((page) => packageOf(page.component)))];
          read.push(...pages.map((page) => dirname(page.component)), ...sources);
          const generated = generateExtension(extension, files, sources);
          const folder = join(codegen, generated.key);
          mkdirSync(folder, { recursive: true });
          writeFileSync(join(folder, generated.stylesheet.name), generated.stylesheet.text);
          for (const page of generated.pages) {
            writeFileSync(join(folder, page.island.name), page.island.text);
            writeFileSync(join(folder, page.astro.name), page.astro.text);
            injectRoute({ pattern: page.route, entrypoint: join(folder, page.astro.name), prerender: true });
          }
        }
        const dashboard = searchForWorkspaceRoot(root);
        const projects = [dirname(module), ...read].map(projectOf);
        updateConfig({ vite: { resolve: { alias, dedupe: ["react", "react-dom", "lucide-react"] }, server: { fs: { allow: [...new Set([dashboard, ...projects])] } } } });
      },
    },
  };
}
