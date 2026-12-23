import { BarChart3 } from "lucide-react";
import { Card, EmptyState, LinkButton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { StageBadge } from "@/features/orders/components/StageBadge";
import { formatMoney, orderTotal } from "@/features/orders/model";
import type { OrderListItem } from "@/features/orders/types";

/** The last orders placed. */
export function RecentOrdersCard({ orders, mayCreate }: { orders: OrderListItem[]; mayCreate: boolean }) {
  const t = useT("dashboard");
  const locale = useLocale();
  return (
    <Card
      flush
      className="h-full overflow-hidden"
      title={t("recent_orders.title")}
      action={
        <LinkButton href="/orders" variant="ghost" size="sm" className="text-link">
          {t("recent_orders.view_all")}
        </LinkButton>
      }
    >
      {orders.length === 0 ? (
        <EmptyState
          compact
          icon={<BarChart3 />}
          title={t("recent_orders.empty")}
          action={mayCreate ? <LinkButton href="/orders/new">{t("recent_orders.new_order")}</LinkButton> : undefined}
        />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {orders.map((order) => (
            <li key={order.id}>
              <a href={`/orders/${order.id}`} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-subtle">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{order.orderNumber}</span>
                  <span className="block truncate text-xs text-muted-foreground">{order.customerName}</span>
                </span>
                <span className="hidden sm:block">
                  <StageBadge stage={order.stage} needsAttention={order.needsAttention} calls={order.unansweredCalls} />
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 sm:w-24">
                  <span className="text-sm tabular-nums text-foreground">{formatMoney(orderTotal(order), locale)}</span>
                  <span className="sm:hidden">
                    <StageBadge stage={order.stage} needsAttention={order.needsAttention} calls={order.unansweredCalls} />
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
