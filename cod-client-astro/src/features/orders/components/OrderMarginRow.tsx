import { InfoTip } from "@/components/ui";
import { useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import type { OrderMargin } from "../../../../../cod-shared/orders/margin";
import type { Locale } from "@/i18n/config";

/** What the order earns, under its total: one row, its sums behind a tip, and why when it cannot be known. */
export function OrderMarginRow({ margin, locale }: { margin: OrderMargin; locale: Locale }) {
  const t = useT("orders");
  const value = margin.margin;
  const less = (amount: number) => formatMoney(amount === 0 ? 0 : -amount, locale);
  const tone = value === null ? "text-muted-foreground" : value < 0 ? "text-[var(--tone-critical-text)]" : margin.basis === "delivered" ? "text-[var(--tone-success-text)]" : "";
  const deliveryLabel = margin.basis === "returned" ? t("margin.return") : margin.delivery?.source === "estimate" ? t("margin.delivery_estimate") : t("margin.delivery");
  const reasons = [
    margin.unknownCostUnits > 0 ? t("margin.unknown_cost", { count: margin.unknownCostUnits }) : null,
    margin.delivery === null ? t("margin.unknown_delivery") : null,
  ].filter((reason): reason is string => reason !== null);

  return (
    <div className="border-t border-dashed border-border pt-3" data-margin-basis={margin.basis}>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 font-medium">
          {t(`margin.${margin.basis}`)}
          <InfoTip label={t("margin.details")}>
            <dl className="min-w-48 space-y-1 text-xs">
              {margin.basis !== "returned" && (
                <>
                  <div className="flex justify-between gap-4">
                    <dt>{margin.basis === "delivered" ? t("margin.collected") : t("margin.to_collect")}</dt>
                    <dd dir="ltr" className="tabular-nums">{formatMoney(margin.collected, locale)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt>{t("margin.goods")}</dt>
                    <dd dir="ltr" className="tabular-nums">{less(margin.goodsCost)}</dd>
                  </div>
                </>
              )}
              <div className="flex justify-between gap-4">
                <dt>{deliveryLabel}</dt>
                <dd dir="ltr" className="tabular-nums">{margin.delivery ? less(margin.delivery.amount) : t("margin.unknown")}</dd>
              </div>
              {margin.basis !== "delivered" && <p className="pt-1 opacity-80">{margin.basis === "returned" ? t("margin.returned_note") : t("margin.expected_note")}</p>}
            </dl>
          </InfoTip>
        </span>
        <span className={`font-semibold tabular-nums ${tone}`}>{value === null ? t("margin.unknown") : formatMoney(value, locale)}</span>
      </div>
      {reasons.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{reasons.join(" · ")}</p>}
    </div>
  );
}
