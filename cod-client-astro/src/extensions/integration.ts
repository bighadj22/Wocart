/**
 * The dashboard's extensions at build time: checked, a page made around each
 * screen (`./pages`), `#extensions` pointed at the build's own list so the
 * sidebar and the Team page read the same extensions, `#extensions.css` at
 * the folders of their classes, which the dashboard's one stylesheet reads,
 * and `wocart:dashboard` and `wocart:dashboard/ui` at what screens may use. The dev server reads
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
import { guardExtension } from "../../../scripts/extension-guard.mjs";
import { extensionSources, generateExtension } from "./pages";
import { checkDashboardExtensions, type DashboardExtension } from "./slots";

const projectOf = (folder: string) => searchForWorkspaceRoot(folder);

/** The nearest folder above `file` with a package.json, or the file's own folder. */
function packageOf(file: string): string {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "package.json"))) return folder;
    if (dirname(folder) === folder) return dirname(file);
  }
}

/** Every import of an extension's screen that the build refuses (`scripts/extension-guard.mjs`). */
export type ScreenGuard = (screen: string) => Promise<string[]>;

const guardScreen: ScreenGuard = (screen) => guardExtension({ entry: screen, side: "screen" });

export function extensionsIntegration(extensions: readonly DashboardExtension[], module: string, guard: ScreenGuard = guardScreen): AstroIntegration {
  return {
    name: "wocart-extensions",
    hooks: {
      "astro:config:setup": async ({ config, createCodegenDir, injectRoute, updateConfig }) => {
        const refusals = checkDashboardExtensions(extensions);
        if (refusals.length === 0) {
          const screens = [...new Set(extensions.flatMap((extension) => (extension.pages ?? []).map((page) => page.component)))];
          for (const screen of screens) refusals.push(...(await guard(screen)));
        }
        if (refusals.length > 0) throw new Error(`The dashboard's extensions were refused:\n- ${refusals.join("\n- ")}`);
        const root = fileURLToPath(config.root);
        const runtime = join(root, "src", "extensions", "runtime");
        const alias = [
          { find: /^#extensions$/, replacement: module },
          { find: /^wocart:dashboard$/, replacement: join(runtime, "index.ts") },
          { find: /^wocart:dashboard\/ui$/, replacement: join(runtime, "ui.ts") },
        ];
        const styles = (replacement: string) => [...alias, { find: /^#extensions\.css$/, replacement }];
        const noStyles = join(root, "src", "extensions", "none.css");
        if (extensions.length === 0) {
          updateConfig({ vite: { resolve: { alias: styles(noStyles) } } });
          return;
        }
        const codegen = fileURLToPath(createCodegenDir());
        rmSync(codegen, { recursive: true, force: true });
        const files = { runtime };
        const read: string[] = [];
        const classes: string[] = [];
        for (const extension of extensions) {
          const pages = extension.pages ?? [];
          if (pages.length === 0) continue;
          const sources = extension.sources ?? [...new Set(pages.map((page) => packageOf(page.component)))];
          read.push(...pages.map((page) => dirname(page.component)), ...sources);
          classes.push(...sources);
          const generated = generateExtension(extension, files);
          const folder = join(codegen, generated.key);
          mkdirSync(folder, { recursive: true });
          for (const page of generated.pages) {
            writeFileSync(join(folder, page.island.name), page.island.text);
            writeFileSync(join(folder, page.astro.name), page.astro.text);
            injectRoute({ pattern: page.route, entrypoint: join(folder, page.astro.name), prerender: true });
          }
        }
        const stylesheet = join(codegen, "extensions.css");
        if (classes.length > 0) writeFileSync(stylesheet, extensionSources([...new Set(classes)]));
        const dashboard = searchForWorkspaceRoot(root);
        const projects = [dirname(module), ...read].map(projectOf);
        updateConfig({ vite: { resolve: { alias: styles(classes.length > 0 ? stylesheet : noStyles), dedupe: ["react", "react-dom", "lucide-react"] }, server: { fs: { allow: [...new Set([dashboard, ...projects])] } } } });
      },
    },
  };
}
