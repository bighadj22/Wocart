import { BarChart3 } from "lucide-react";
import { Card, EmptyState } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { queueBreakdown, stageCount } from "@/features/dashboard/model";
import type { OrderStageCounts } from "@/features/orders/types";

/** Every order by the step it is at, and how its deliveries end. */
export function QueuesCard({ counts, deliveryHref }: { counts: OrderStageCounts; deliveryHref?: string }) {
  const t = useT("dashboard");
  const ordersT = useT("orders");
  const locale = useLocale();
  const queues = queueBreakdown(counts);
  const total = queues.reduce((sum, { count }) => sum + count, 0);
  return (
    <Card title={t("queues.title")} subtitle={t("queues.total", { count: total })}>
      {total === 0 ? (
        <EmptyState compact icon={<BarChart3 />} title={t("recent_orders.empty")} />
      ) : (
        <>
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={t("queues.subtitle")}>
            {queues.filter(({ count }) => count > 0).map(({ key, count }) => (
              <span
                key={key}
                className="h-full origin-left animate-[cf-grow_600ms_var(--ease-out-quint)_both] first:rounded-s-full last:rounded-e-full rtl:origin-right"
                style={{ flexGrow: count, flexBasis: 0, minWidth: 4, backgroundColor: `var(--chart-${key})` }}
              />
            ))}
          </div>
          <ul className="-mx-2 mt-4 space-y-px">
            {queues.map(({ key, count, share }) => (
              <li key={key}>
                <a href={`/orders?view=${key}`} className="flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm transition-colors hover:bg-subtle">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `var(--chart-${key})` }} />
                  <span className={`min-w-0 flex-1 truncate ${count > 0 ? "text-foreground" : "text-muted-foreground"}`}>{ordersT(`queues.${key}`)}</span>
                  <span className="w-10 text-end text-xs tabular-nums text-muted-foreground">{share}%</span>
                  <span className={`w-12 text-end tabular-nums ${count > 0 ? "font-medium text-foreground" : "text-muted-foreground"}`}>{count.toLocaleString(locale)}</span>
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
            {deliveryHref ? (
              <a href={deliveryHref} className="text-sm text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-current">
                {t("stats.delivery_success")}
              </a>
            ) : (
              <span className="text-sm text-muted-foreground">{t("stats.delivery_success")}</span>
            )}
            <span className="text-end">
              <span className="block text-sm font-medium tabular-nums text-foreground">{counts.deliveryRate === null ? "—" : `${counts.deliveryRate}%`}</span>
              <span className="block text-xs text-muted-foreground">
                {t("stats.delivered_count", { count: stageCount(counts, "delivered") })} · {t("stats.returned_count", { count: stageCount(counts, "returned") })}
              </span>
            </span>
          </div>
        </>
      )}
    </Card>
  );
}
