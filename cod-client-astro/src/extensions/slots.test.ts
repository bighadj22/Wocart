import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Package } from "lucide-react";
import { LOCALES } from "@/i18n/config";
import { EXTENSION_LANGUAGES, defineExtension } from "../../../cod-shared/extensions/passport";
import { EXTENSIONS } from "./index";
import { extensionsIntegration } from "./integration";
import { extensionStylesheet, generateExtension } from "./pages";
import { checkDashboardExtensions, type DashboardExtension, type ExtensionLink, type ExtensionPage } from "./slots";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = defineExtension({
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports") },
});
const reports: DashboardExtension = {
  passport,
  pages: [
    { path: "/ext/sales-reports", component: "/builds/reports/Reports.tsx", frame: "dashboard", permission: "sales-reports:view" },
    { path: "/ext/sales-reports/month", component: "/builds/reports/Month.jsx", frame: "full", permission: "orders:read" },
  ],
  links: [{ href: "/ext/sales-reports", label: words("Reports"), icon: Package, permission: "sales-reports:view" }],
};
const page = reports.pages![0]!;
const withPage = (change: Partial<ExtensionPage>) => [{ ...reports, pages: [{ ...page, ...change }], links: [] }];
const withLink = (link: Partial<ExtensionLink>) => [{ ...reports, links: [{ ...reports.links![0]!, ...link }] }];

describe("the dashboard's extensions", () => {
  it("are none in the open source", () => {
    expect(EXTENSIONS).toEqual([]);
  });

  it("are labelled in exactly the dashboard's languages", () => {
    expect([...EXTENSION_LANGUAGES].sort()).toEqual([...LOCALES].sort());
  });
});

describe("checkDashboardExtensions", () => {
  it("accepts a well-formed extension, and none", () => {
    expect(checkDashboardExtensions([])).toEqual([]);
    expect(checkDashboardExtensions([reports])).toEqual([]);
  });

  it("refuses an extension its passport check refuses", () => {
    expect(checkDashboardExtensions([{ passport: { ...passport, key: "orders" } }])).toEqual([expect.stringContaining('Extension "orders": its key is already the platform\'s')]);
  });

  it.each([["/orders"], ["/ext/sales"], ["/ext/sales-reports-old"], ["/ext/other/sales-reports"]])("refuses a page at %s, outside /ext/<key>", (path) => {
    expect(checkDashboardExtensions(withPage({ path }))).toEqual([`Extension "sales-reports", page ${path}: it must be /ext/sales-reports or under it`]);
  });

  it.each([["/ext/sales-reports/[month]"], ["/ext/sales-reports/"], ["/ext/sales-reports//month"], ["/ext/sales-reports/Month"], ["/ext/sales-reports/month?id=1"], ["/ext/sales-reports/-month"], ["/ext/sales-reports/[month]/ext/ok"]])(
    "refuses a page at %s, not a static path",
    (path) => {
      expect(checkDashboardExtensions(withPage({ path }))).toEqual([`Extension "sales-reports", page ${path}: its path must be static, lowercase letters, digits and hyphens between slashes`]);
    },
  );

  it("refuses two pages on one path", () => {
    expect(checkDashboardExtensions([{ ...reports, pages: [page, { ...page, frame: "full" }] }])).toEqual(['Extension "sales-reports", page /ext/sales-reports: another page has this path']);
  });

  it.each([["/x/Page.astro"], ["/x/Page.ts"], ["/x/page.tsx.map"]])("refuses a component at %s, not a .tsx or .jsx file", (component) => {
    expect(checkDashboardExtensions(withPage({ component }))).toEqual(['Extension "sales-reports", page /ext/sales-reports: its component must be a .tsx or .jsx file']);
  });

  it("refuses a frame it does not know", () => {
    expect(checkDashboardExtensions(withPage({ frame: "modal" as never }))).toEqual(['Extension "sales-reports", page /ext/sales-reports: its frame must be dashboard or full']);
  });

  it("refuses a page gated by a permission neither the platform's nor its own, and accepts a platform one", () => {
    expect(checkDashboardExtensions(withPage({ permission: "other:view" }))).toEqual(['Extension "sales-reports", page /ext/sales-reports: "other:view" is neither the platform\'s nor one this extension declares']);
    expect(checkDashboardExtensions(withPage({ permission: "orders:read" }))).toEqual([]);
  });

  it.each([["/settings"], ["/ext/sales-reports/archive"]])("refuses a link to %s, not one of its pages", (href) => {
    expect(checkDashboardExtensions(withLink({ href }))).toEqual([`Extension "sales-reports", link ${href}: it must point to one of this extension's pages`]);
  });

  it("refuses a link gated by a permission neither the platform's nor its own, and accepts a platform one", () => {
    expect(checkDashboardExtensions(withLink({ permission: "other:view" }))).toEqual(['Extension "sales-reports", link /ext/sales-reports: "other:view" is neither the platform\'s nor one this extension declares']);
    expect(checkDashboardExtensions(withLink({ permission: "orders:read" }))).toEqual([]);
  });

  it("refuses a link label missing in a dashboard language", () => {
    expect(checkDashboardExtensions(withLink({ label: { ar: "تقارير", en: "Reports", fr: " " } }))).toEqual(['Extension "sales-reports", link /ext/sales-reports: it has no fr label']);
  });
});

