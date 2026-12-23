import type { LucideIcon } from "lucide-react";
import { Megaphone, Package, Receipt, Truck } from "lucide-react";
import { MeterLine } from "@/components/graphs/MeterLine";
import { Card } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatMoney } from "@/features/orders/model";
import { spendingOf, type SpendingKey, type StoreMoney } from "@/features/dashboard/model";

const ICONS: Record<SpendingKey, LucideIcon> = { goods: Package, delivery: Truck, ads: Megaphone, costs: Receipt };

/** What the window's cash went to, each part on the day it happened and measured against that cash. */
export function MoneyCard({ money }: { money: StoreMoney }) {
  const t = useT("dashboard");
  const locale = useLocale();
  const spending = spendingOf(money);
  const most = Math.max(1, money.collected, ...spending.map(({ amount }) => amount));
  return (
    <Card title={t("money.title")} subtitle={t("money.subtitle", { value: formatMoney(Math.round(money.collected), locale) })} help={t("money.help")} className="h-full">
      <ul className="-mx-2">
        {spending.map(({ key, amount, share, unpriced, href }, index) => (
          <MeterLine
            key={key}
            icon={ICONS[key]}
            label={t(`money.${key}`)}
            value={formatMoney(Math.round(amount), locale)}
            part={amount / most}
            warning={unpriced > 0 && t(`money.${key}_unpriced`, { count: unpriced })}
            share={amount > 0 && share !== null ? t("money.share", { value: share }) : null}
            index={index}
            href={href}
          />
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
