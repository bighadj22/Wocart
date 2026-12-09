// @vitest-environment node
/**
 * The Free plan's "Built by Wocart" link: on when the platform deployed the
 * store with WOCART_BUILT_BY = "1", off otherwise; a plain followed link in
 * the shopper's language; rendered by the layout on every page, outside any
 * area a merchant arranges, so no editor can remove it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { afterEach, describe, expect, it, vi } from "vitest";
import BuiltByWocart from "@/theme/components/layout/BuiltByWocart.astro";

const source = (relPath: string) => readFileSync(path.resolve(process.cwd(), "src", relPath), "utf8");

async function flagFor(value: string | undefined) {
  vi.resetModules();
  vi.doMock("astro:env/server", () => ({ COD_SERVER_URL: "http://localhost:8787", STORE_API_KEY: "k", WOCART_PREVIEW_KEY: undefined, WOCART_BUILT_BY: value }));
  const { builtByWocart } = await import("@/theme/sdk");
  return builtByWocart();
}

afterEach(() => {
  vi.doUnmock("astro:env/server");
});

describe("the Built by Wocart flag", () => {
  it("is on only for exactly \"1\"", async () => {
    expect(await flagFor("1")).toBe(true);
    for (const value of ["0", "", "true", undefined]) expect(await flagFor(value)).toBe(false);
  });
});

describe("the Built by Wocart link", () => {
  const render = async (locale: string) => (await AstroContainer.create()).renderToString(BuiltByWocart, { props: { locale } });

  it("links to Wocart, followed, in the shopper's language", async () => {
    const cases: Array<[string, string, string]> = [["ar", "صُنع بواسطة Wocart", "ar"], ["fr", "Créé avec Wocart", "fr"], ["en", "Built by Wocart", "en"], ["es", "Built by Wocart", "en"]];
    for (const [locale, label, lang] of cases) {
      const html = await render(locale);
      expect(html).toContain('href="https://wocart.store/"');
      expect(html).toContain(label);
      expect(html).toContain(`lang="${lang}"`);
      expect(html).not.toMatch(/rel="[^"]*nofollow/);
    }
  });

  it("is rendered by the layout on every page, outside the areas and sections a merchant arranges", () => {
    const layout = source("theme/layouts/StoreLayout.astro");
    expect(layout).toContain("{builtByWocart() && <BuiltByWocart locale={locale} />}");
    const line = layout.split("\n").find((l) => l.includes("<BuiltByWocart"))!;
    expect(line.trim().startsWith("{builtByWocart()")).toBe(true);
    expect(source("theme/components/layout/Footer.astro")).not.toContain("BuiltByWocart");
  });
});
