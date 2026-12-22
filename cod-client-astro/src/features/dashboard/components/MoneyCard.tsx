import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { percentChange, spendingOf, type Spending, type StoreMoney } from "@/features/dashboard/model";
import { Change } from "@/features/dashboard/components/Change";

function Figure({ label, value, change, note }: { label: string; value: string; change: ReactNode; note?: string }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-muted px-4 py-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-semibold leading-tight tabular-nums text-foreground ltr:tracking-[-0.02em] sm:text-[28px]">{value}</span>
        {change}
      </p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function SpendingLine({ spending: { key, amount, share, unpriced, href } }: { spending: Spending }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const line = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground">{t(`money.${key}`)}</span>
        {unpriced > 0 && <span className="block text-xs text-[var(--tone-warning-text)]">{t(`money.${key}_unpriced`, { count: unpriced })}</span>}
      </span>
      <span className="shrink-0 text-end tabular-nums">
        <span className="block text-sm font-medium text-foreground">{formatMoney(Math.round(amount), locale)}</span>
        {amount > 0 && share !== null && <span className="block text-xs text-muted-foreground">{t("money.share", { value: share })}</span>}
      </span>
    </>
  );
  const look = "flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5";
  return <li>{href ? <a href={href} className={`${look} transition-colors hover:bg-subtle`}>{line}</a> : <div className={look}>{line}</div>}</li>;
}

/** What came in and what it went to over the window, each part on the day it happened. */
export function MoneyCard({ money }: { money: StoreMoney }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const { collected, delivered, returned, previous, missingRates } = money;
  return (
    <Card title={t("money.title")} help={t("money.help")}>
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="grid content-start gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <Figure label={t("money.collected")} value={formatMoney(Math.round(collected), locale)} change={<Change value={percentChange(collected, previous.collected)} />} note={t("money.delivered", { count: delivered })} />
          <Figure label={t("money.returned")} value={returned.toLocaleString(locale === "ar" ? "ar-DZ" : locale)} change={<Change value={percentChange(returned, previous.returned)} good="down" />} />
        </div>
        <div className="min-w-0">
          <h3 className="text-xs font-medium text-muted-foreground">{t("money.spending")}</h3>
          <ul className="-mx-2 mt-1">
            {spendingOf(money).map((spending) => (
              <SpendingLine key={spending.key} spending={spending} />
            ))}
          </ul>
          {missingRates.length > 0 && (
            <p className="mt-2 text-xs text-[var(--tone-warning-text)]">
              {t("money.missing_rates", { currencies: missingRates.join(", ") })}{" "}
              <a href="/finance/costs" className="font-medium underline underline-offset-4">
                {t("money.set_rates")}
              </a>
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
