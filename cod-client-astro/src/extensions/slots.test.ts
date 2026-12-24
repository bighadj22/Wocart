import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NotebookPen, Package } from "lucide-react";
import { LOCALES } from "@/i18n/config";
import { EXTENSION_LANGUAGES, defineExtension } from "../../../cod-shared/extensions/passport";
import { EXTENSIONS } from "./index";
import { extensionsIntegration, lucideIconName, type ScreenGuard } from "./integration";
import { browserList, extensionSources, generateExtension } from "./pages";
import { PANEL_PLACES } from "../../../wocart-extension/src/dashboard";
import { checkDashboardExtensions, type DashboardExtension, type ExtensionLink, type ExtensionPage, type ExtensionPanel } from "./slots";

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
type Alias = { find: string | RegExp; replacement: string };
/** What Vite's alias list turns `name` into (the first entry that matches, as @rollup/plugin-alias reads it), or null. */
function resolved(alias: readonly Alias[] | Record<string, string>, name: string): string | null {
  const entries = Array.isArray(alias) ? alias : Object.entries(alias).map(([find, replacement]) => ({ find, replacement }));
  for (const { find, replacement } of entries) {
    if (find instanceof RegExp) {
      if (find.test(name)) return name.replace(find, replacement);
    } else if (name === find || name.startsWith(`${find}/`)) return replacement + name.slice(find.length);
  }
  return null;
}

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

  it.each([["/x/Page.tsx"], ["/x/Page.jsx"], ["/x/dist/Page.js"], ["/x/dist/Page.mjs"]])("accepts a screen at %s, source or compiled", (component) => {
    expect(checkDashboardExtensions(withPage({ component }))).toEqual([]);
  });

  it("refuses two pages on one path", () => {
    expect(checkDashboardExtensions([{ ...reports, pages: [page, { ...page, frame: "full" }] }])).toEqual(['Extension "sales-reports", page /ext/sales-reports: another page has this path']);
  });

  it.each([["/x/Page.astro"], ["/x/Page.ts"], ["/x/page.tsx.map"], ["/x/Page.cjs"], ["/x/Page.js.map"], ["/x/Page.mjsx"]])("refuses a component at %s, not a screen module", (component) => {
    expect(checkDashboardExtensions(withPage({ component }))).toEqual(['Extension "sales-reports", page /ext/sales-reports: its component must be a .tsx, .jsx, .js or .mjs file']);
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

describe("an extension's panels", () => {
  const panel: ExtensionPanel = { place: "order", title: words("Sales"), component: "/builds/reports/Sales.tsx", permission: "sales-reports:view" };
  const withPanels = (...panels: ExtensionPanel[]) => checkDashboardExtensions([{ ...reports, panels }]);

  it("join the pages the dashboard opens to them, two on each at most", () => {
    expect(withPanels()).toEqual([]);
    expect(withPanels(...PANEL_PLACES.flatMap((place) => [{ ...panel, place }, { ...panel, place, permission: "orders:read" }]))).toEqual([]);
    expect(withPanels(panel, panel, panel)).toEqual(['Extension "sales-reports": it puts 3 panels on order; at most 2']);
  });

  it("are refused elsewhere, without a module, a permission or a title in every language", () => {
    const where = 'Extension "sales-reports", panel on';
    expect(withPanels({ ...panel, place: "settings" as never })).toEqual([`${where} settings: its place must be home, order, product, customer`]);
    expect(withPanels({ ...panel, component: "/x/Sales.astro" })).toEqual([`${where} order: its component must be a .tsx, .jsx, .js or .mjs file`]);
    expect(withPanels({ ...panel, permission: "other:view" })).toEqual([`${where} order: "other:view" is neither the platform's nor one this extension declares`]);
    expect(withPanels({ ...panel, title: { ar: "", en: "Sales", fr: "Ventes" } })).toEqual([`${where} order: it has no ar title`]);
  });
});

describe("the build", () => {
  const dashboard = new URL("../../", import.meta.url);
  const root = fileURLToPath(dashboard).replace(/\/$/, "");
  const workspace = fileURLToPath(new URL("../", dashboard)).replace(/\/$/, "");
  const outside = mkdtempSync(join(tmpdir(), "wocart-extensions-"));
  afterAll(() => rmSync(outside, { recursive: true, force: true }));
  let runs = 0;
  const setup = (extensions: readonly DashboardExtension[], module = "/builds/extensions.ts", guard: ScreenGuard | null = async () => []) => {
    const injectRoute = vi.fn();
    const updateConfig = vi.fn();
    const codegen = join(outside, `codegen-${++runs}`);
    mkdirSync(codegen);
    const createCodegenDir = () => pathToFileURL(`${codegen}/`);
    const hook = extensionsIntegration(extensions, module, guard ?? undefined).hooks["astro:config:setup"]!;
    const run = () => (hook as (options: unknown) => Promise<void>)({ config: { root: dashboard }, createCodegenDir, injectRoute, updateConfig });
    return { injectRoute, updateConfig, run, codegen };
  };
  const runtime = join(root, "src", "extensions", "runtime");

  it("lets screens name only what the dashboard makes public", async () => {
    const { updateConfig, run } = setup([reports]);
    await run();
    const { alias } = updateConfig.mock.calls[0]![0].vite.resolve;
    for (const name of ["wocart:dashboard/runtime", "wocart:dashboard/ui/button", "wocart:dashboard/index", "wocart:dashboardx", "#extensions/x", "x/wocart:dashboard", "x/wocart:dashboard/ui", "wocart:dashboard/uix"]) expect(resolved(alias, name)).toBeNull();
  });

  it("adds no page and writes nothing with no extension, and reads the open-source list", async () => {
    const { injectRoute, updateConfig, run, codegen } = setup([], "/repo/cod-client-astro/src/extensions/none.ts");
    writeFileSync(join(codegen, "kept"), "");
    await run();
    expect(injectRoute).not.toHaveBeenCalled();
    const { resolve } = updateConfig.mock.calls[0]![0].vite;
    expect(Object.keys(resolve)).toEqual(["alias"]);
    expect(resolved(resolve.alias, "#extensions")).toBe("/repo/cod-client-astro/src/extensions/none.ts");
    expect(resolved(resolve.alias, "wocart:dashboard")).toBe(join(runtime, "index.ts"));
    expect(resolved(resolve.alias, "wocart:dashboard/ui")).toBe(join(runtime, "ui.ts"));
    expect(resolved(resolve.alias, "#extensions.css")).toBe(join(root, "src", "extensions", "none.css"));
    expect(readFileSync(join(root, "src", "extensions", "none.css"), "utf8")).toBe("");
    expect(readdirSync(codegen)).toEqual(["kept"]);
  });

  it("makes a page around each screen, prerendered like every dashboard page, from a fresh folder", async () => {
    const { injectRoute, updateConfig, run, codegen } = setup([reports], "/builds/extensions.ts");
    writeFileSync(join(codegen, "stale.astro"), "");
    await run();
    const folder = join(codegen, "sales-reports");
    expect(injectRoute.mock.calls.map(([route]) => route)).toEqual([
      { pattern: "/ext/sales-reports", entrypoint: join(folder, "page-0.astro"), prerender: true },
      { pattern: "/ext/sales-reports/month", entrypoint: join(folder, "page-1.astro"), prerender: true },
    ]);
    expect(readdirSync(codegen).sort()).toEqual(["extensions.css", "extensions.ts", "sales-reports"]);
    expect(readdirSync(folder).sort()).toEqual(["page-0.astro", "page-0.tsx", "page-1.astro", "page-1.tsx"]);
    expect(readFileSync(join(folder, "page-1.astro"), "utf8")).toContain('<ExtensionLayout frame="full">');
    expect(readFileSync(join(folder, "page-1.tsx"), "utf8")).toContain('import Screen from "/builds/reports/Month.jsx";');
    const { resolve } = updateConfig.mock.calls[0]![0].vite;
    expect(resolve.dedupe).toEqual(["react", "react-dom", "lucide-react"]);
    expect(resolved(resolve.alias, "#extensions")).toBe(join(codegen, "extensions.ts"));
    expect(readFileSync(join(codegen, "extensions.ts"), "utf8")).toBe(browserList([reports], lucideIconName).text);
    expect(resolved(resolve.alias, "wocart:dashboard")).toBe(join(runtime, "index.ts"));
    expect(resolved(resolve.alias, "wocart:dashboard/ui")).toBe(join(runtime, "ui.ts"));
    expect(resolved(resolve.alias, "#extensions.css")).toBe(join(codegen, "extensions.css"));
  });

  it("makes no page for an extension without pages, and still gives the browser its permissions", async () => {
    const { injectRoute, updateConfig, run, codegen } = setup([{ ...reports, pages: [], links: [] }]);
    await run();
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readdirSync(codegen)).toEqual(["extensions.ts"]);
    expect(resolved(updateConfig.mock.calls[0]![0].vite.resolve.alias, "#extensions")).toBe(join(codegen, "extensions.ts"));
    expect(readFileSync(join(codegen, "extensions.ts"), "utf8")).toContain('"permissions":{"view":');
    expect(resolved(updateConfig.mock.calls[0]![0].vite.resolve.alias, "#extensions.css")).toBe(join(root, "src", "extensions", "none.css"));
  });

  it("gives the dashboard's one stylesheet the classes of every extension's screens", async () => {
    const other: DashboardExtension = {
      passport: { ...passport, key: "stock-alerts" },
      pages: [{ path: "/ext/stock-alerts", component: "/builds/alerts/Alerts.tsx", frame: "full", permission: "orders:read" }],
      sources: ["/builds/alerts", "/builds/kit"],
    };
    const { run, codegen } = setup([{ ...reports, sources: ["/builds/kit", "/builds/reports"] }, other]);
    await run();
    expect(readFileSync(join(codegen, "extensions.css"), "utf8")).toBe(extensionSources(["/builds/kit", "/builds/reports", "/builds/alerts"]));
  });

  it("guards a panel's imports, and gives the stylesheet its classes, as a screen's", async () => {
    const guarded: string[] = [];
    const folder = join(outside, "panel-package");
    mkdirSync(join(folder, "src"), { recursive: true });
    writeFileSync(join(folder, "package.json"), "{}");
    const component = join(folder, "src", "Points.tsx");
    const { injectRoute, run, codegen, updateConfig } = setup([{ passport, panels: [{ place: "customer", title: words("Points"), component, permission: "sales-reports:view" }] }], "/builds/extensions.ts", async (file) => (guarded.push(file), []));
    await run();
    expect(guarded).toEqual([component]);
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readFileSync(join(codegen, "extensions.css"), "utf8")).toBe(extensionSources([folder]));
    expect(updateConfig.mock.calls[0]![0].vite.server.fs.allow).toContain(folder);
  });

  it("lets the dev server read each extension's project beside the dashboard's own, and styles the package each screen is in", async () => {
    const repo = join(outside, "cloud");
    const screens = join(repo, "studio", "src", "store");
    mkdirSync(screens, { recursive: true });
    writeFileSync(join(repo, "package.json"), JSON.stringify({ workspaces: ["studio"] }));
    writeFileSync(join(repo, "studio", "package.json"), JSON.stringify({ name: "studio" }));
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
    await run();
    expect(updateConfig.mock.calls[0]![0].vite.server.fs.allow).toEqual([workspace, build, repo, loose]);
    expect(readFileSync(join(codegen, "extensions.css"), "utf8")).toBe(extensionSources([join(repo, "studio"), loose]));
  });

  it("styles exactly the folders an extension names when its screens are built from others, and lets the dev server read them", async () => {
    const repo = join(outside, "edition");
    const screen = join(repo, "edition", "design");
    const kit = join(outside, "shared-kit", "src");
    mkdirSync(screen, { recursive: true });
    mkdirSync(kit, { recursive: true });
    writeFileSync(join(repo, "edition", "package.json"), "{}");
    const { updateConfig, run, codegen } = setup([{ ...reports, sources: [kit, screen], pages: [{ ...page, component: join(screen, "Design.tsx") }], links: [] }], join(repo, "edition", "extensions.ts"));
    await run();
    expect(readFileSync(join(codegen, "extensions.css"), "utf8")).toBe(extensionSources([kit, screen]));
    expect(updateConfig.mock.calls[0]![0].vite.server.fs.allow).toEqual(expect.arrayContaining([kit]));
  });

  it.each([["styles"], ["./src"], [""]])("refuses a stylesheet source that is not an absolute folder: %j", (source) => {
    expect(checkDashboardExtensions([{ ...reports, sources: [source] }])).toEqual([`Extension "sales-reports", source ${JSON.stringify(source)}: it must be an absolute path`]);
  });

  it("guards each screen's imports once, and makes nothing when the guard refuses one", async () => {
    const guarded: string[] = [];
    const guard: ScreenGuard = async (screen) => {
      guarded.push(screen);
      return screen.endsWith("Month.jsx") ? [`reports: ${screen} imports "../../cod-server/src/db": it is outside the extension's own files`] : [];
    };
    const { injectRoute, run, codegen } = setup([reports], "/builds/extensions.ts", guard);
    await expect(run()).rejects.toThrow(/extensions were refused:\n- reports: \/builds\/reports\/Month\.jsx imports "\.\.\/\.\.\/cod-server\/src\/db"/);
    expect(guarded.sort()).toEqual(reports.pages!.map((page) => page.component).sort());
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readdirSync(codegen)).toEqual([]);
  });

  it("guards screens with the guard every build uses: an import of the store's own code is refused", async () => {
    const screen = join(outside, "screen-package", "Screen.tsx");
    mkdirSync(dirname(screen), { recursive: true });
    writeFileSync(join(outside, "screen-package", "package.json"), JSON.stringify({ name: "screen-package", dependencies: { "@wocart/extension": "0.1.0" } }));
    writeFileSync(screen, 'export { apiFetch } from "@/lib/api";\n');
    const { run } = setup([{ ...reports, pages: [{ ...reports.pages![0]!, component: screen }], links: [] }], "/builds/extensions.ts", null);
    await expect(run()).rejects.toThrow(/screen-package: Screen\.tsx imports "@\/lib\/api": it is the store's own code/);
  });

  it("accepts absolute stylesheet sources", async () => {
    expect(checkDashboardExtensions([{ ...reports, sources: ["/builds/kit/src", "/builds/screens"] }])).toEqual([]);
  });

  it("refuses a link whose icon is not one of Lucide's, and makes nothing", async () => {
    const drawn = Object.assign(() => null, { displayName: "MyLogo" });
    const { injectRoute, run, codegen } = setup(withLink({ icon: drawn as unknown as typeof Package }));
    await expect(run()).rejects.toThrow(/extensions were refused:\n- Extension "sales-reports", link \/ext\/sales-reports: its icon must be one of lucide-react's icons/);
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readdirSync(codegen)).toEqual([]);
  });

  it("fails with every refusal, and makes nothing", async () => {
    const { injectRoute, run, codegen } = setup(withPage({ path: "/orders", component: "/x/Page.astro" }));
    await expect(run()).rejects.toThrow(/extensions were refused:\n- .*page \/orders: it must be.*\n- .*its component must be a \.tsx, \.jsx, \.js or \.mjs file/);
    expect(injectRoute).not.toHaveBeenCalled();
    expect(readdirSync(codegen)).toEqual([]);
  });
});

