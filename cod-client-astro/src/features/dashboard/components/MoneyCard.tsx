import type { LucideIcon } from "lucide-react";
import { ChevronRight, Megaphone, Package, Receipt, Truck } from "lucide-react";
import { Card } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { spendingOf, type Spending, type SpendingKey, type StoreMoney } from "@/features/dashboard/model";

const ICONS: Record<SpendingKey, LucideIcon> = { goods: Package, delivery: Truck, ads: Megaphone, costs: Receipt };

function SpendingLine({ spending: { key, amount, share, unpriced, href }, most, index }: { spending: Spending; most: number; index: number }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const Icon = ICONS[key];
  const line = (
    <>
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground">
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-foreground">{t(`money.${key}`)}</span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{formatMoney(Math.round(amount), locale)}</span>
        </span>
        <span aria-hidden="true" className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-muted">
          {amount > 0 && <span className="cf-hatch block h-full min-w-2.5 origin-left animate-[cf-grow_700ms_var(--ease-out-quint)_backwards] rounded-full rtl:origin-right" style={{ width: `${(amount / most) * 100}%`, animationDelay: `${index * 70}ms` }} />}
        </span>
        {(unpriced > 0 || (amount > 0 && share !== null)) && (
          <span className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs">
            <span className="text-[var(--tone-warning-text)]">{unpriced > 0 && t(`money.${key}_unpriced`, { count: unpriced })}</span>
            {amount > 0 && share !== null && <span className="tabular-nums text-muted-foreground">{t("money.share", { value: share })}</span>}
          </span>
        )}
      </span>
      {href ? <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground rtl:rotate-180" /> : <span aria-hidden="true" className="w-4 shrink-0" />}
    </>
  );
  const look = "flex items-start gap-3 rounded-2xl px-2 py-2.5 [&>svg]:mt-2.5";
  return <li>{href ? <a href={href} className={`${look} transition-colors hover:bg-subtle`}>{line}</a> : <div className={look}>{line}</div>}</li>;
}

/** What the window's cash went to, each part on the day it happened and measured against that cash. */
export function MoneyCard({ money }: { money: StoreMoney }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const spending = spendingOf(money);
  const most = Math.max(1, money.collected, ...spending.map(({ amount }) => amount));
  return (
    <Card title={t("money.title")} subtitle={t("money.subtitle", { value: formatMoney(Math.round(money.collected), locale) })} help={t("money.help")} className="h-full">
      <ul className="-mx-2">
        {spending.map((one, index) => (
          <SpendingLine key={one.key} spending={one} most={most} index={index} />
        ))}
      </ul>
      {money.missingRates.length > 0 && (
        <p className="mt-2 text-xs text-[var(--tone-warning-text)]">
          {t("money.missing_rates", { currencies: money.missingRates.join(", ") })}{" "}
          <a href="/finance/costs" className="font-medium underline underline-offset-4">
            {t("money.set_rates")}
          </a>
        </p>
      )}
    </Card>
  );
}
