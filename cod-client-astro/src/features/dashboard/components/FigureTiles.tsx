import type { Loaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { summarizeActivity, type OrderActivity, type StoreMoney } from "@/features/dashboard/model";
import { Change, useAgainst } from "@/components/graphs/Change";
import { FigureTile, type Figure } from "@/components/graphs/FigureTile";
import { MiniBars, MiniRing, Spark } from "@/components/graphs/MiniGraphs";
import { everyDay, percentChange, pointsOf } from "@/lib/graphs";
import { intlLocale } from "@/lib/store-time";
import { deliveredRateOf } from "../../../../../cod-shared/orders/delivery-record";

function Tile<T>({ of: { data, loading, failed }, label, read }: { of: Loaded<T>; label: string; read: (data: T) => Figure }) {
  return <FigureTile label={label} loading={loading} figure={data !== null ? read(data) : failed ? { value: "—" } : null} />;
}

/** The window's figures at a glance, each against the days before; the parcels and their cash only for who may read the money. */
export function FigureTiles({ activity, money }: { activity: Loaded<OrderActivity>; money: Loaded<StoreMoney> | null }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const cash = (amount: number) => formatMoney(Math.round(amount), locale);
  const number = (count: number) => count.toLocaleString(intlLocale(locale));
  const against = useAgainst();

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
                change: back === null ? undefined : <Change value={back} good="down" />,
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