describe("the page made around a screen", () => {
  const files = { runtime: "/dash/src/extensions/runtime" };
  const generated = generateExtension(reports, files);

  it("lays out the page's frame and mounts the screen as one island, styled by the dashboard's own stylesheet alone", () => {
    expect(generated.pages.map((made) => made.astro.text)).toEqual([0, 1].map((index) => `---
import ExtensionLayout from "/dash/src/extensions/runtime/ExtensionLayout.astro";
import ExtensionPage from "./page-${index}.tsx";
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

  it("names the folders the dashboard's stylesheet reads an extension's classes from", () => {
    expect(extensionSources(["/builds", "/kit"])).toBe('@source "/builds";\n@source "/kit";\n');
  });

  it("quotes every path, so a path cannot break out of the generated code", () => {
    const odd = generateExtension({ ...reports, pages: [{ ...page, component: '/x/a"b\\c.tsx' }] }, files);
    expect(odd.pages[0]!.island.text).toContain('import Screen from "/x/a\\"b\\\\c.tsx";');
    expect(extensionSources(['/x/a"b'])).toBe('@source "/x/a\\"b";\n');
  });
});

describe("the browser's list of extensions", () => {
  const descriptor = {
    ...reports,
    passport: { ...passport, permissions: { view: { ...words("See the reports"), de: "Berichte" } }, hosts: ["api.example.com"], secrets: { TOKEN: words("The token") } },
    links: [
      { href: "/ext/sales-reports", label: { ...words("Reports"), de: "Berichte" }, icon: Package, permission: "sales-reports:view" },
      { href: "/ext/sales-reports/month", label: words("Month"), icon: NotebookPen, permission: "orders:read" },
    ],
    panels: [{ place: "order", title: { ...words("Sales"), de: "Verkauf" }, component: "/builds/reports/Sales.tsx", permission: "sales-reports:view" }],
    sources: ["/builds/reports"],
  } as unknown as DashboardExtension;

  it("is data, Lucide icons by name and each panel's code on demand: no descriptor, screen path, source folder or passport field the browser does not show", () => {
    const { text, refusals } = browserList([descriptor, { ...reports, passport: { ...passport, key: "plain", permissions: {} }, links: [] }], lucideIconName);
    expect(refusals).toEqual([]);
    expect(text).toBe(`import { NotebookPen, Package } from "lucide-react";

export default [
  { passport: {"key":"sales-reports","name":"Sales reports","permissions":{"view":{"ar":"See the reports (ar)","en":"See the reports","fr":"See the reports (fr)"}}}, links: [{ href: "/ext/sales-reports", label: {"ar":"Reports (ar)","en":"Reports","fr":"Reports (fr)"}, icon: Package, permission: "sales-reports:view" }, { href: "/ext/sales-reports/month", label: {"ar":"Month (ar)","en":"Month","fr":"Month (fr)"}, icon: NotebookPen, permission: "orders:read" }], panels: [{ place: "order", title: {"ar":"Sales (ar)","en":"Sales","fr":"Sales (fr)"}, permission: "sales-reports:view", load: () => import("/builds/reports/Sales.tsx") }] },
  { passport: {"key":"plain","name":"Sales reports","permissions":{}}, links: [], panels: [] },
];
`);
  });

  it("is the empty list with no extension", () => {
    expect(browserList([], lucideIconName)).toEqual({ text: "export default [\n];\n", refusals: [] });
  });

  it("quotes every value, so a label cannot break out of the generated code", () => {
    const { text } = browserList(withLink({ href: '/ext/x"y', label: { ar: '"', en: "</script>`${x}`", fr: "\\" } }), lucideIconName);
    expect(text).toContain('{ href: "/ext/x\\"y", label: {"ar":"\\"","en":"</script>`${x}`","fr":"\\\\"}, icon: Package,');
  });
});

describe("lucideIconName", () => {
  it("names a Lucide icon, from the dashboard's copy or another one", () => {
    expect(lucideIconName(Package)).toBe("Package");
    expect(lucideIconName(NotebookPen)).toBe("NotebookPen");
    expect(lucideIconName({ $$typeof: Symbol.for("react.forward_ref"), displayName: "Palette" })).toBe("Palette");
  });

  it("refuses anything else", () => {
    for (const icon of [null, undefined, "Package", () => null, { displayName: "MyLogo" }, { displayName: "Icon" }, { displayName: "createLucideIcon" }, { displayName: "Package, x" }, { displayName: "constructor" }, { displayName: "toString" }]) {
      expect(lucideIconName(icon)).toBeNull();
    }
  });
});

describe("the dashboard's stylesheet", () => {
  const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

  it("is one Tailwind build of the dashboard's classes and its extensions', so neither overrides the other's breakpoints", () => {
    expect(source("../styles/dashboard.css")).toBe('@import "./globals.css";\n@import "#extensions.css";\n');
    const layout = source("../layouts/BaseLayout.astro");
    expect(layout).toContain('import "../styles/dashboard.css";');
    expect(layout).not.toContain("globals.css");
  });
});
