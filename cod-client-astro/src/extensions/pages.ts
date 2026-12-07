/**
 * The page the build makes around each extension screen (experimental): the
 * chosen frame, sign-in and the page's permission, the screen as one React
 * island, and the extension's own stylesheet. Written to Astro's codegen
 * folder, never to the dashboard's source.
 */
import type { DashboardExtension, ExtensionPage } from "./slots";

export interface DashboardFiles {
  /** `src/extensions/runtime/` of the dashboard being built. */
  readonly runtime: string;
  /** The dashboard's own stylesheet, whose tokens and variants the extension's classes use. */
  readonly stylesheet: string;
}

export interface GeneratedPage {
  readonly route: string;
  readonly astro: { readonly name: string; readonly text: string };
  readonly island: { readonly name: string; readonly text: string };
}

export interface GeneratedExtension {
  readonly key: string;
  readonly stylesheet: { readonly name: string; readonly text: string };
  readonly pages: readonly GeneratedPage[];
}

const quoted = (value: string) => JSON.stringify(value);

/** Only the extension's Tailwind classes, built against the dashboard's tokens and variants. */
export function extensionStylesheet(dashboardStylesheet: string, sources: readonly string[]): string {
  return [
    `@reference ${quoted(dashboardStylesheet)};`,
    `@import "tailwindcss/utilities.css" layer(utilities) source(none);`,
    ...sources.map((source) => `@source ${quoted(source)};`),
    "",
  ].join("\n");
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

function astro(page: ExtensionPage, files: DashboardFiles, islandName: string, stylesheetName: string): string {
  return `---
import ExtensionLayout from ${quoted(`${files.runtime}/ExtensionLayout.astro`)};
import ExtensionPage from ${quoted(`./${islandName}`)};
import ${quoted(`./${stylesheetName}`)};
---

<ExtensionLayout frame=${quoted(page.frame)}>
  <ExtensionPage client:only="react" />
</ExtensionLayout>
`;
}

/** Every file of one extension's pages; `sources` are the folders its classes are read from. */
export function generateExtension(extension: DashboardExtension, files: DashboardFiles, sources: readonly string[]): GeneratedExtension {
  const key = extension.passport.key;
  const stylesheet = { name: "styles.css", text: extensionStylesheet(files.stylesheet, sources) };
  const pages = (extension.pages ?? []).map((page, index) => {
    const islandName = `page-${index}.tsx`;
    return {
      route: page.path,
      island: { name: islandName, text: island(key, page, files) },
      astro: { name: `page-${index}.astro`, text: astro(page, files, islandName, stylesheet.name) },
    };
  });
  return { key, stylesheet, pages };
}
