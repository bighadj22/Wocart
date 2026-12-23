/**
 * The page the build makes around each extension screen (experimental): the
 * chosen frame, sign-in and the page's permission, and the screen as one
 * React island. Written to Astro's codegen folder, never to the dashboard's
 * source. The screen's classes are built into the dashboard's own stylesheet
 * (`extensionSources`), never into one of their own: two Tailwind builds on
 * one page override each other's breakpoints.
 */
import { EXTENSION_LANGUAGES, type Localized } from "../../../wocart-extension/src/passport";
import type { DashboardExtension, ExtensionPage } from "./slots";

export interface DashboardFiles {
  /** `src/extensions/runtime/` of the dashboard being built. */
  readonly runtime: string;
}

export interface GeneratedPage {
  readonly route: string;
  readonly astro: { readonly name: string; readonly text: string };
  readonly island: { readonly name: string; readonly text: string };
}

export interface GeneratedExtension {
  readonly key: string;
  readonly pages: readonly GeneratedPage[];
}

const quoted = (value: string) => JSON.stringify(value);

/** `#extensions.css`: the folders the dashboard's stylesheet reads extensions' classes from. */
export function extensionSources(sources: readonly string[]): string {
  return sources.map((source) => `@source ${quoted(source)};\n`).join("");
}

function island(key: string, page: ExtensionPage, files: DashboardFiles): string {
  return `import Screen from ${quoted(page.component)};
import { ExtensionRoot } from ${quoted(`${files.runtime}/runtime.tsx`)};

export default function ExtensionPage() {
  return (
    <ExtensionRoot extension={${quoted(key)}} permission={${quoted(page.permission)}} frame={${quoted(page.frame)}}>
      <Screen />
    </ExtensionRoot>
  );
}
`;
}

function astro(page: ExtensionPage, files: DashboardFiles, islandName: string): string {
  return `---
import ExtensionLayout from ${quoted(`${files.runtime}/ExtensionLayout.astro`)};
import ExtensionPage from ${quoted(`./${islandName}`)};
---

<ExtensionLayout frame=${quoted(page.frame)}>
  <ExtensionPage client:only="react" />
</ExtensionLayout>
`;
}

/** Every file of one extension's pages. */
export function generateExtension(extension: DashboardExtension, files: DashboardFiles): GeneratedExtension {
  const key = extension.passport.key;
  const pages = (extension.pages ?? []).map((page, index) => {
    const islandName = `page-${index}.tsx`;
    return {
      route: page.path,
      island: { name: islandName, text: island(key, page, files) },
      astro: { name: `page-${index}.astro`, text: astro(page, files, islandName) },
    };
  });
  return { key, pages };
}

const labels = (label: Localized) => Object.fromEntries(EXTENSION_LANGUAGES.map((language) => [language, label[language]]));

/**
 * The browser's `#extensions`: each extension's key, name, permissions,
 * sidebar links and panels as data, the icons imported by name from the
 * dashboard's Lucide and each panel's code loaded only when a page shows it.
 * Its descriptor never reaches the browser.
 */
export function browserList(extensions: readonly DashboardExtension[], iconName: (icon: unknown) => string | null): { text: string; refusals: string[] } {
  const refusals: string[] = [];
  const icons = new Set<string>();
  const entries = extensions.map(({ passport, links = [], panels = [] }) => {
    const shown = links.map((link) => {
      const icon = iconName(link.icon);
      if (!icon) refusals.push(`Extension "${passport.key}", link ${link.href}: its icon must be one of lucide-react's icons`);
      else icons.add(icon);
      return `{ href: ${quoted(link.href)}, label: ${JSON.stringify(labels(link.label))}, icon: ${icon}, permission: ${quoted(link.permission)} }`;
    });
    const permissions = Object.fromEntries(Object.entries(passport.permissions).map(([action, label]) => [action, labels(label)]));
    const boxes = panels.map((panel) => `{ place: ${quoted(panel.place)}, title: ${JSON.stringify(labels(panel.title))}, permission: ${quoted(panel.permission)}, load: () => import(${quoted(panel.component)}) }`);
    return `  { passport: ${JSON.stringify({ key: passport.key, name: passport.name, permissions })}, links: [${shown.join(", ")}], panels: [${boxes.join(", ")}] },\n`;
  });
  const imports = icons.size > 0 ? `import { ${[...icons].sort().join(", ")} } from "lucide-react";\n\n` : "";
  return { text: `${imports}export default [\n${entries.join("")}];\n`, refusals };
}
