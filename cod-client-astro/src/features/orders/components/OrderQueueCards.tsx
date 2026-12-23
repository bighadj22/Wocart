import { useRef } from "react";
import { AlarmClock, AlertTriangle, Archive, Inbox, type LucideIcon } from "lucide-react";
import { useLocale, useT } from "@/i18n/react";
import { useChosenInSight } from "@/lib/use-chosen-in-sight";
import { ORDER_QUEUES, stageClass, type OrderView } from "@/features/orders/model";
import type { OrderStage } from "@/features/orders/types";
import { STAGE_ICON } from "@/features/orders/components/StageBadge";

const QUIET = "bg-foreground/[0.06] text-muted-foreground";
const URGENT = "bg-[var(--tone-critical-bg)] text-[var(--tone-critical-text)]";

/** Each queue wears the icon and colour of the stage it is known by. */
const QUEUE_STAGE: Partial<Record<OrderView, OrderStage>> = {
  to_confirm: "new",
  to_prepare: "preparing",
  to_ship: "ready_to_ship",
  on_the_way: "in_transit",
  delivered: "delivered",
  returns: "returned",
  cancelled: "cancelled",
};
const QUEUE_ICON: Partial<Record<OrderView, LucideIcon>> = { all: Inbox, callbacks: AlarmClock, archived: Archive, attention: AlertTriangle };

function look(view: OrderView, urgent: boolean): { Icon: LucideIcon; tone: string } {
  const stage = QUEUE_STAGE[view];
  return stage ? { Icon: STAGE_ICON[stage], tone: stageClass(stage) } : { Icon: QUEUE_ICON[view]!, tone: urgent ? URGENT : QUIET };
}

/**
 * The steps of the day as small cards above the list: how many orders each
 * holds, the open one filled. The customers to call back, the orders whose
 * delivery needs the merchant and, on a phone, the archived ones come after,
 * only when there are some.
 */
export function OrderQueueCards({ view, counts, callbacksDue, onChoose }: { view: OrderView; counts: Record<OrderView, number> | null; callbacksDue: number; onChoose: (view: OrderView) => void }) {
  const t = useT("orders");
  const locale = useLocale();
  const strip = useRef<HTMLDivElement>(null);
  useChosenInSight(strip, '[aria-selected="true"]', view);
  const extra = (["callbacks", "attention", "archived"] as const).filter((key) => view === key || (counts?.[key] ?? 0) > 0);

  return (
    <div ref={strip} role="tablist" aria-label={t("queues.label")} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:-mx-8 sm:px-8 lg:-mx-1 lg:px-1">
      {(["all", ...ORDER_QUEUES.map((queue) => queue.key), ...extra] as OrderView[]).map((key) => {
        const open = view === key;
        const count = counts?.[key];
        const due = key === "callbacks" ? callbacksDue : 0;
        const { Icon, tone } = look(key, key === "attention" || due > 0);
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={open}
            onClick={() => onChoose(key)}
            className={`flex min-w-max flex-1 flex-col gap-2.5 rounded-2xl p-3 text-start transition-[background-color,box-shadow] duration-150 ${key === "archived" ? "lg:hidden" : ""} ${
              open ? "cf-on-primary shadow-card" : "bg-card shadow-card hover:bg-subtle"
            }`}
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className={`grid size-7 shrink-0 place-items-center rounded-full ${tone}`}>
                <Icon size={14} aria-hidden="true" />
              </span>
              {due > 0 && <span className={`me-auto rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${URGENT}`}>{t("queues.callbacks_due", { count: due })}</span>}
              <span className={`text-lg font-semibold leading-none tabular-nums ${count === 0 ? "text-muted-foreground/60" : "text-foreground"}`}>{count === undefined ? "–" : count.toLocaleString(locale)}</span>
            </span>
            <span className="min-w-20 lg:min-w-16 whitespace-nowrap text-[13px] font-medium leading-tight text-muted-foreground">{t(`queues.${key}`)}</span>
          </button>
        );
      })}
    </div>
  );
}
