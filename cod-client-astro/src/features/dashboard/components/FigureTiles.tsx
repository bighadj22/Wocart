import type { ReactNode } from "react";
import type { Loaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { everyDay, percentChange, pointsOf, summarizeActivity, type OrderActivity, type StoreMoney } from "@/features/dashboard/model";
import { tagOf } from "@/features/dashboard/format";
import { Change } from "@/features/dashboard/components/Change";
import { MiniBars, MiniRing, Spark } from "@/features/dashboard/components/MiniGraphs";
import { deliveredRateOf } from "../../../../../cod-shared/orders/delivery-record";

interface Figure {
  value: string;
  change?: ReactNode;
  note?: string;
  graph?: ReactNode;
}

function Tile<T>({ of: { data, loading, failed }, label, read }: { of: Loaded<T>; label: string; read: (data: T) => Figure }) {
  const waiting = data === null && !failed;
  const { value, change, note, graph } = data === null ? { value: "—" } as Figure : read(data);
  return (
    <article aria-busy={loading} className={`flex min-w-0 flex-col px-4 pb-4 pt-4 transition-opacity sm:pt-[18px] 2xl:px-5 ${loading && data !== null ? "opacity-60" : ""}`}>
      <h2 className="text-[13px] font-medium leading-snug text-muted-foreground">{label}</h2>
      {waiting ? (
        <div className="mt-3 h-[68px] animate-pulse rounded-lg bg-muted" />
      ) : (
        <>
          <p className="mt-1.5 text-[21px] font-semibold leading-[1.15] tabular-nums text-foreground ltr:tracking-[-0.025em] sm:whitespace-nowrap sm:text-[27px]">{value}</p>
          <div className="mt-3 flex flex-1 items-end justify-between gap-2">
            <p className="grid min-w-0 justify-items-start gap-1.5 text-xs leading-4 text-muted-foreground">
              {change}
              {note && <span>{note}</span>}
            </p>
            <div dir="ltr" className="flex h-[46px] shrink-0 items-end max-sm:hidden">
              {graph}
            </div>
          </div>
        </>
      )}
    </article>
  );
}

/** The window's figures at a glance, each against the days before; the parcels and their cash only for who may read the money. */
export function FigureTiles({ activity, money }: { activity: Loaded<OrderActivity>; money: Loaded<StoreMoney> | null }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const cash = (amount: number) => formatMoney(Math.round(amount), locale);
  const number = (count: number) => count.toLocaleString(tagOf(locale));
  const against = (value: number | null, before: string, good?: "up" | "down") => (value === null ? {} : { change: <Change value={value} good={good} pill />, note: t("performance.before", { value: before }) });

  return (
    <div className={`cf-tiles grid gap-3 sm:gap-4 ${money ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 max-sm:[&>:last-child]:col-span-2"}`}>
      <Tile
        of={activity}
        label={t("performance.order_value")}
        read={(orders) => {
          const { days, orderValue, change } = summarizeActivity(orders);
          return { value: cash(orderValue), graph: <Spark values={pointsOf(days, (day) => day.orderValue, 10)} />, ...against(change.orderValue, cash(orders.previous.orderValue)) };
        }}
      />
      <Tile
        of={activity}
        label={t("performance.orders")}
        read={(orders) => {
          const summary = summarizeActivity(orders);
          return { value: number(summary.orders), graph: <MiniBars values={pointsOf(summary.days, (day) => day.orders, 6)} />, ...against(summary.change.orders, number(orders.previous.orders)) };
        }}
      />
      {money ? (
        <>
          <Tile
            of={money}
            label={t("performance.parcels_delivered")}
            read={(parcels) => {
              const rate = deliveredRateOf(parcels);
              const back = percentChange(parcels.returned, parcels.previous.returned);
              return {
                value: number(parcels.delivered),
                graph: rate === null ? undefined : <MiniRing percent={rate} />,
                change: back === null ? undefined : <Change value={back} good="down" pill />,
                note: t("performance.came_back", { count: parcels.returned }),
              };
            }}
          />
          <Tile
            of={money}
            label={t("money.collected")}
            read={(sums) => {
              const days = everyDay(sums, (date) => ({ date, collected: 0, delivered: 0, returned: 0 }));
              return { value: cash(sums.collected), graph: <MiniBars values={pointsOf(days, (day) => day.collected, 10)} />, ...against(percentChange(sums.collected, sums.previous.collected), cash(sums.previous.collected)) };
            }}
          />
        </>
      ) : (
        <Tile
          of={activity}
          label={t("performance.average")}
          read={(orders) => {
            const { average, change } = summarizeActivity(orders);
            const { orders: before, orderValue } = orders.previous;
            return { value: average === null ? "—" : cash(average), ...against(change.average, cash(before === 0 ? 0 : orderValue / before)) };
          }}
        />
      )}
    </div>
  );
}
