import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeTheme, guidanceGaps, themeGuide, themeManifest } from "@wocart/theme";
import { matchStorefrontPath } from "@wocart/storefront";
import { theme00 } from "../../theme";
import { LINK_AI } from "../../catalog/shared";

const manifest = themeManifest(theme00);
const catalogDir = join(__dirname, "../../catalog");

function catalogSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? catalogSources(join(dir, entry.name)) : entry.name.endsWith(".ts") ? [readFileSync(join(dir, entry.name), "utf8")] : [],
  );
}

describe("Theme-00 is clear to AI agents", () => {
  it("gives its about and a purpose for every section and block", () => {
    expect(guidanceGaps(manifest)).toEqual([]);
  });

  it("names only store paths that exist in its link guidance", () => {
    const paths = LINK_AI.instructions.match(/\/[a-z-]+(?:\/<[a-z]+>)?/g) ?? [];
    expect(paths.length).toBeGreaterThan(5);
    for (const path of paths) expect(matchStorefrontPath(path.replace(/<([a-z]+)>/, "$1")), path).not.toBeNull();
  });

  it("names only home-page anchors a section really carries", () => {
    const anchors = (LINK_AI.instructions.match(/#[a-z-]+/g) ?? []).map((anchor) => anchor.slice(1));
    const declared = new Set(catalogSources(catalogDir).flatMap((source) => [...source.matchAll(/anchor: "([a-z-]+)"/g)].map((match) => match[1])));
    expect(anchors.length).toBeGreaterThan(0);
    for (const anchor of anchors) expect(declared.has(anchor), anchor).toBe(true);
  });

  it("names only color schemes the theme ships", () => {
    const schemeField = themeGuide(manifest).sections.find((section) => section.type === "hero")!.fields.find((field) => field.key === "scheme")!;
    const named = schemeField.instructions!.match(/scheme-\d/g) ?? [];
    const colors = themeGuide(manifest).settings.find((group) => group.group === "colors")!;
    expect(colors.fields.map((field) => field.key)).toContain("colorSchemes");
    expect(named).toEqual(["scheme-1", "scheme-2", "scheme-3", "scheme-4", "scheme-5"]);
  });

  it("lets a countdown run only to an offer's confirmed end, and names fields the countdown has", () => {
    const guide = themeGuide(manifest);
    const countdowns = guide.sections.filter((entry) => entry.type.endsWith("countdown"));
    expect(countdowns.map((entry) => entry.type).sort()).toEqual(["offer-countdown", "product-countdown"]);
    for (const countdown of countdowns) {
      expect(countdown.instructions, countdown.type).toMatch(/merchant confirmed really ends/);
      expect(countdown.instructions, countdown.type).toMatch(/hide it/);
      for (const key of countdown.instructions!.match(/\b(?:countdown|endsOn|endsAt)\b/g) ?? []) {
        expect(countdown.fields.map((field) => field.key), `${countdown.type} ${key}`).toContain(key);
      }
    }
  });

  it("gives the scheme and spacing notes every section shares once", () => {
    const text = describeTheme(manifest);
    expect(text.match(/A color scheme's id/g)).toHaveLength(1);
    expect(text.match(/Room above and below the section/g)).toHaveLength(1);
    expect((text.match(/see Shared field notes/g) ?? []).length).toBeGreaterThan(20);
  });

  it("keeps the guide an agent reads first short enough for a small model", () => {
    expect(describeTheme(manifest).length).toBeLessThan(40_000);
  });
});
