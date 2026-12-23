import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useT } from "@/i18n/react";

/** Which way is good for the store; `neither` for what can grow for a good reason or a bad one. */
export type GoodWay = "up" | "down" | "neither";

/** How a number moved against the time before: green when that is good for the store, red when it is not. */
export function Change({ value, good = "up" }: { value: number; good?: GoodWay }) {
  const t = useT("common");
  const frame = "rounded-full bg-[var(--t-pill,var(--muted))] px-2 py-0.5";
  if (value === 0) return <span className={`text-xs text-muted-foreground ${frame}`}>{t("graphs.flat")}</span>;
  const up = value > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const tone = good === "neither" ? "text-foreground" : up === (good === "up") ? "text-[var(--tone-success-text)]" : "text-[var(--tone-critical-text)]";
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${frame} ${tone}`} aria-label={t(up ? "graphs.up" : "graphs.down", { value: Math.abs(value) })}>
      <Icon size={13} aria-hidden="true" />
      {Math.abs(value)}%
    </span>
  );
}

/** What a figure says of the time before: how it moved, and what it was; nothing when there was nothing then. */
export function useAgainst() {
  const t = useT("common");
  return (value: number | null, before: string, good?: GoodWay): { change?: ReactNode; note?: string } => (value === null ? {} : { change: <Change value={value} good={good} />, note: t("graphs.before", { value: before }) });
}
