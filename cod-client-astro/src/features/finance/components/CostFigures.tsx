import { useAgainst } from "@/components/graphs/Change";
import { FigureTile } from "@/components/graphs/FigureTile";
import { MiniBars, Spark } from "@/components/graphs/MiniGraphs";
import { comparable, COST_MEASURES, everyCostDay, formatDinars, measureOf } from "@/features/finance/model";
import type { CostsSummary } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";
import { percentChange, pointsOf } from "@/lib/graphs";

const WORDS = { ads: "ads", running: "running", perOrder: "per_order" } as const;
const POINTS = 10;

/** What the month's costs come to, in all and in their three parts, each beside the same days of the month before. */
export function CostFigures({ summary, previous, soFar }: { summary: CostsSummary; previous: CostsSummary | null; soFar: boolean }) {
  const t = useT("finance");
  const locale = useLocale();
  const against = useAgainst();
  const days = everyCostDay(summary);
  const leftOut = summary.missing.reduce((count, gap) => count + gap.costIds.length, 0);
  return (
    <div className="cf-tiles grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {COST_MEASURES.map((measure) => {
        const values = pointsOf(days, (day) => measureOf(day, measure), POINTS);
        const before = comparable(summary, previous) ? previous[measure] : null;
        const all = measure === "total";
        return (
          <FigureTile
            key={measure}
            label={all ? t(soFar ? "totals.all_so_far" : "totals.all") : t(`totals.${WORDS[measure]}`)}
            help={all ? undefined : t(`totals.${WORDS[measure]}_hint`)}
            figure={{
              value: formatDinars(summary[measure], locale),
              graph: all && values.length > 1 ? <Spark values={values} /> : <MiniBars values={values} />,
              ...(before !== null && against(percentChange(summary[measure], before), formatDinars(before, locale), "neither")),
              ...(all && leftOut > 0 && { note: t("totals.left_out", { count: leftOut }) }),
            }}
          />
        );
      })}
    </div>
  );
}
