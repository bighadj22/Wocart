import { Badge } from "@/components/ui";
import { useT } from "@/i18n/react";
import { isRiskyRecord, type DeliveryRecord } from "../../../../../cod-shared/orders/delivery-record";

/** The mark of a customer who sends back so many parcels that the merchant should think before shipping another; nothing for the others. */
export function OftenReturns({ record }: { record: Pick<DeliveryRecord, "delivered" | "returned"> | undefined }) {
  const t = useT("customers");
  if (!record || !isRiskyRecord(record)) return null;
  return (
    <span className="inline-flex" data-often-returns title={t("returns.record", { returned: record.returned, delivered: record.delivered })}>
      <Badge tone="critical" size="sm">
        {t("returns.often")}
      </Badge>
    </span>
  );
}
