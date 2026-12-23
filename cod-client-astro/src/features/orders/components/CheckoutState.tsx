import { CreditCard } from "lucide-react";
import { useLocale, useT } from "@/i18n/react";
import { Badge, type BadgeTone } from "@/components/ui";
import { relativeTime } from "@/lib/relative-time";
import { paymentLabel } from "@/features/orders/payment";
import type { AbandonedOrder, CheckoutStatus } from "@/features/orders/types";

const TONE: Record<CheckoutStatus, BadgeTone> = {
  pending: "neutral",
  abandoned: "warning",
  contacted: "info",
  converted: "success",
  lost: "neutral",
};

/** The last time the store reached out: how, when, and by whom. */
export function lastContact(checkout: AbandonedOrder, t: ReturnType<typeof useT>, locale: ReturnType<typeof useLocale>): string | null {
  if (!checkout.lastRecoveryAt) return null;
  const when = relativeTime(checkout.lastRecoveryAt, locale);
  const how = checkout.lastRecoveryChannel ? t(`abandoned.contact.${checkout.lastRecoveryChannel}`) : t("abandoned.contact.other");
  return [how, when, checkout.lastRecoveryByName].filter(Boolean).join(" · ");
}

/** Where a checkout stands, then the one fact that matters there: its order, the order placed since, or the last contact. */
export function CheckoutState({ checkout, withContact = true }: { checkout: AbandonedOrder; withContact?: boolean }) {
  const t = useT("orders");
  const locale = useLocale();
  const { status, convertedOrderId, convertedOrderNumber, orderedSince, leftAgain } = checkout;
  const older = status === "abandoned" && !orderedSince && Boolean(leftAgain);
  const provider = convertedOrderId ? null : paymentLabel(checkout.paymentMethod, t);
  const link = (id: string, label: string) => (
    <a href={`/orders/${id}`} className="block max-w-full truncate text-xs font-medium text-link underline-offset-2 hover:underline">
      {label}
    </a>
  );
  const contact = withContact && status !== "abandoned" ? lastContact(checkout, t, locale) : null;
  return (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1">
        {older ? (
          <span title={t("abandoned.older_try_help")} className="inline-flex">
            <Badge tone="neutral">{t("abandoned.older_try")}</Badge>
          </span>
        ) : (
          <Badge tone={TONE[status]}>{t(`abandoned.status.${status}`)}</Badge>
        )}
        {provider && (
          <span title={t("payment.unpaid_tip", { provider })} className="inline-flex">
            <Badge tone="neutral">
              <CreditCard size={12} aria-hidden="true" />
              {t("payment.unpaid", { provider })}
            </Badge>
          </span>
        )}
      </span>
      {convertedOrderId && convertedOrderNumber ? (
        link(convertedOrderId, t("abandoned.recovered_order", { number: convertedOrderNumber }))
      ) : orderedSince ? (
        link(orderedSince.id, t("abandoned.ordered_since", { number: orderedSince.orderNumber }))
      ) : contact ? (
        <span className="block max-w-full truncate text-xs text-muted-foreground">{contact}</span>
      ) : null}
    </span>
  );
}
