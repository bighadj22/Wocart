import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export interface MeterLineProps {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Said quietly before the value. */
  aside?: string;
  /** How much of the longest line's length it takes, out of 1. */
  part: number;
  /** Under the meter: what needs saying at its start, and the share at its end. */
  warning?: ReactNode;
  share?: string | null;
  /** Its place in the list, for the order they grow in. */
  index: number;
  href?: string | null;
}

/** One amount of a list, measured against the largest: its icon, its name, its value and a striped meter; a link when a page shows what it is made of. */
export function MeterLine({ icon: Icon, label, value, aside, part, warning, share, index, href }: MeterLineProps) {
  const line = (
    <>
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground">
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-foreground">{label}</span>
          <span className="flex shrink-0 items-baseline gap-2 text-sm font-semibold tabular-nums text-foreground">
            {aside && <span className="text-xs font-normal text-muted-foreground">{aside}</span>}
            <span>{value}</span>
          </span>
        </span>
        <span aria-hidden="true" className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-muted">
          {part > 0 && <span className="cf-hatch block h-full min-w-2.5 origin-left animate-[cf-grow_700ms_var(--ease-out-quint)_backwards] rounded-full rtl:origin-right" style={{ width: `${part * 100}%`, animationDelay: `${index * 70}ms` }} />}
        </span>
        {(warning || share) && (
          <span className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs">
            <span className="text-[var(--tone-warning-text)]">{warning}</span>
            {share && <span className="tabular-nums text-muted-foreground">{share}</span>}
          </span>
        )}
      </span>
      {href ? <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground rtl:rotate-180" /> : href === null && <span aria-hidden="true" className="w-4 shrink-0" />}
    </>
  );
  const look = "flex items-start gap-3 rounded-2xl px-2 py-2.5 [&>svg]:mt-2.5";
  return <li>{href ? <a href={href} className={`${look} transition-colors hover:bg-subtle`}>{line}</a> : <div className={look}>{line}</div>}</li>;
}
