import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { Card, EmptyState } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { queueBreakdown, ringOf } from "@/features/dashboard/model";
import type { OrderStageCounts } from "@/features/orders/types";
import type { QueueKey } from "@/features/orders/model";

const GAP = 0.007;

/** Every order by the step it is at, as a ring; each step leads to its list. */
export function QueuesCard({ counts }: { counts: OrderStageCounts }) {
  const t = useT("dashboard");
  const ordersT = useT("orders");
  const locale = useLocale();
  const [read, setRead] = useState<QueueKey | null>(null);
  const queues = queueBreakdown(counts);
  const total = queues.reduce((sum, { count }) => sum + count, 0);
  const parts = ringOf(queues.map(({ count }) => count));
  const filled = queues.filter(({ count }) => count > 0).length;
  const chosen = queues.find(({ key }) => key === read);
  return (
    <Card title={t("queues.title")} help={t("queues.subtitle")} className="h-full">
      {total === 0 ? (
        <EmptyState compact icon={<BarChart3 />} title={t("recent_orders.empty")} />
      ) : (
        <div className="grid items-center gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,168px)_minmax(0,1fr)]">
          <div className="relative mx-auto grid w-full max-w-[176px] place-items-center">
            <svg viewBox="0 0 120 120" aria-hidden="true" className="w-full -rotate-90 rtl:-scale-y-100">
              {queues.map(({ key, count }, index) => {
                if (count === 0) return null;
                const before = parts.slice(0, index).reduce((sum, part) => sum + part, 0);
                const long = filled === 1 ? 1 : Math.max(0.004, parts[index] - GAP);
                return (
                  <circle
                    key={key}
                    cx="60"
                    cy="60"
                    r="49"
                    fill="none"
                    pathLength={1}
                    stroke={`var(--chart-${key})`}
                    strokeWidth={read === key ? 17 : 14}
                    strokeDasharray={`${long} 1`}
                    strokeDashoffset={-before}
                    onPointerEnter={() => setRead(key)}
                    onPointerLeave={() => setRead(null)}
                    className={`cf-graph-line transition-[stroke-width,opacity] duration-200 ${read && read !== key ? "opacity-35" : ""}`}
                  />
                );
              })}
            </svg>
            <p className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-1 px-9 text-center">
              <span className="text-[28px] font-semibold leading-none tabular-nums text-foreground ltr:tracking-[-0.03em]">{chosen ? `${chosen.share}%` : total.toLocaleString(locale)}</span>
              <span className="text-[11px] leading-tight text-muted-foreground">{chosen ? ordersT(`queues.${chosen.key}`) : t("performance.orders")}</span>
            </p>
          </div>
          <ul className="-mx-2 min-w-0 space-y-px" onPointerLeave={() => setRead(null)}>
            {queues.map(({ key, count, share }) => (
              <li key={key}>
                <a
                  href={`/orders?view=${key}`}
                  onPointerEnter={() => setRead(count > 0 ? key : null)}
                  onFocus={() => setRead(count > 0 ? key : null)}
                  onBlur={() => setRead(null)}
                  className="flex h-10 items-center gap-2.5 rounded-full px-2.5 text-sm transition-colors hover:bg-subtle"
                >
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: `var(--chart-${key})` }} />
                  <span className={`min-w-0 flex-1 truncate ${count > 0 ? "text-foreground" : "text-muted-foreground"}`}>{ordersT(`queues.${key}`)}</span>
                  <span className={`text-end tabular-nums ${count > 0 ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{count.toLocaleString(locale)}</span>
                  <span className="w-9 text-end text-xs tabular-nums text-muted-foreground">{share}%</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
