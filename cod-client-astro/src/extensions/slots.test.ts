import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Package } from "lucide-react";
import { LOCALES } from "@/i18n/config";
import { EXTENSION_LANGUAGES, defineExtension } from "../../../cod-shared/extensions/passport";
import { EXTENSIONS } from "./index";
import { extensionsIntegration } from "./integration";
import { checkDashboardExtensions, type DashboardExtension, type ExtensionLink } from "./slots";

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
  pages: [{ pattern: "/ext/sales-reports", entrypoint: "/builds/reports/Reports.astro" }, { pattern: "/ext/sales-reports/[month]", entrypoint: "/builds/reports/Month.astro" }],
  links: [{ href: "/ext/sales-reports", label: words("Reports"), icon: Package, permission: "sales-reports:view" }],
};
const withPage = (page: { pattern: string; entrypoint: string }) => [{ ...reports, pages: [page] }];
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

  it.each([["/orders"], ["/ext/sales"], ["/ext/sales-reports-old"], ["/ext/other/sales-reports"]])("refuses a page at %s, outside /ext/<key>", (pattern) => {
    expect(checkDashboardExtensions(withPage({ pattern, entrypoint: "/x/Page.astro" }))).toEqual([`Extension "sales-reports", page ${pattern}: it must be /ext/sales-reports or under it`]);
  });

  it("refuses a page that is not an .astro file", () => {
    expect(checkDashboardExtensions(withPage({ pattern: "/ext/sales-reports", entrypoint: "/x/Page.tsx" }))).toEqual(['Extension "sales-reports", page /ext/sales-reports: its entrypoint must be an .astro file']);
  });

  it("refuses a link outside /ext/<key>", () => {
    expect(checkDashboardExtensions(withLink({ href: "/settings" }))).toEqual(['Extension "sales-reports", link /settings: it must point to /ext/sales-reports or under it']);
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
  const workspace = fileURLToPath(new URL("../", dashboard)).replace(/\/$/, "");
  const setup = (extensions: readonly DashboardExtension[], module = "/builds/extensions.ts") => {
    const injectRoute = vi.fn();
    const updateConfig = vi.fn();
    const hook = extensionsIntegration(extensions, module).hooks["astro:config:setup"]!;
    const run = () => (hook as (options: unknown) => void)({ config: { root: dashboard }, injectRoute, updateConfig });
    return { injectRoute, updateConfig, run };
  };
  const outside = mkdtempSync(join(tmpdir(), "wocart-extensions-"));
  afterAll(() => rmSync(outside, { recursive: true, force: true }));

  it("adds no page with no extension, and reads the open-source list", () => {
    const { injectRoute, updateConfig, run } = setup([], "/repo/cod-client-astro/src/extensions/none.ts");
    run();
    expect(injectRoute).not.toHaveBeenCalled();
    expect(updateConfig).toHaveBeenCalledWith({ vite: { resolve: { alias: { "#extensions": "/repo/cod-client-astro/src/extensions/none.ts" } } } });
  });

  it("injects each page, prerendered like every dashboard page, and points #extensions at the build's list", () => {
    const { injectRoute, updateConfig, run } = setup([reports], "/builds/extensions.ts");
    run();
    expect(injectRoute.mock.calls.map(([route]) => route)).toEqual([
      { pattern: "/ext/sales-reports", entrypoint: "/builds/reports/Reports.astro", prerender: true },
      { pattern: "/ext/sales-reports/[month]", entrypoint: "/builds/reports/Month.astro", prerender: true },
    ]);
    expect(updateConfig).toHaveBeenCalledWith(expect.objectContaining({ vite: expect.objectContaining({ resolve: { alias: { "#extensions": "/builds/extensions.ts" } } }) }));
  });

  it("lets the dev server read each extension's project beside the dashboard's own", () => {
    const repo = join(outside, "cloud");
    const pagesDir = join(repo, "studio", "src", "pages");
    mkdirSync(pagesDir, { recursive: true });
    writeFileSync(join(repo, "package.json"), JSON.stringify({ workspaces: ["studio"] }));
    const build = join(outside, "build");
    const loose = join(outside, "loose");
    mkdirSync(build);
    mkdirSync(loose);
    const pages = [
      { pattern: "/ext/sales-reports", entrypoint: join(pagesDir, "Studio.astro") },
      { pattern: "/ext/sales-reports/settings", entrypoint: join(pagesDir, "Settings.astro") },
      { pattern: "/ext/sales-reports/[month]", entrypoint: join(loose, "Month.astro") },
    ];
    const { updateConfig, run } = setup([{ ...reports, pages }], join(build, "dashboard-extensions.ts"));
    run();
    expect(updateConfig.mock.calls[0]![0].vite.server.fs.allow).toEqual([workspace, build, repo, loose]);
  });

  it("fails with every refusal, and injects nothing", () => {
    const { injectRoute, run } = setup([{ ...reports, pages: [{ pattern: "/orders", entrypoint: "/x/Page.tsx" }] }]);
    expect(run).toThrow(/extensions were refused:\n- .*page \/orders: it must be.*\n- .*its entrypoint must be an \.astro file/);
    expect(injectRoute).not.toHaveBeenCalled();
  });
});
