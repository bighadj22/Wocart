import { CreditCard } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui";
import { useT } from "@/i18n/react";
import { paymentLabel, paymentStanding, type PaymentStanding } from "@/features/orders/payment";
import type { OrderBase } from "@/features/orders/types";

const TONE: Record<Exclude<PaymentStanding, "cash">, BadgeTone> = { paid: "success", partly_refunded: "info", refunded: "neutral", test: "warning" };

/** How the order is paid: "Cash on delivery" in quiet words, a provider's name as a mark. */
export function PaymentMark({ order }: { order: Pick<OrderBase, "paymentMethod" | "paymentTest" | "paidOnline" | "refundedOnline"> }) {
  const t = useT("orders");
  const label = paymentLabel(order.paymentMethod, t);
  if (!label) return null;
  const standing = paymentStanding(order);
  if (standing === "cash") return <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">{label}</span>;
  return (
    <span title={t(`payment.tip.${standing}`, { provider: label })} className="inline-flex max-w-full">
      <Badge tone={TONE[standing]} size="sm">
        <CreditCard size={11} aria-hidden="true" />
        {standing === "paid" ? label : `${label} · ${t(`payment.standing.${standing}`)}`}
      </Badge>
    </span>
  );
}
