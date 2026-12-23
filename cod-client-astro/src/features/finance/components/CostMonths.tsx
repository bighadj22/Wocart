import { Receipt } from "lucide-react";
import { BarsChart } from "@/components/graphs/BarsChart";
import { Card, EmptyState } from "@/components/ui";
import { COST_MEASURES, formatDinars } from "@/features/finance/model";
import type { MonthCosts } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";
import { gridOf, sumOf } from "@/lib/graphs";
import { formatMonth, intlLocale, monthText } from "@/lib/store-time";

/** What the last months cost, the last one up to the day shown. */
export function CostMonths({ months, soFar }: { months: MonthCosts[]; soFar: boolean }) {
  const t = useT("finance");
  const common = useT("common");
  const locale = useLocale();
  const last = months[months.length - 1];
  const spent = months.filter(({ total }) => total > 0);
  const average = spent.length === 0 ? 0 : sumOf(spent, ({ total }) => total) / spent.length;
  const leftOut = months.filter((month) => month.leftOut);
  const compact = new Intl.NumberFormat(intlLocale(locale), { notation: "compact", maximumFractionDigits: 1 });
  const subtitle = soFar ? t("months.subtitle") : t("months.subtitle_past", { month: formatMonth(last.month, locale) });
  return (
    <Card title={t("months.title")} subtitle={subtitle} className="h-full">
      {spent.length === 0 ? (
        <div className="grid h-[228px] place-items-center sm:h-[264px]">
          <EmptyState compact icon={<Receipt />} title={t("days.empty")} />
        </div>
      ) : (
        <div className="pt-4">
          <BarsChart
            key={last.month}
            bars={months.map((month) => ({
              key: month.month,
              value: month.total,
              label: monthText(month.month, locale),
              title: formatMonth(month.month, locale),
              lines: COST_MEASURES.map((key) => ({ label: t(`days.${key}`), value: formatDinars(month[key], locale) })),
            }))}
            grid={gridOf(Math.max(...months.map(({ total }) => total)), true)}
            formatTick={(value) => compact.format(value)}
            average={{ value: average, label: common("graphs.average", { value: formatDinars(Math.round(average), locale) }) }}
            caption={`${t("months.title")}, ${subtitle}`}
          />
          {leftOut.length > 0 && <p className="mt-3 text-xs first-letter:uppercase text-[var(--tone-warning-text)]">{t("months.left_out", { months: leftOut.map(({ month }) => formatMonth(month, locale)).join(", ") })}</p>}
        </div>
      )}
    </Card>
  );
}