describe("the build", () => {
  const dashboard = new URL("../../", import.meta.url);
  const root = fileURLToPath(dashboard).replace(/\/$/, "");
  const workspace = fileURLToPath(new URL("../", dashboard)).replace(/\/$/, "");
  const outside = mkdtempSync(join(tmpdir(), "wocart-extensions-"));
  afterAll(() => rmSync(outside, { recursive: true, force: true }));
  let runs = 0;
  const setup = (extensions: readonly DashboardExtension[], module = "/builds/extensions.ts") => {
    const injectRoute = vi.fn();
    const updateConfig = vi.fn();
    const codegen = join(outside, `codegen-${++runs}`);
    mkdirSync(codegen);
    const createCodegenDir = () => pathToFileURL(`${codegen}/`);
    const hook = extensionsIntegration(extensions, module).hooks["astro:config:setup"]!;
    const run = () => (hook as (options: unknown) => void)({ config: { root: dashboard }, createCodegenDir, injectRoute, updateConfig });
    return { injectRoute, updateConfig, run, codegen };
  };
  const runtime = join(root, "src", "extensions", "runtime");

  it("adds no page and writes nothing with no extension, and reads the open-source list", () => {
    const { injectRoute, updateConfig, run, codegen } = setup([], "/repo/cod-client-astro/src/extensions/none.ts");
    writeFileSync(join(codegen, "kept"), "");
    run();
    expect(injectRoute).not.toHaveBeenCalled();
    expect(updateConfig).toHaveBeenCalledWith({ vite: { resolve: { alias: { "#extensions": "/repo/cod-client-astro/src/extensions/none.ts", "wocart:dashboard": join(runtime, "index.ts") } } } });
    expect(readdirSync(codegen)).toEqual(["kept"]);
  });

  it("makes a page around each screen, prerendered like every dashboard page, from a fresh folder", () => {
    const { injectRoute, updateConfig, run, codegen } = setup([reports], "/builds/extensions.ts");
    writeFileSync(join(codegen, "stale.astro"), "");
    run();
    const folder = join(codegen, "sales-reports");
    expect(injectRoute.mock.calls.map(([route]) => route)).toEqual([
      { pattern: "/ext/sales-reports", entrypoint: join(folder, "page-0.astro"), prerender: true },
      { pattern: "/ext/sales-reports/month", entrypoint: join(folder, "page-1.astro"), prerender: true },
    ]);
    expect(readdirSync(codegen)).toEqual(["sales-reports"]);
    expect(readdirSync(folder).sort()).toEqual(["page-0.astro", "page-0.tsx", "page-1.astro", "page-1.tsx", "styles.css"]);
    expect(readFileSync(join(folder, "page-1.astro"), "utf8")).toContain('<ExtensionLayout frame="full">');
    expect(readFileSync(join(folder, "page-1.tsx"), "utf8")).toContain('import Screen from "/builds/reports/Month.jsx";');
    expect(updateConfig.mock.calls[0]![0].vite.resolve).toEqual({ alias: { "#extensions": "/builds/extensions.ts", "wocart:dashboard": join(runtime, "index.ts") }, dedupe: ["react", "react-dom"] });
  });

  it("makes nothing for an extension without pages", () => {
    const { injectRoute, run, codegen } = setup([{ ...reports, pages: [], links: [] }]);
    run();
    expect(injectRoute).not.toHaveBeenCalled();
    expect(existsSync(codegen)).toBe(false);
  });

  it("lets the dev server read each extension's project beside the dashboard's own, and styles the screens found there", () => {
    const repo = join(outside, "cloud");
    const screens = join(repo, "studio", "src", "store");
    mkdirSync(screens, { recursive: true });
    writeFileSync(join(repo, "package.json"), JSON.stringify({ workspaces: ["studio"] }));
    const build = join(outside, "build");
    const loose = join(outside, "loose");
    mkdirSync(build);
    mkdirSync(loose);
    const pages: ExtensionPage[] = [
      { ...page, path: "/ext/sales-reports", component: join(screens, "Studio.tsx") },
      { ...page, path: "/ext/sales-reports/settings", component: join(screens, "Settings.tsx") },
      { ...page, path: "/ext/sales-reports/month", component: join(loose, "Month.tsx") },
    ];
    const { updateConfig, run, codegen } = setup([{ ...reports, pages, links: [] }], join(build, "dashboard-extensions.ts"));
    run();
    expect(updateConfig.mock.calls[0]![0].vite.server.fs.allow).toEqual([workspace, build, repo, loose]);
    expect(readFileSync(join(codegen, "sales-reports", "styles.css"), "utf8")).toBe(extensionStylesheet(join(root, "src", "styles", "globals.css"), [repo, loose]));
  });

  it("fails with every refusal, and makes nothing", () => {
    const { injectRoute, run, codegen } = setup(withPage({ path: "/orders", component: "/x/Page.astro" }));
    expect(run).toThrow(/extensions were refused:\n- .*page \/orders: it must be.*\n- .*its component must be a \.tsx or \.jsx file/);
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readdirSync(codegen)).toEqual([]);
  });
});

