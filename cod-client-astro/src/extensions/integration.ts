/**
 * The dashboard's extensions at build time: checked, a page made around each
 * screen (`./pages`), `#extensions` pointed at the list the build writes for
 * the browser (`browserList`: data, never a descriptor's code), `#extensions.css` at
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
import * as lucide from "lucide-react";
import { searchForWorkspaceRoot } from "vite";
import { guardExtension } from "../../../scripts/extension-guard.mjs";
import { browserList, extensionSources, generateExtension } from "./pages";
import { checkDashboardExtensions, type DashboardExtension } from "./slots";

const projectOf = (folder: string) => searchForWorkspaceRoot(folder);

/** The nearest folder above `file` with a package.json, or the file's own folder. */
function packageOf(file: string): string {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "package.json"))) return folder;
    if (dirname(folder) === folder) return dirname(file);
  }
}

/** The files of an extension's screens and panels. */
const componentsOf = ({ pages = [], panels = [] }: DashboardExtension): string[] => [...pages, ...panels].map(({ component }) => component);

/** Every import of an extension's screen that the build refuses (`scripts/extension-guard.mjs`). */
export type ScreenGuard = (screen: string) => Promise<string[]>;

const guardScreen: ScreenGuard = (screen) => guardExtension({ entry: screen, side: "screen" });

const lucideExports = lucide as unknown as Record<string, { displayName?: unknown } | undefined>;

/** The name the dashboard's Lucide exports `icon` under, or null when it is not one of Lucide's icons. */
export function lucideIconName(icon: unknown): string | null {
  const name = icon && (typeof icon === "object" || typeof icon === "function") ? (icon as { displayName?: unknown }).displayName : undefined;
  return typeof name === "string" && lucideExports[name]?.displayName === name ? name : null;
}

export function extensionsIntegration(extensions: readonly DashboardExtension[], module: string, guard: ScreenGuard = guardScreen): AstroIntegration {
  return {
    name: "wocart-extensions",
    hooks: {
      "astro:config:setup": async ({ config, createCodegenDir, injectRoute, updateConfig }) => {
        const refusals = checkDashboardExtensions(extensions);
        if (refusals.length === 0) {
          const screens = [...new Set(extensions.flatMap(componentsOf))];
          for (const screen of screens) refusals.push(...(await guard(screen)));
        }
        const browser = browserList(extensions, lucideIconName);
        if (refusals.length === 0) refusals.push(...browser.refusals);
        if (refusals.length > 0) throw new Error(`The dashboard's extensions were refused:\n- ${refusals.join("\n- ")}`);
        const root = fileURLToPath(config.root);
        const runtime = join(root, "src", "extensions", "runtime");
        const codegen = extensions.length > 0 ? fileURLToPath(createCodegenDir()) : null;
        const list = codegen ? join(codegen, "extensions.ts") : module;
        const alias = [
          { find: /^#extensions$/, replacement: list },
          { find: /^wocart:dashboard$/, replacement: join(runtime, "index.ts") },
          { find: /^wocart:dashboard\/ui$/, replacement: join(runtime, "ui.ts") },
        ];
        const styles = (replacement: string) => [...alias, { find: /^#extensions\.css$/, replacement }];
        const noStyles = join(root, "src", "extensions", "none.css");
        if (!codegen) {
          updateConfig({ vite: { resolve: { alias: styles(noStyles) } } });
          return;
        }
        rmSync(codegen, { recursive: true, force: true });
        mkdirSync(codegen, { recursive: true });
        writeFileSync(list, browser.text);
        const files = { runtime };
        const read: string[] = [];
        const classes: string[] = [];
        for (const extension of extensions) {
          const components = componentsOf(extension);
          if (components.length === 0) continue;
          const sources = extension.sources ?? [...new Set(components.map(packageOf))];
          read.push(...components.map((component) => dirname(component)), ...sources);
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
