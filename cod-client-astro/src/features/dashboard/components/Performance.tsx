import { useState } from "react";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { summarizeActivity, type OrderActivity } from "@/features/dashboard/model";
import { Change } from "@/features/dashboard/components/Change";
import { TrendChart } from "@/features/dashboard/components/TrendChart";

type Metric = "orderValue" | "orders";

/** The orders placed over the window: their value or their number, day by day. */
export function Performance({ activity }: { activity: OrderActivity }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const [metric, setMetric] = useState<Metric>("orderValue");
  const summary = summarizeActivity(activity);
  const tag = locale === "ar" ? "ar-DZ" : `${locale}-DZ`;
  const compact = new Intl.NumberFormat(tag, { notation: "compact", maximumFractionDigits: 1 });
  const formatDay = (date: string, style: "short" | "long") =>
    new Intl.DateTimeFormat(tag, style === "short" ? { day: "numeric", month: "short", timeZone: "UTC" } : { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const cells: { key: Metric | "average"; label: string; value: string; change: number | null }[] = [
    { key: "orderValue", label: t("performance.order_value"), value: formatMoney(summary.orderValue, locale), change: summary.change.orderValue },
    { key: "orders", label: t("performance.orders"), value: summary.orders.toLocaleString(tag), change: summary.change.orders },
    { key: "average", label: t("performance.average"), value: summary.average === null ? "—" : formatMoney(summary.average, locale), change: summary.change.average },
  ];
  const label = metric === "orderValue" ? t("performance.order_value") : t("performance.orders");

  return (
    <section className="overflow-hidden rounded-xl bg-card shadow-card">
      <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3">
        {cells.map((cell) => {
          const selectable = cell.key !== "average";
          const selected = cell.key === metric;
          const body = (
            <>
              <span className={`text-sm ${selected ? "text-foreground" : "text-muted-foreground"}`}>{cell.label}</span>
              <span className="mt-2 block truncate text-xl font-semibold leading-tight tabular-nums text-foreground ltr:tracking-[-0.02em] sm:text-[28px]">{cell.value}</span>
              {cell.change !== null && (
                <span className="mt-1 block">
                  <Change value={cell.change} />
                </span>
              )}
            </>
          );
          return selectable ? (
            <button
              key={cell.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setMetric(cell.key as Metric)}
              className={`relative min-w-0 rounded-[16px] px-4 py-4 text-start transition-colors focus-visible:z-10 ${selected ? "cf-ink" : "bg-muted hover:bg-secondary"}`}
            >
              {body}
            </button>
          ) : (
            <div key={cell.key} className="col-span-2 flex min-w-0 items-baseline justify-between gap-3 rounded-[16px] bg-muted px-4 py-3 sm:col-span-1 sm:block sm:py-4">
              {body}
            </div>
          );
        })}
      </div>
      <div className="px-2 pb-2 pt-4 sm:px-4">
        {summary.orders === 0 ? (
          <div className="grid h-[220px] place-items-center text-sm text-muted-foreground">{t("performance.empty")}</div>
        ) : (
          <TrendChart
            days={summary.days}
            value={(day) => (metric === "orderValue" ? day.orderValue : day.orders)}
            formatValue={(amount) => (metric === "orderValue" ? formatMoney(amount, locale) : amount.toLocaleString(tag))}
            formatTick={(amount) => compact.format(amount)}
            formatDay={formatDay}
            caption={t("performance.caption", { metric: label, range: t("performance.range", { count: summary.days.length }) })}
          />
        )}
      </div>
    </section>
  );
}
