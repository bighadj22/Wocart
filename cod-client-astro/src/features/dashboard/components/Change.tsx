import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useT } from "@/i18n/react";

/** How a number moved against the time before: green when that is good for the store, red when it is not. */
export function Change({ value, good = "up", pill = false }: { value: number | null; good?: "up" | "down"; pill?: boolean }) {
  const t = useT("dashboard");
  if (value === null) return null;
  const frame = pill ? "rounded-full bg-[var(--t-pill,var(--muted))] px-2 py-0.5" : "";
  if (value === 0) return <span className={`text-xs text-muted-foreground ${frame}`}>{t("performance.flat")}</span>;
  const up = value > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${frame} ${up === (good === "up") ? "text-[var(--tone-success-text)]" : "text-[var(--tone-critical-text)]"}`}
      aria-label={t(up ? "performance.up" : "performance.down", { value: Math.abs(value) })}
    >
      <Icon size={13} aria-hidden="true" />
      {Math.abs(value)}%
    </span>
  );
}
