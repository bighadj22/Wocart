import { useState } from "react";
import { Receipt } from "lucide-react";
import { BarsChart } from "@/components/graphs/BarsChart";
import { Card, EmptyState, Tabs } from "@/components/ui";
import { COST_MEASURES, everyCostDay, formatDinars, measureOf, type CostMeasure } from "@/features/finance/model";
import type { CostsSummary } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";
import { dayGroups, gridOf, sumOf } from "@/lib/graphs";
import { intlLocale } from "@/lib/store-time";

/** What each day of the month cost: everything, or one part of it. */
export function CostDays({ summary, period }: { summary: CostsSummary; period: string }) {
  const t = useT("finance");
  const common = useT("common");
  const locale = useLocale();
  const [measure, setMeasure] = useState<CostMeasure>("total");
  const days = everyCostDay(summary);
  const bars = dayGroups(days, locale).map(({ days: group, ...bar }) => ({
    ...bar,
    value: sumOf(group, (day) => measureOf(day, measure)),
    lines: COST_MEASURES.map((key) => ({ label: t(`days.${key}`), value: formatDinars(sumOf(group, (day) => measureOf(day, key)), locale) })),
  }));
  const total = sumOf(bars, (bar) => bar.value);
  const average = total / bars.length;
  const compact = new Intl.NumberFormat(intlLocale(locale), { notation: "compact", maximumFractionDigits: 1 });

  return (
    <Card
      title={common("graphs.by_day")}
      className="h-full"
      action={<Tabs label={common("graphs.show")} value={measure} onChange={setMeasure} items={COST_MEASURES.map((key) => ({ key, label: t(`days.${key}`) }))} />}
    >
      {total === 0 ? (
        <div className="grid h-[228px] place-items-center sm:h-[264px]">
          <EmptyState compact icon={<Receipt />} title={t("days.empty")} />
        </div>
      ) : (
        <div className="pt-4">
          <BarsChart
            key={`${measure}-${summary.from}`}
            bars={bars}
            grid={gridOf(Math.max(...bars.map((bar) => bar.value)), true)}
            formatTick={(value) => compact.format(value)}
            average={{ value: average, label: common("graphs.average", { value: formatDinars(Math.round(average), locale) }) }}
            caption={t("days.caption", { metric: t(`days.${measure}`), period })}
          />
        </div>
      )}
    </Card>
  );
}
