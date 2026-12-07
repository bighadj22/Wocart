/**
 * The page the build makes around each extension screen (experimental): the
 * chosen frame, sign-in and the page's permission, and the screen as one
 * React island. Written to Astro's codegen folder, never to the dashboard's
 * source. The screen's classes are built into the dashboard's own stylesheet
 * (`extensionSources`), never into one of their own: two Tailwind builds on
 * one page override each other's breakpoints.
 */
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
