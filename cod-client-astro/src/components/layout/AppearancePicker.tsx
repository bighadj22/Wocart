import { useState, type MouseEvent } from "react";
import { Check, Moon, Plus, Sun } from "lucide-react";
import { useT } from "@/i18n/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PALETTES, SIDEBARS, THEMES, forgetCustomPalette, persistCustomPalette, persistPalette, persistSidebar, persistTheme, type Theme } from "@/theme/config";
import { generatePalette, isHexColour, type CustomPalette } from "@/theme/generate";
import { useCustomPalette, usePalette, useSidebar, useTheme } from "@/theme/react";

const SUGGESTIONS = ["#e4572e", "#f4a261", "#c9a227", "#2a9d8f", "#3a7bd5", "#7b2cbf", "#d63384", "#2b2d42"];

const SWATCHES: Record<(typeof PALETTES)[number], string[]> = {
  mono: ["#121212", "#ffffff", "#e2e2de", "#a6a6a1"],
  pastel: ["#a9d2f1", "#a7e1ca", "#f1e08f", "#f6b4a3"],
  ocean: ["#173f5f", "#9fcbef", "#9fdce0", "#8fc6d6"],
  sage: ["#234a3a", "#bfe0c4", "#ece2a8", "#e9c9a7"],
  lavender: ["#2a2142", "#cfc4f2", "#f5c9de", "#c3d8f5"],
  sand: ["#3a2c20", "#eed7b0", "#f4c3a0", "#d6d9a8"],
};

const THEME_ICON = { light: Sun, dark: Moon } as const;

const SIDEBAR_DOT = {
  dark: "bg-[#161616] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]",
  light: "bg-card shadow-[inset_0_0_0_1px_var(--input)]",
  colour: "bg-primary",
} as const;

