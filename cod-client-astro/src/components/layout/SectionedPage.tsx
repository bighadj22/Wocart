import { useEffect, useRef, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface PageSection<Id extends string> {
  id: Id;
  icon: LucideIcon;
  label: string;
}

/** As many sections as a phone shows side by side; more of them scroll. */
const ROW_MAX = 4;

/**
 * A page in sections, one shown at a time: their menu is beside it on a
 * computer and above it on a phone. Settings and the profile share it.
 */
export function SectionedPage<Id extends string>({ label, sections, active, onOpen, children }: {
  label: string;
  sections: ReadonlyArray<PageSection<Id>>;
  active: Id;
  onOpen: (id: Id) => void;
  children: ReactNode;
}) {
  const row = sections.length <= ROW_MAX;
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!row) strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active, row]);

  const button = ({ id, icon: Icon, label }: PageSection<Id>, look: string, on: string, off: string) => (
    <button key={id} type="button" onClick={() => onOpen(id)} aria-current={active === id ? "page" : undefined} className={`${look} ${active === id ? on : off}`}>
      <Icon size={16} className="shrink-0" aria-hidden="true" />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );

  return (
    <div className="gap-6 max-md:space-y-4 md:flex md:items-start">
      <nav ref={strip} aria-label={label} className={`md:hidden ${row ? "flex gap-1 rounded-xl bg-card p-1.5 shadow-card" : "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"}`}>
        {sections.map((section) =>
          row
            ? button(section, "flex min-w-0 flex-auto flex-col items-center gap-1.5 rounded-[14px] px-1 py-2.5 text-xs font-semibold transition-colors max-[360px]:px-0.5 max-[360px]:text-[11px]", "bg-primary text-primary-foreground", "text-muted-foreground active:bg-muted")
            : button(section, "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition-colors", "bg-primary text-primary-foreground shadow-sm", "bg-muted text-muted-foreground hover:bg-muted/70"),
        )}
      </nav>
      <nav aria-label={label} className="sticky top-6 w-[220px] shrink-0 space-y-1 rounded-xl bg-card p-2 shadow-card max-md:hidden">
        {sections.map((section) =>
          button(section, "flex w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-start text-sm transition-colors", "bg-primary font-semibold text-primary-foreground", "font-medium text-muted-foreground hover:bg-muted hover:text-foreground"),
        )}
      </nav>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
