import { useState, type KeyboardEvent } from "react";
import { Clock3 } from "lucide-react";
import { Card, EmptyState } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { SPANS, WEEKDAYS, heatOf, weekOf, type OrderActivity } from "@/features/dashboard/model";
import { spanText, weekdayText } from "@/features/dashboard/format";

const HEAT = [0, 20, 42, 68, 96];
const shade = (level: number) => (level === 0 ? "var(--muted)" : `color-mix(in srgb, var(--primary) ${HEAT[level]}%, var(--card))`);

/** When in the week the window's orders came: the darker the square, the more of them. */
export function WeekCard({ byTime }: { byTime: OrderActivity["byTime"] }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const [read, setRead] = useState<{ weekday: number; hour: number } | null>(null);
  const { rows, most, busiest } = weekOf(byTime);
  const spot = read ?? busiest;
  const nameOf = (weekday: number, hour: number) => `${weekdayText(weekday, locale, "long")}, ${spanText(hour, locale)}`;

  function step(event: KeyboardEvent<HTMLElement>) {
    if (!spot) return;
    const forward = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
    const [across, down] = { ArrowRight: [forward, 0], ArrowLeft: [-forward, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key] ?? [0, 0];
    if (!across && !down) return;
    event.preventDefault();
    const within = (index: number, length: number) => Math.min(length - 1, Math.max(0, index));
    setRead({ weekday: within(spot.weekday + across, WEEKDAYS.length), hour: SPANS[within(SPANS.findIndex((hour) => hour === spot.hour) + down, SPANS.length)] });
  }

  return (
    <Card title={t("week.title")} help={t("week.help")} className="h-full">
      {!spot ? (
        <EmptyState compact icon={<Clock3 />} title={t("performance.empty")} />
      ) : (
        <>
          <table
            tabIndex={0}
            onKeyDown={step}
            onBlur={() => setRead(null)}
            onPointerLeave={() => setRead(null)}
            className="-mx-1 w-[calc(100%+0.5rem)] table-fixed border-separate border-spacing-1 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <caption className="sr-only">{t("week.title")}</caption>
            <thead>
              <tr>
                <td className="w-[86px]" />
                {WEEKDAYS.map((weekday) => (
                  <th key={weekday} scope="col" className="pb-1 text-center text-[11px] font-medium text-muted-foreground">
                    <span className="sr-only">{weekdayText(weekday, locale, "long")}</span>
                    <span aria-hidden="true" className="sm:hidden">
                      {weekdayText(weekday, locale, locale === "ar" ? "narrow" : "short")}
                    </span>
                    <span aria-hidden="true" className="max-sm:hidden">
                      {weekdayText(weekday, locale, "short")}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SPANS.map((hour, row) => (
                <tr key={hour}>
                  <th scope="row" className="whitespace-nowrap text-start text-[11px] font-medium tabular-nums text-muted-foreground">
                    {spanText(hour, locale)}
                  </th>
                  {rows[row].map((orders, weekday) => {
                    const chosen = spot.weekday === weekday && spot.hour === hour;
                    return (
                      <td
                        key={weekday}
                        data-chosen={chosen || undefined}
                        onPointerEnter={() => setRead({ weekday, hour })}
                        onPointerDown={() => setRead({ weekday, hour })}
                        className={`h-7 rounded-[9px] sm:h-9 transition-shadow ${chosen ? "shadow-[0_0_0_2px_var(--card),0_0_0_3.5px_var(--foreground)]" : ""}`}
                        style={{ background: shade(heatOf(orders, most)) }}
                      >
                        <span className="sr-only">{t("queues.total", { count: orders })}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-t border-dashed border-border pt-3.5">
            <p className="min-w-0">
              <span className="block text-xs text-muted-foreground first-letter:uppercase">{read ? nameOf(spot.weekday, spot.hour) : t("week.busiest")}</span>
              <span className="mt-0.5 block text-sm font-semibold text-foreground first-letter:uppercase">
                {read ? t("queues.total", { count: rows[SPANS.findIndex((hour) => hour === spot.hour)][spot.weekday] }) : `${nameOf(spot.weekday, spot.hour)} · ${t("queues.total", { count: most })}`}
              </span>
            </p>
            <span aria-hidden="true" className="flex items-center gap-1 text-[11px] text-muted-foreground">
              {t("week.fewer")}
              {HEAT.map((_, level) => (
                <i key={level} className="size-3.5 rounded-[5px] first-of-type:ms-1 last-of-type:me-1" style={{ background: shade(level) }} />
              ))}
              {t("week.more")}
            </span>
          </div>
        </>
      )}
    </Card>
  );
}
