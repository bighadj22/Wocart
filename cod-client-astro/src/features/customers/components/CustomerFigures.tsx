import { Package, RotateCcw, Wallet } from "lucide-react";
import { StatCard, StatGroup } from "@/components/ui";
import { formatMoney } from "@/features/orders/model";
import { returnedRateOf } from "../../../../../cod-shared/orders/delivery-record";
import { useT } from "@/i18n/react";
import type { Customer } from "@/features/customers/types";
import type { Locale } from "@/i18n/config";

/** The customer at a glance: how many orders, what they spent, and how often a parcel came back. */
export function CustomerFigures({ customer, locale }: { customer: Pick<Customer, "totalOrders" | "totalSpent" | "deliveryRecord">; locale: Locale }) {
  const t = useT("customers");
  const returnRate = customer.deliveryRecord ? returnedRateOf(customer.deliveryRecord) : null;

  return (
    <StatGroup columns={3} className="grid-flow-row-dense grid-cols-2 [&>*:nth-child(2)]:col-span-2 sm:[&>*:nth-child(2)]:col-span-1">
      <StatCard label={t("profile.orders")} value={customer.totalOrders} icon={<Package size={18} />} />
      <StatCard label={t("profile.total_spent")} value={formatMoney(customer.totalSpent, locale)} icon={<Wallet size={18} />} />
      <StatCard
        label={t("profile.return_rate")}
        value={returnRate === null ? "—" : `${returnRate}%`}
        icon={<RotateCcw size={18} />}
        tone={returnRate === null ? "neutral" : returnRate > 10 ? "critical" : returnRate > 0 ? "warning" : "success"}
      />
    </StatGroup>
  );
}
