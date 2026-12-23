import { Button, InfoTip } from "@/components/ui";
import { formatMoney } from "@/features/orders/model";
import { rateOn } from "@/features/finance/model";
import type { Cost, ExchangeRate, ForeignCurrency } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";
import { formatStoreDay } from "@/lib/store-time";
import { FOREIGN_CURRENCIES } from "../../../../../cod-shared/finance/model";

/** What a dollar and a euro cost the merchant today, each one press from a new rate. */
export function RatesCard({ costs, rates, today, onSetRate }: { costs: Cost[]; rates: ExchangeRate[]; today: string; onSetRate?: (rate: { currency: ForeignCurrency }) => void }) {
  const t = useT("finance");
  const locale = useLocale();
  return (
    <section className="cf-dock cf-dock-fixed flex h-full flex-col rounded-xl p-5">
      <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
        <span>{t("rates.title")}</span>
        <InfoTip>{t("rates.help")}</InfoTip>
      </h2>
      <ul className="mt-3 flex flex-1 flex-col divide-y divide-border">
        {FOREIGN_CURRENCIES.map((currency) => {
          const rate = rateOn(rates, currency, today);
          const used = costs.some((cost) => cost.currency === currency);
          return (
            <li key={currency} className="flex flex-1 flex-wrap items-center justify-between gap-3 py-4 last:pb-0">
              <div className="min-w-0">
                <p className="text-[22px] font-semibold leading-tight tabular-nums ltr:tracking-[-0.025em]">
                  {t(`rates.one_${currency}`)}
                  {rate && <span> = {formatMoney(rate.dzdPerUnit, locale)}</span>}
                </p>
                <p className={`mt-1 text-xs ${!rate && used ? "text-[var(--tone-warning-text)]" : "text-muted-foreground"}`}>
                  {rate ? t("rates.since", { date: formatStoreDay(rate.validFrom, locale) }) : used ? t("rates.not_set") : t("rates.not_set_unused")}
                </p>
              </div>
              {onSetRate && (
                <Button type="button" size="sm" variant="secondary" onClick={() => onSetRate({ currency })}>
                  {rate ? t("rates.change") : t("rates.set")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
