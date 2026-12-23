import { Truck } from "lucide-react";
import { BarsChart } from "@/components/graphs/BarsChart";
import { Card, EmptyState } from "@/components/ui";
import { everyResultDay, sumsOf, type DeliveryDays } from "@/features/delivery/results";
import { useLocale, useT } from "@/i18n/react";
import { byWeek, dayGroups, gridOf } from "@/lib/graphs";
import { intlLocale } from "@/lib/store-time";
import { deliveredRateOf } from "../../../../../cod-shared/orders/delivery-record";

const PARTS = [
  { key: "delivered", part: "delivered", fill: "cf-delivered" },
  { key: "returned", part: "returned", fill: "cf-returned" },
  { key: "on_the_way", part: "onTheWay", fill: "cf-on-the-way" },
] as const;

/** The parcels by the day, or the week, they were sent, each bar made of what became of them. */
export function ResultDays({ sent }: { sent: DeliveryDays }) {
  const t = useT("delivery_results");
  const common = useT("common");
  const locale = useLocale();
  const number = (count: number) => count.toLocaleString(intlLocale(locale));
  const days = everyResultDay(sent);
  const bars = dayGroups(days, locale).map(({ days: group, ...bar }) => {
    const sums = sumsOf(group);
    const rate = deliveredRateOf(sums);
    return {
      ...bar,
      value: sums.sent,
      parts: PARTS.map(({ part, fill }) => ({ value: sums[part], fill })),
      lines: [
        { label: t("stats.sent"), value: number(sums.sent) },
        ...PARTS.map(({ key, part }) => ({ label: t(`chart.${key}`), value: number(sums[part]) })),
        ...(rate === null ? [] : [{ label: t("chart.success"), value: `${rate}%` }]),
      ],
    };
  });
  const most = Math.max(...bars.map((bar) => bar.value));

  return (
    <Card
      title={common(byWeek(days) ? "graphs.by_week" : "graphs.by_day")}
      subtitle={t("chart.subtitle")}
      className="h-full"
      action={
        <ul className="flex flex-wrap gap-x-4 gap-y-1 py-1 text-xs text-muted-foreground">
          {PARTS.map(({ key, fill }) => (
            <li key={key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-2.5 rounded-[4px] ${fill}`} />
              {t(`chart.${key}`)}
            </li>
          ))}
        </ul>
      }
    >
      {most === 0 ? (
        <div className="grid h-[228px] place-items-center sm:h-[264px]">
          <EmptyState compact icon={<Truck />} title={t("chart.empty")} />
        </div>
      ) : (
        <div className="pt-4">
          <BarsChart key={bars.length} bars={bars} grid={gridOf(most, true)} formatTick={number} caption={`${t("stats.sent")}, ${t("range", { count: days.length })}`} />
        </div>
      )}
    </Card>
  );
}
