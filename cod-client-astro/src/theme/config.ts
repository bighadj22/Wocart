export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "light";

/** The colours the dashboard is drawn in. Mono, black and white, is the default; status colours keep their meaning in every palette. */
export const PALETTES = ["mono", "pastel", "ocean", "sage", "lavender", "sand"] as const;
export type Palette = (typeof PALETTES)[number];
export const DEFAULT_PALETTE: Palette = "mono";

const STORAGE_KEY = "theme";
const PALETTE_KEY = "palette";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

function isPalette(value: string | null): value is Palette {
  return (PALETTES as readonly (string | null)[]).includes(value);
}

export function detectTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return isTheme(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function detectPalette(): Palette {
  if (typeof window === "undefined") return DEFAULT_PALETTE;
  try {
    const saved = window.localStorage.getItem(PALETTE_KEY);
    return isPalette(saved) ? saved : DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
}

export function applyPalette(palette: Palette): void {
  const { dataset } = document.documentElement;
  if (palette === DEFAULT_PALETTE) delete dataset.palette;
  else dataset.palette = palette;
}

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> };
};

/** Paints the new theme as a circle growing from `from`, where the browser can and motion is welcome. */
function revealFrom(from: Element | null | undefined, update: () => void): void {
  const doc = document as TransitionDocument;
  const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!from || !doc.startViewTransition || still) {
    update();
    return;
  }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const end = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.classList.add("cf-theme-switch");
  const transition = doc.startViewTransition(update);
  transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 620, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => undefined);
  transition.finished.finally(() => root.classList.remove("cf-theme-switch")).catch(() => undefined);
}

export function persistTheme(theme: Theme, from?: Element | null): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
  }
  revealFrom(from, () => {
    applyTheme(theme);
    window.dispatchEvent(new CustomEvent("codflow:theme", { detail: theme }));
  });
}

export function persistPalette(palette: Palette): void {
  try {
    window.localStorage.setItem(PALETTE_KEY, palette);
  } catch {
  }
  applyPalette(palette);
  window.dispatchEvent(new CustomEvent("codflow:palette", { detail: palette }));
}
