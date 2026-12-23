import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui";

export interface Figure {
  value: string;
  change?: ReactNode;
  note?: ReactNode;
  graph?: ReactNode;
}

/** One figure on its coloured tile, inside a `cf-tiles` grid: how it moved, and a small graph of it. A figure of null is still on its way. */
export function FigureTile({ label, help, loading = false, figure }: { label: string; help?: ReactNode; loading?: boolean; figure: Figure | null }) {
  return (
    <article aria-busy={loading} className={`flex min-w-0 flex-col px-4 pb-4 pt-4 transition-opacity sm:pt-[18px] 2xl:px-5 ${loading && figure ? "opacity-60" : ""}`}>
      <h2 className="flex items-start gap-1.5 text-[13px] font-medium leading-snug text-muted-foreground">
        <span className="min-w-0">{label}</span>
        {help && <InfoTip>{help}</InfoTip>}
      </h2>
      {figure === null ? (
        <div className="mt-3 h-[68px] animate-pulse rounded-lg bg-muted" />
      ) : (
        <>
          <p className="mt-1.5 text-[21px] font-semibold leading-[1.15] tabular-nums text-foreground ltr:tracking-[-0.025em] sm:whitespace-nowrap sm:text-[27px]">{figure.value}</p>
          <div className="mt-3 flex flex-1 items-end justify-between gap-2">
            <div className="grid min-w-0 justify-items-start gap-1.5 text-xs leading-4 text-muted-foreground">
              {figure.change}
              {figure.note && <span>{figure.note}</span>}
            </div>
            <div dir="ltr" className="flex h-[46px] shrink-0 items-end max-sm:hidden">
              {figure.graph}
            </div>
          </div>
        </>
      )}
    </article>
  );
}
