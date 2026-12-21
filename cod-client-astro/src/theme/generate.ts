/**
 * A palette from one colour. The merchant picks their brand colour; this
 * gives the seeds every other palette names (canvas, ink, accent, dock,
 * lights and four tiles, for light and for dark), worked out in OKLCH so a
 * hue keeps its look as it gets lighter or darker, and pushed until each pair
 * the dashboard draws together reads: white on the accent button, the accent
 * as a link, dark ink on every tile, light text on the dock.
 */

export interface LightSeeds {
  bg: string;
  ink: string;
  "tile-ink": string;
  accent: string;
  "accent-ink": string;
  soft: string;
  dock: string;
  "mesh-a": string;
  "mesh-b": string;
  "mesh-c": string;
  "tile-1": string;
  "tile-2": string;
  "tile-3": string;
  "tile-4": string;
}

export interface DarkSeeds {
  bg: string;
  ink: string;
  accent: string;
  dock: string;
  "mesh-a": string;
  "mesh-b": string;
  "mesh-c": string;
}

export interface CustomPalette {
  /** The colour it was made from. */
  base: string;
  light: LightSeeds;
  dark: DarkSeeds;
}

const HEX = /^#[0-9a-f]{6}$/i;
const SEED = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;
const LIGHT_KEYS = ["bg", "ink", "tile-ink", "accent", "accent-ink", "soft", "dock", "mesh-a", "mesh-b", "mesh-c", "tile-1", "tile-2", "tile-3", "tile-4"] as const;
const DARK_KEYS = ["bg", "ink", "accent", "dock", "mesh-a", "mesh-b", "mesh-c"] as const;

type Rgb = [number, number, number];
type Lch = [number, number, number];

