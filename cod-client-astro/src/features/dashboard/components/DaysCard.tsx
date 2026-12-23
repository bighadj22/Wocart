import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { Card, EmptyState, Tabs } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { everyDay, gridOf, inGroupsOf, summarizeActivity, type OrderActivity, type StoreMoney } from "@/features/dashboard/model";
import { dayText, tagOf } from "@/features/dashboard/format";
import { BarsChart, type Bar } from "@/features/dashboard/components/BarsChart";

type Measure = "orderValue" | "orders" | "cash";

const WEEK = 7;
/** Over this many days, a bar is a week. */
const MOST_DAYS = 31;

/** The window day by day, or week by week when it is long: what was ordered, how many, and the cash that came in. */
export function DaysCard({ activity, money }: { activity: OrderActivity; money: StoreMoney | null }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const [chosen, setChosen] = useState<Measure>("orderValue");
  const measure = chosen === "cash" && !money ? "orderValue" : chosen;
  const summary = summarizeActivity(activity);
  const number = (count: number) => count.toLocaleString(tagOf(locale));
  const cash = (amount: number) => formatMoney(Math.round(amount), locale);
  const sum = <T,>(days: T[], of: (day: T) => number) => days.reduce((all, day) => all + of(day), 0);
  const names = { orderValue: t("performance.order_value"), orders: t("performance.orders"), cash: t("performance.cash") };

  const barsOf = <T extends { date: string }>(days: T[], value: (group: T[]) => number, lines: (group: T[]) => Bar["lines"]): Bar[] =>
    inGroupsOf(days, days.length > MOST_DAYS ? WEEK : 1).map((group) => {
      const [first, last] = [group[0].date, group[group.length - 1].date];
      return {
        key: first,
        value: value(group),
        label: dayText(first, locale, days.length <= WEEK ? "weekday" : "short"),
        title: first === last ? dayText(first, locale, "long") : `${dayText(first, locale, "short")} – ${dayText(last, locale, "short")}`,
        lines: lines(group),
      };
    });

  const bars =
    measure === "cash" && money
      ? barsOf(
          everyDay(money, (date) => ({ date, collected: 0, delivered: 0, returned: 0 })),
          (group) => sum(group, (day) => day.collected),
          (group) => [
            { label: names.cash, value: cash(sum(group, (day) => day.collected)) },
            { label: t("performance.delivered"), value: number(sum(group, (day) => day.delivered)) },
            { label: t("performance.returned"), value: number(sum(group, (day) => day.returned)) },
          ],
        )
      : barsOf(
          summary.days,
          (group) => sum(group, (day) => (measure === "orders" ? day.orders : day.orderValue)),
          (group) => [
            { label: names.orderValue, value: cash(sum(group, (day) => day.orderValue)) },
            { label: names.orders, value: number(sum(group, (day) => day.orders)) },
          ],
        );
  const total = sum(bars, (bar) => bar.value);
  const average = total / bars.length;
  const compact = new Intl.NumberFormat(tagOf(locale), { notation: "compact", maximumFractionDigits: 1 });
  const averageText = measure === "orders" ? average.toLocaleString(tagOf(locale), { maximumFractionDigits: 1 }) : cash(average);

  return (
    <Card
      title={t(summary.days.length > MOST_DAYS ? "performance.by_week" : "performance.by_day")}
      subtitle={summary.average === null ? undefined : `${t("performance.average")}: ${cash(summary.average)}`}
      className="h-full"
      action={
        <Tabs
          label={t("performance.show")}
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
            average={{ value: average, label: t("performance.avg", { value: averageText }) }}
            caption={t("performance.caption", { metric: names[measure], range: t("performance.range", { count: summary.days.length }) })}
          />
        </div>
      )}
    </Card>
  );
}
