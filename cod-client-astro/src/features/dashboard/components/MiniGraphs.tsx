import { useId } from "react";

const FEW = 6;

/** The small pictures at the end of a figure. They say nothing the figure does not, so a screen reader skips them. */

/** How a measure went, as a line. */
export function Spark({ values }: { values: number[] }) {
  const id = useId();
  const low = Math.min(...values);
  const spread = Math.max(...values) - low || 1;
  const points = values.map((value, index) => [4 + (index * 76) / Math.max(1, values.length - 1), 34 - ((value - low) / spread) * 28] as const);
  const line = `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
  const [endX, endY] = points[points.length - 1];
  return (
    <svg viewBox="0 0 84 40" aria-hidden="true" className="h-9 w-[76px] overflow-visible">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.26" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L80 40L4 40Z`} fill={`url(#${id})`} />
      <path d={line} pathLength={1} strokeDasharray="1 1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="cf-graph-line" />
      <circle cx={endX} cy={endY} r="3.4" fill="var(--t-bg, var(--card))" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}

/** How a measure went, as bars, the last one solid. */
export function MiniBars({ values }: { values: number[] }) {
  const most = Math.max(1, ...values);
  const wide = values.length <= FEW;
  return (
    <span aria-hidden="true" className={`flex h-[42px] items-stretch ${wide ? "gap-1" : "gap-0.5"}`}>
      {values.map((value, index) => (
        <span key={index} className={`relative overflow-hidden bg-[color-mix(in_srgb,currentColor_12%,transparent)] ${wide ? "w-2.5 rounded-[5px]" : "w-[5px] rounded-[3px]"}`}>
          <span
            className="cf-graph-bar absolute inset-x-0 bottom-0 rounded-[inherit] bg-current"
            style={{ height: `${value === 0 ? 0 : Math.max(8, (value / most) * 100)}%`, opacity: index === values.length - 1 ? 1 : 0.42, ["--i" as string]: index * 3 }}
          />
        </span>
      ))}
    </span>
  );
}

/** A share, as a ring around its number. */
export function MiniRing({ percent }: { percent: number }) {
  return (
    <span aria-hidden="true" className="relative grid size-[48px] place-items-center">
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
        <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="5" />
        {percent > 0 && <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" pathLength={1} strokeDasharray={`${percent / 100} 1`} className="cf-graph-line" />}
      </svg>
      <b className="text-[11px] font-semibold tabular-nums">{percent}%</b>
    </span>
  );
}