/** Dark, light or in the palette's colour. Mono has no colour of its own, so it offers only dark and light. */
function SidebarChoice({ roomy, mono }: { roomy: boolean; mono: boolean }) {
  const tN = useT("navigation");
  const sidebar = useSidebar();
  const shown = mono ? SIDEBARS.filter((value) => value !== "colour") : SIDEBARS;
  const current = mono && sidebar === "colour" ? "dark" : sidebar;

  return (
    <div className="space-y-1.5">
      <p className="px-1 text-xs font-medium text-muted-foreground">{tN("theme.sidebar")}</p>
      <div role="group" aria-label={tN("theme.sidebar")} className={`grid gap-0.5 rounded-full bg-foreground/[0.06] p-[3px] ${shown.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {shown.map((value) => {
          const on = current === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => persistSidebar(value)}
              className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm transition-[background-color,color,box-shadow] duration-200 ${roomy ? "h-9" : "h-8"} ${
                on ? "bg-card font-semibold text-foreground shadow-[0_2px_8px_rgb(20_40_56/0.12)]" : "font-medium text-muted-foreground hover:text-foreground"
              }`}
            >
              <span aria-hidden="true" className={`size-3 shrink-0 rounded-full ${SIDEBAR_DOT[value]}`} />
              <span className="truncate">{tN(`theme.sidebars.${value}`)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Swatch({ colours, roomy }: { colours: string[]; roomy: boolean }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 grid-cols-2 overflow-hidden shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] ${roomy ? "size-8 rounded-[10px]" : "size-7 rounded-[8px]"}`}>
      {colours.map((colour, index) => (
        <i key={`${colour}-${index}`} style={{ background: colour }} />
      ))}
    </span>
  );
}

const customColours = (custom: CustomPalette) => [custom.light.dock, custom.light["tile-1"], custom.light["tile-2"], custom.light.accent];

/**
 * The member's own palette, made from one colour: a colour wheel, its code,
 * and a few to start from. Each change draws the dashboard at once.
 */
function CustomPaletteMaker({ custom }: { custom: CustomPalette | null }) {
  const tN = useT("navigation");
  const [code, setCode] = useState(custom?.base ?? "");
  const shown = isHexColour(code) ? code.toLowerCase() : (custom?.base ?? "#3a7bd5");

  function use(colour: string) {
    setCode(colour);
    if (isHexColour(colour)) persistCustomPalette(generatePalette(colour));
  }

  return (
    <div className="space-y-3 rounded-[18px] bg-foreground/[0.035] p-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{tN("theme.custom_make")}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{tN("theme.custom_hint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative grid size-9 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]" style={{ background: shown }}>
          <span className="sr-only">{tN("theme.custom_colour")}</span>
          <input type="color" value={shown} onChange={(event) => use(event.currentTarget.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
        <div className="w-28 shrink-0">
        <Input
          aria-label={tN("theme.custom_code")}
          value={code}
          placeholder="#3a7bd5"
          maxLength={7}
          spellCheck={false}
          dir="ltr"
          onChange={(event) => use(event.currentTarget.value.trim().replace(/^([0-9a-f])/i, "#$1"))}
          className="font-mono text-sm"
        />
        </div>
        <div role="group" aria-label={tN("theme.custom_try")} className="flex flex-wrap gap-1.5 sm:ms-2">
          {SUGGESTIONS.map((colour) => (
            <button
              key={colour}
              type="button"
              aria-label={colour}
              aria-pressed={custom?.base === colour}
              onClick={() => use(colour)}
              className={`size-6 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)] transition-transform hover:scale-110 ${custom?.base === colour ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : ""}`}
              style={{ background: colour }}
            />
          ))}
        </div>
      </div>
      {custom && (
        <Button type="button" variant="ghost" size="sm" onClick={() => (forgetCustomPalette(), setCode(""))}>
          {tN("theme.custom_remove")}
        </Button>
      )}
    </div>
  );
}

/**
 * Light or dark, the palette and the sidebar, for this device. Each applies at once; the new theme grows from the button.
 * The compact picker links to `makeHref`, the page where the roomy one lets a member make their own palette.
 */
export function AppearancePicker({ roomy = false, makeHref = "/profile?section=appearance" }: { roomy?: boolean; makeHref?: string }) {
  const tN = useT("navigation");
  const theme = useTheme();
  const palette = usePalette();
  const custom = useCustomPalette();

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
              <Swatch colours={SWATCHES[id]} roomy={roomy} />
              <span className="min-w-0 flex-1 truncate">{tN(`theme.palettes.${id}`)}</span>
              {on && (
                <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
        {custom ? (
          <button
            type="button"
            aria-pressed={palette === "custom"}
            onClick={() => persistPalette("custom")}
            className={`col-span-2 flex min-w-0 items-center gap-2 text-start text-sm font-semibold text-foreground transition-[background-color,box-shadow] duration-200 ${roomy ? "rounded-[14px] p-2 pe-3" : "rounded-[12px] p-1.5 pe-2.5"} ${
              palette === "custom" ? "bg-card shadow-[inset_0_0_0_1.5px_var(--foreground)]" : "shadow-[inset_0_0_0_1px_var(--border)] hover:bg-foreground/[0.04]"
            }`}
          >
            <Swatch colours={customColours(custom)} roomy={roomy} />
            <span className="min-w-0 flex-1 truncate">{tN("theme.palettes.custom")}</span>
            {palette === "custom" && (
              <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </button>
        ) : (
          !roomy && (
            <a
              href={makeHref}
              className="col-span-2 flex min-w-0 items-center gap-2 rounded-[12px] p-1.5 pe-2.5 text-sm font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--border)] [border-style:dashed] hover:bg-foreground/[0.04]"
            >
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-foreground/[0.06]">
                <Plus size={14} />
              </span>
              <span className="min-w-0 flex-1 truncate">{tN("theme.custom_make")}</span>
            </a>
          )
        )}
      </div>
      <SidebarChoice roomy={roomy} mono={palette === "mono"} />
      {roomy && <CustomPaletteMaker custom={custom} />}
    </div>
  );
}