export function isHexColour(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function fromLinear(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgbToHex(rgb: Rgb, alpha?: number): string {
  const part = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${rgb.map(part).join("")}${alpha === undefined ? "" : part(alpha)}`;
}

function rgbToOklch([r, g, b]: Rgb): Lch {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(B, A) * 180) / Math.PI;
  return [L, Math.hypot(A, B), hue < 0 ? hue + 360 : hue];
}

function oklchToLinear([L, C, H]: Lch): Rgb {
  const angle = (H * Math.PI) / 180;
  const A = C * Math.cos(angle);
  const B = C * Math.sin(angle);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((channel) => channel >= -0.0005 && channel <= 1.0005);

/** The colour at this lightness and hue, with as much of the chroma asked for as sRGB can show. */
function oklch(L: number, C: number, H: number): Rgb {
  const lightness = Math.min(1, Math.max(0, L));
  let low = 0;
  let high = Math.max(0, C);
  if (inGamut(oklchToLinear([lightness, high, H]))) return oklchToLinear([lightness, high, H]).map(fromLinear) as Rgb;
  for (let step = 0; step < 18; step += 1) {
    const mid = (low + high) / 2;
    if (inGamut(oklchToLinear([lightness, mid, H]))) low = mid;
    else high = mid;
  }
  return oklchToLinear([lightness, low, H]).map(fromLinear) as Rgb;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two opaque colours, 1 to 21. */
export function contrast(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Mixes like CSS `color-mix(in srgb, first share%, second)`. */
export function mix(first: string, share: number, second: string): string {
  const a = hexToRgb(first);
  const b = hexToRgb(second);
  return rgbToHex(a.map((channel, index) => channel * share + b[index]! * (1 - share)) as Rgb);
}

/** The first lightness, stepping from `start` toward `end`, whose colour passes `good`; `end` if none does. */
function reach(start: number, end: number, colour: (L: number) => string, good: (hex: string) => boolean): string {
  const step = start < end ? 0.01 : -0.01;
  for (let L = start; step > 0 ? L <= end : L >= end; L += step) {
    const hex = colour(L);
    if (good(hex)) return hex;
  }
  return colour(end);
}

const WHITE = "#ffffff";
const DOCK_TEXT = "#f6f6f4";
/** The dock's quieter text is its own text at 62%: it must still read. */
const dockReads = (hex: string) => contrast(mix(DOCK_TEXT, 0.62, hex), hex) >= 4.6;

/** The whole palette from one colour. A grey gives a grey palette; anything else keeps its hue. */
export function generatePalette(base: string): CustomPalette {
  if (!isHexColour(base)) throw new Error(`Not a colour: ${base}`);
  const [lightness, chroma, hue] = rgbToOklch(hexToRgb(base));
  const c = chroma < 0.025 ? 0 : Math.min(Math.max(chroma, 0.06), 0.17);
  const at = (L: number, C: number, H = hue) => rgbToHex(oklch(L, C, H));

  const bg = at(0.94, Math.min(c * 0.12, 0.014));
  const ink = at(0.24, Math.min(c * 0.25, 0.04));
  const card = mix(WHITE, 0.86, bg);
  const soft = at(0.925, c * 0.32);
  const accent = reach(Math.min(Math.max(lightness, 0.25), 0.56), 0.2, (L) => at(L, c), (hex) => contrast(WHITE, hex) >= 4.8);
  const accentInk = reach(0.56, 0.15, (L) => at(L, c * 0.9), (hex) => contrast(hex, soft) >= 5 && contrast(hex, card) >= 5);
  const dock = reach(0.42, 0.12, (L) => at(L, Math.min(c * 0.55, 0.08)), dockReads);
  const tileChroma = c === 0 ? 0 : Math.min(Math.max(c * 0.6, 0.05), 0.1);
  const tile = (L: number, offset: number, grey: number) => reach(c === 0 ? grey : L, 0.98, (tileLightness) => at(tileLightness, tileChroma, hue + offset), (hex) => contrast(ink, hex) >= 9);

  const darkBg = at(0.17, Math.min(c * 0.12, 0.016));
  const darkInk = at(0.94, Math.min(c * 0.08, 0.012));
  const darkAccent = reach(0.6, 0.95, (L) => at(L, Math.min(c, 0.14)), (hex) => contrast(hex, darkBg) >= 6);
  const darkDock = reach(0.235, 0.1, (L) => at(L, Math.min(c * 0.3, 0.035)), dockReads);
  const glow = (L: number, C: number, offset: number, alpha: number) => rgbToHex(oklch(L, C, hue + offset), alpha);

  return {
    base: base.toLowerCase(),
    light: {
      bg,
      ink,
      "tile-ink": ink,
      accent,
      "accent-ink": accentInk,
      soft,
      dock,
      "mesh-a": at(0.86, c * 0.45),
      "mesh-b": at(0.87, c * 0.4, hue + 50),
      "mesh-c": at(0.88, c * 0.35, hue - 60),
      "tile-1": tile(0.76, 0, 0.84),
      "tile-2": tile(0.78, 45, 0.9),
      "tile-3": tile(0.82, 100, 0.8),
      "tile-4": tile(0.77, -55, 0.94),
    },
    dark: {
      bg: darkBg,
      ink: darkInk,
      accent: darkAccent,
      dock: darkDock,
      "mesh-a": glow(0.55, c * 0.8, 0, 0.32),
      "mesh-b": glow(0.55, c * 0.7, 50, 0.24),
      "mesh-c": glow(0.6, c * 0.6, -60, 0.15),
    },
  };
}

/** The palette as the stylesheet reads it, or null when anything in it is not a plain colour. */
export function paletteCss(palette: unknown): string | null {
  if (!palette || typeof palette !== "object") return null;
  const { light, dark } = palette as { light?: Record<string, unknown>; dark?: Record<string, unknown> };
  if (!light || !dark) return null;
  const block = (seeds: Record<string, unknown>, keys: readonly string[]) => {
    const lines: string[] = [];
    for (const key of keys) {
      const value = seeds[key];
      if (typeof value !== "string" || !SEED.test(value)) return null;
      lines.push(`--p-${key}:${value}`);
    }
    return lines.join(";");
  };
  const lightCss = block(light, LIGHT_KEYS);
  const darkCss = block(dark, DARK_KEYS);
  if (lightCss === null || darkCss === null) return null;
  return `html[data-palette="custom"]{${lightCss}}html.dark[data-palette="custom"]{${darkCss}}`;
}
