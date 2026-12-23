import { Boxes, Camera, House, LayoutGrid, Megaphone, Package, PhoneCall, Receipt, UsersRound, type LucideIcon } from "lucide-react";
import { MeterLine } from "@/components/graphs/MeterLine";
import { Card, EmptyState } from "@/components/ui";
import { byCategory, formatDinars } from "@/features/finance/model";
import type { CostCategory, CostsSummary } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";

const ICONS: Record<CostCategory, LucideIcon> = { ads: Megaphone, packaging: Package, calls: PhoneCall, content: Camera, salaries: UsersRound, rent: House, software: LayoutGrid, other: Boxes };

/** What the month's costs went to, category by category: together, exactly their total. */
export function CostShares({ summary }: { summary: CostsSummary }) {
  const t = useT("finance");
  const locale = useLocale();
  const shares = byCategory(summary);
  return (
    <Card title={t("shares.title")} subtitle={t("shares.subtitle", { value: formatDinars(summary.total, locale) })} className="h-full">
      {shares.length === 0 ? (
        <EmptyState compact icon={<Receipt />} title={t("days.empty")} />
      ) : (
        <ul className="-mx-2">
          {shares.map(({ category, amount, share }, index) => (
            <MeterLine
              key={category}
              icon={ICONS[category]}
              label={t(`category.${category}`)}
              value={formatDinars(amount, locale)}
              part={amount / shares[0].amount}
              aside={share === 0 ? "<1%" : `${share}%`}
              index={index}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
