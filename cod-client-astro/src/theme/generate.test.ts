import { describe, expect, it } from "vitest";
import { contrast, generatePalette, mix, paletteCss } from "./generate";

const WHITE = "#ffffff";
const DOCK_TEXT = "#f6f6f4";

function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const BASES = [
  ...Array.from({ length: 36 }, (_, i) => i * 10).flatMap((hue) => [0.25, 0.6, 1].flatMap((s) => [0.2, 0.45, 0.7, 0.92].map((l) => hslHex(hue, s, l)))),
  "#000000",
  "#ffffff",
  "#808080",
  "#ffff00",
  "#00ffff",
  "#ff00ff",
];

describe("a palette made from one colour", () => {
  it.each(BASES)("reads on every pair the dashboard draws together, from %s", (base) => {
    const { light, dark } = generatePalette(base);
    const card = mix(WHITE, 0.86, light.bg);
    expect(contrast(WHITE, light.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light["accent-ink"], light.soft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light["accent-ink"], card)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light.ink, light.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(light.ink, card)).toBeGreaterThanOrEqual(7);
    for (const tile of [light["tile-1"], light["tile-2"], light["tile-3"], light["tile-4"]]) {
      expect(contrast(light["tile-ink"], tile)).toBeGreaterThanOrEqual(9);
    }
    expect(contrast(DOCK_TEXT, light.dock)).toBeGreaterThanOrEqual(7);
    expect(contrast(mix(DOCK_TEXT, 0.62, light.dock), light.dock)).toBeGreaterThanOrEqual(4.5);

    const darkCard = mix(WHITE, 0.05, dark.bg);
    expect(contrast(dark.accent, dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.accent, darkCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ink, dark.bg)).toBeGreaterThanOrEqual(12);
    expect(contrast(DOCK_TEXT, dark.dock)).toBeGreaterThanOrEqual(13);
    expect(contrast(mix(DOCK_TEXT, 0.62, dark.dock), dark.dock)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the colour's hue", () => {
    const red = generatePalette("#d23c3c").light.accent;
    const green = generatePalette("#2f9e5a").light.accent;
    const channel = (hex: string, index: number) => Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
    expect(channel(red, 0)).toBeGreaterThan(channel(red, 2));
    expect(channel(green, 1)).toBeGreaterThan(channel(green, 0));
  });

  it("keeps a dark colour dark, so black stays black", () => {
    expect(contrast(generatePalette("#111111").light.accent, "#000000")).toBeLessThan(1.6);
    expect(contrast(generatePalette("#2a1050").light.accent, "#2a1050")).toBeLessThan(1.6);
  });

  it("gives a grey four tiles of their own", () => {
    const { light } = generatePalette("#777777");
    expect(new Set([light["tile-1"], light["tile-2"], light["tile-3"], light["tile-4"]]).size).toBe(4);
  });

  it("gives a grey palette for a grey", () => {
    const { light } = generatePalette("#777777");
    for (const hex of Object.values(light)) {
      const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
      expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThanOrEqual(2);
    }
  });

  it("gives the same palette for the same colour, whatever its case", () => {
    expect(generatePalette("#3A7BD5")).toEqual(generatePalette("#3a7bd5"));
  });

  it("refuses what is not a colour", () => {
    expect(() => generatePalette("blue")).toThrow();
    expect(() => generatePalette("#12345")).toThrow();
  });
});

describe("the palette as the stylesheet reads it", () => {
  it("names every seed for light and for dark", () => {
    const css = paletteCss(generatePalette("#3a7bd5"))!;
    expect(css).toMatch(/^html\[data-palette="custom"\]\{--p-bg:#[0-9a-f]{6};/);
    expect(css).toContain('html.dark[data-palette="custom"]{--p-bg:');
    expect(css.match(/--p-/g)).toHaveLength(14 + 7);
  });

  it("refuses anything that is not a plain colour, so nothing else reaches the stylesheet", () => {
    const palette = generatePalette("#3a7bd5");
    expect(paletteCss({ ...palette, light: { ...palette.light, accent: "red;}body{display:none" } })).toBeNull();
    expect(paletteCss({ ...palette, dark: { ...palette.dark, ink: "url(x)" } })).toBeNull();
    const { tile1: _gone, ...rest } = { tile1: 0, ...palette.light };
    expect(paletteCss({ ...palette, light: { ...rest, "tile-1": undefined } })).toBeNull();
    expect(paletteCss(null)).toBeNull();
    expect(paletteCss("x")).toBeNull();
  });
});