describe("the page made around a screen", () => {
  const files = { runtime: "/dash/src/extensions/runtime", stylesheet: "/dash/src/styles/globals.css" };
  const generated = generateExtension(reports, files, ["/builds"]);

  it("lays out the page's frame, mounts the screen as one island, and loads the extension's stylesheet", () => {
    expect(generated.pages.map((made) => made.astro.text)).toEqual([0, 1].map((index) => `---
import ExtensionLayout from "/dash/src/extensions/runtime/ExtensionLayout.astro";
import ExtensionPage from "./page-${index}.tsx";
import "./styles.css";
---

<ExtensionLayout frame="${index === 0 ? "dashboard" : "full"}">
  <ExtensionPage client:only="react" />
</ExtensionLayout>
`));
  });

  it("puts the screen behind sign-in and the page's own permission", () => {
    expect(generated.pages[1]!.island.text).toBe(`import Screen from "/builds/reports/Month.jsx";
import { ExtensionRoot } from "/dash/src/extensions/runtime/runtime.tsx";

export default function ExtensionPage() {
  return (
    <ExtensionRoot extension={"sales-reports"} permission={"orders:read"} frame={"full"}>
      <Screen />
    </ExtensionRoot>
  );
}
`);
  });

  it("styles only the extension's classes, with the dashboard's tokens and variants", () => {
    expect(generated.stylesheet).toEqual({
      name: "styles.css",
      text: '@reference "/dash/src/styles/globals.css";\n@import "tailwindcss/utilities.css" layer(utilities) source(none);\n@source "/builds";\n',
    });
  });

  it("quotes every path, so a path cannot break out of the generated code", () => {
    const odd = generateExtension({ ...reports, pages: [{ ...page, component: '/x/a"b\\c.tsx' }] }, files, ['/x/a"b']);
    expect(odd.pages[0]!.island.text).toContain('import Screen from "/x/a\\"b\\\\c.tsx";');
    expect(odd.stylesheet.text).toContain('@source "/x/a\\"b";');
  });
});
