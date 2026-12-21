import type { MouseEvent } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { useT } from "@/i18n/react";
import { PALETTES, THEMES, persistPalette, persistTheme, type Palette, type Theme } from "@/theme/config";
import { usePalette, useTheme } from "@/theme/react";

const SWATCHES: Record<Palette, string[]> = {
  mono: ["#121212", "#ffffff", "#e2e2de", "#a6a6a1"],
  pastel: ["#a9d2f1", "#a7e1ca", "#f1e08f", "#f6b4a3"],
  ocean: ["#173f5f", "#9fcbef", "#9fdce0", "#8fc6d6"],
  sage: ["#234a3a", "#bfe0c4", "#ece2a8", "#e9c9a7"],
  lavender: ["#2a2142", "#cfc4f2", "#f5c9de", "#c3d8f5"],
  sand: ["#3a2c20", "#eed7b0", "#f4c3a0", "#d6d9a8"],
};

const THEME_ICON = { light: Sun, dark: Moon } as const;

/** Light or dark, and the palette, for this device. Each applies at once; the new theme grows from the button. */
export function AppearancePicker({ roomy = false }: { roomy?: boolean }) {
  const tN = useT("navigation");
  const theme = useTheme();
  const palette = usePalette();

  function chooseTheme(next: Theme) {
    return (event: MouseEvent<HTMLButtonElement>) => {
      if (next !== theme) persistTheme(next, event.currentTarget);
    };
  }

  return (
    <div className={roomy ? "space-y-4" : "space-y-2.5"}>
      <div role="group" aria-label={tN("theme.label")} className="grid grid-cols-2 gap-0.5 rounded-full bg-foreground/[0.06] p-[3px]">
        {THEMES.map((value) => {
          const Icon = THEME_ICON[value];
          const on = theme === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={chooseTheme(value)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full text-sm transition-[background-color,color,box-shadow] duration-200 ${roomy ? "h-9" : "h-8"} ${
                on ? "bg-card font-semibold text-foreground shadow-[0_2px_8px_rgb(20_40_56/0.12)]" : "font-medium text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon size={14} aria-hidden="true" />
              {tN(`theme.${value}`)}
            </button>
          );
        })}
      </div>
      <div role="group" aria-label={tN("theme.palette")} className={`grid grid-cols-2 ${roomy ? "gap-2" : "gap-1.5"}`}>
        {PALETTES.map((id) => {
          const on = palette === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => persistPalette(id)}
              className={`flex min-w-0 items-center gap-2 text-start text-sm font-semibold text-foreground transition-[background-color,box-shadow] duration-200 ${roomy ? "rounded-[14px] p-2 pe-3" : "rounded-[12px] p-1.5 pe-2.5"} ${
                on ? "bg-card shadow-[inset_0_0_0_1.5px_var(--foreground)]" : "shadow-[inset_0_0_0_1px_var(--border)] hover:bg-foreground/[0.04]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid shrink-0 grid-cols-2 overflow-hidden shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] ${roomy ? "size-8 rounded-[10px]" : "size-7 rounded-[8px]"}`}
              >
                {SWATCHES[id].map((colour) => (
                  <i key={colour} style={{ background: colour }} />
                ))}
              </span>
              <span className="min-w-0 flex-1 truncate">{tN(`theme.palettes.${id}`)}</span>
              {on && (
                <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
