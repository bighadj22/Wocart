import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { Card, EmptyState, Tabs } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { summarizeActivity, type OrderActivity, type StoreMoney } from "@/features/dashboard/model";
import { BarsChart, type Bar } from "@/components/graphs/BarsChart";
import { byWeek, dayGroups, everyDay, gridOf, sumOf } from "@/lib/graphs";
import { intlLocale } from "@/lib/store-time";

type Measure = "orderValue" | "orders" | "cash";

/** The window day by day, or week by week when it is long: what was ordered, how many, and the cash that came in. */
export function DaysCard({ activity, money }: { activity: OrderActivity; money: StoreMoney | null }) {
  const t = useT("dashboard");
  const common = useT("common");
  const locale = useLocale();
  const [chosen, setChosen] = useState<Measure>("orderValue");
  const measure = chosen === "cash" && !money ? "orderValue" : chosen;
  const summary = summarizeActivity(activity);
  const number = (count: number) => count.toLocaleString(intlLocale(locale));
  const cash = (amount: number) => formatMoney(Math.round(amount), locale);
  const names = { orderValue: t("performance.order_value"), orders: t("performance.orders"), cash: t("performance.cash") };

  const barsOf = <T extends { date: string }>(days: T[], value: (group: T[]) => number, lines: (group: T[]) => Bar["lines"]): Bar[] =>
    dayGroups(days, locale).map(({ days: group, ...bar }) => ({ ...bar, value: value(group), lines: lines(group) }));

  const bars =
    measure === "cash" && money
      ? barsOf(
          everyDay(money, (date) => ({ date, collected: 0, delivered: 0, returned: 0 })),
          (group) => sumOf(group, (day) => day.collected),
          (group) => [
            { label: names.cash, value: cash(sumOf(group, (day) => day.collected)) },
            { label: t("performance.delivered"), value: number(sumOf(group, (day) => day.delivered)) },
            { label: t("performance.returned"), value: number(sumOf(group, (day) => day.returned)) },
          ],
        )
      : barsOf(
          summary.days,
          (group) => sumOf(group, (day) => (measure === "orders" ? day.orders : day.orderValue)),
          (group) => [
            { label: names.orderValue, value: cash(sumOf(group, (day) => day.orderValue)) },
            { label: names.orders, value: number(sumOf(group, (day) => day.orders)) },
          ],
        );
  const total = sumOf(bars, (bar) => bar.value);
  const average = total / bars.length;
  const compact = new Intl.NumberFormat(intlLocale(locale), { notation: "compact", maximumFractionDigits: 1 });
  const averageText = measure === "orders" ? average.toLocaleString(intlLocale(locale), { maximumFractionDigits: 1 }) : cash(average);

  return (
    <Card
      title={common(byWeek(summary.days) ? "graphs.by_week" : "graphs.by_day")}
      subtitle={summary.average === null ? undefined : `${t("performance.average")}: ${cash(summary.average)}`}
      className="h-full"
      action={
        <Tabs
          label={common("graphs.show")}
          value={measure}
          onChange={setChosen}
          items={(money ? (["orderValue", "orders", "cash"] as const) : (["orderValue", "orders"] as const)).map((key) => ({ key, label: names[key] }))}
        />
      }
    >
      {total === 0 ? (
        <div className="grid h-[228px] place-items-center sm:h-[264px]">
          <EmptyState compact icon={<BarChart3 />} title={t(measure === "cash" ? "performance.empty_cash" : "performance.empty")} />
        </div>
      ) : (
        <div className="pt-4">
          <BarsChart
            key={`${measure}-${bars.length}`}
            bars={bars}
            grid={gridOf(Math.max(...bars.map((bar) => bar.value)), measure === "orders")}
            formatTick={(value) => compact.format(value)}
            average={{ value: average, label: common("graphs.average", { value: averageText }) }}
            caption={t("performance.caption", { metric: names[measure], range: t("performance.range", { count: summary.days.length }) })}
          />
        </div>
      )}
    </Card>
  );
}
