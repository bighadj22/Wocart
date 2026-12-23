import { useLocale, useT } from "@/i18n/react";
import { useAgainst } from "@/components/graphs/Change";
import { FigureTile } from "@/components/graphs/FigureTile";
import { Gauge } from "@/components/graphs/Gauge";
import { MiniBars } from "@/components/graphs/MiniGraphs";
import { InfoTip } from "@/components/ui";
import { everyResultDay, sumsOf, type DeliveryDay, type DeliveryDays, type ResultSums } from "@/features/delivery/results";
import type { Loaded } from "@/hooks/use-loaded";
import { percentChange, pointsOf } from "@/lib/graphs";
import { intlLocale } from "@/lib/store-time";
import { deliveredRateOf, returnedRateOf } from "../../../../../cod-shared/orders/delivery-record";

const POINTS = 10;

interface FiguresProps {
  sums: ResultSums;
  /** The same parcels day by day, and those of the days before. */
  sent: Loaded<DeliveryDays>;
}

/** The parcels of what is chosen, at a glance. */
export function ResultFigures({ sums, sent }: FiguresProps) {
  const t = useT("delivery_results");
  const common = useT("common");
  const locale = useLocale();
  const against = useAgainst();
  const before = sent.data && sumsOf([sent.data.previous]);
  const days = sent.data && everyResultDay(sent.data);
  const graph = (measure: (day: DeliveryDay) => number) => days && <MiniBars values={pointsOf(days, measure, POINTS)} />;
  const number = (count: number) => count.toLocaleString(intlLocale(locale));
  const long = (value: number) => value.toLocaleString(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const returned = returnedRateOf(sums);

  return (
    <div className="cf-tiles grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <FigureTile
        label={t("stats.sent")}
        loading={sent.loading}
        figure={{ value: number(sums.sent), graph: graph((day) => day.delivered + day.returned + day.onTheWay), ...(before && against(percentChange(sums.sent, before.sent), number(before.sent))) }}
      />
      <FigureTile label={t("stats.delivered")} loading={sent.loading} figure={{ value: number(sums.delivered), graph: graph((day) => day.delivered), note: t("stats.on_the_way", { count: sums.onTheWay }) }} />
      <FigureTile
        label={t("stats.returned")}
        loading={sent.loading}
        figure={{ value: number(sums.returned), graph: graph((day) => day.returned), note: returned === null ? t("stats.none_ended") : t("stats.returned_share", { rate: returned }) }}
      />
      <FigureTile
        label={t("stats.days")}
        loading={sent.loading}
        figure={{ value: sums.averageDays === null ? "—" : long(sums.averageDays), note: `${t("stats.days_hint")}${sums.averageDays !== null && before && before.averageDays !== null ? ` · ${common("graphs.before", { value: long(before.averageDays) })}` : ""}` }}
      />
    </div>
  );
}

/** Of the parcels that ended, the share delivered, and what it was in the days before. */
export function ResultGauge({ sums, sent }: FiguresProps) {
  const t = useT("delivery_results");
  const ended = sums.delivered + sums.returned;
  const before = sent.data && deliveredRateOf(sent.data.previous);
  return (
    <section className="cf-dock cf-dock-fixed flex h-full flex-col rounded-xl p-5">
      <h2 className="flex items-center justify-center gap-1.5 text-[15px] font-semibold">
        <span>{t("stats.success")}</span>
        <InfoTip>{t("stats.success_help")}</InfoTip>
      </h2>
      <div className="grid flex-1 content-center py-5">
        <Gauge percent={deliveredRateOf(sums)} />
        <p className="mt-4 text-center text-sm text-muted-foreground">{ended === 0 ? t("stats.none_ended") : t("stats.of_ended", { count: ended })}</p>
        {ended > 0 && before !== null && <p className={`mt-1 text-center text-[13px] text-muted-foreground transition-opacity ${sent.loading ? "opacity-60" : ""}`}>{t("stats.success_before", { rate: before })}</p>}
      </div>
    </section>
  );
}
