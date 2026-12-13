import type { ReactNode } from "react";
import { House, Mail, MapPin, Phone, Store, UserRound } from "lucide-react";
import { Card, InfoTip } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { communeLabel, wilayaLabel } from "@/lib/places";
import type { OrderDetail } from "@/features/orders/types";
import { COMMUNE_RECORD_MIN_PARCELS, deliveredRateOf } from "../../../../../cod-shared/orders/delivery-record";

interface OrderCustomerCardProps {
  order: Pick<
    OrderDetail,
    "customerName" | "phone" | "wilaya" | "commune" | "address" | "customerEmail" | "deliveryType" | "stationCode"
  > &
    Partial<Pick<OrderDetail, "wilayaId" | "communeId" | "customerId" | "customerRecord" | "communeRecord">
  >;
  /** Whether the name opens the customer's profile. */
  canOpenCustomer?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How the customer's orders went, in one line: their first order, or how many, delivered and returned; then their tags. */
function CustomerHistory({ record }: { record: NonNullable<OrderDetail["customerRecord"]> }) {
  const t = useT("orders");
  return (
    <>
      <p className="mt-1 text-xs text-muted-foreground" data-customer-record>
        {record.orders <= 1 ? (
          t("customer_record.first_order")
        ) : (
          <>
            {t("customer_record.orders", { count: record.orders })}
            {" · "}
            {t("customer_record.delivered", { count: record.delivered })}
            {record.returned > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-[var(--tone-critical-text)]">{t("customer_record.returned", { count: record.returned })}</span>
              </>
            )}
          </>
        )}
      </p>
      {record.tags.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          {record.tags.map((tag) => (
            <span key={tag.id} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-xs font-medium">
              <span className="size-2 rounded-sm" style={{ backgroundColor: tag.color }} aria-hidden="true" />
              <bdi>{tag.name}</bdi>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** How deliveries to the commune went lately, once enough parcels finished to say. */
function CommuneRecord({ record }: { record: NonNullable<OrderDetail["communeRecord"]> }) {
  const t = useT("orders");
  const rate = deliveredRateOf(record, COMMUNE_RECORD_MIN_PARCELS);
  if (rate === null) return null;
  return (
    <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-muted-foreground" data-commune-rate={rate}>
      {t("commune_record.delivered", { rate })}
      <InfoTip label={t("commune_record.label")}>
        {t("commune_record.tip", {
          months: t("commune_record.months", { count: Math.round(record.days / 30) }),
          delivered: t("customer_record.delivered", { count: record.delivered }),
          returned: t("customer_record.returned", { count: record.returned }),
        })}
      </InfoTip>
    </span>
  );
}

function Row({ label, children, muted = false }: { label: string; children: ReactNode; muted?: boolean }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 text-sm">
      <dt className="text-xs leading-5 text-muted-foreground">{label}</dt>
      <dd className={muted ? "text-muted-foreground" : "font-medium"}>{children}</dd>
    </div>
  );
}

/** Who the order is for, and where it goes: home or a stop desk, wilaya, commune and address, each on its own row. */
export function OrderCustomerCard({ order, canOpenCustomer = false }: OrderCustomerCardProps) {
  const t = useT("orders");
  const locale = useLocale();
  const wilaya = wilayaLabel(order.wilayaId, order.wilaya, locale);
  const commune = communeLabel(order.communeId, order.commune, locale);
  const desk = order.deliveryType === "stop_desk";
  const station = order.stationCode && !UUID.test(order.stationCode) ? order.stationCode : null;
  const address = order.address?.trim() || null;

  return (
    <Card title={t("detail.customer_info")}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <UserRound size={18} className="mt-0.5 text-muted-foreground" />
          <div>
            <p className="text-xs text-muted-foreground">
              {t("detail.name")}
            </p>
            <p className="mt-1 text-base font-semibold">
              {canOpenCustomer && order.customerId ? (
                <a href={`/customers/${encodeURIComponent(order.customerId)}`} className="underline-offset-4 hover:text-link hover:underline" aria-label={t("customer_record.open_customer", { name: order.customerName })}>
                  <bdi>{order.customerName}</bdi>
                </a>
              ) : (
                <bdi>{order.customerName}</bdi>
              )}
            </p>
            {order.customerRecord && <CustomerHistory record={order.customerRecord} />}
            <a
              href={`tel:${order.phone}`}
              className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-base font-semibold tabular-nums tracking-wide text-foreground transition-colors hover:bg-muted"
              dir="ltr"
              aria-label={t("detail.call", { phone: order.phone })}
            >
              <Phone size={15} aria-hidden="true" className="text-link" />
              {order.phone}
            </a>
            {order.customerEmail && (
              <a
                href={`mailto:${order.customerEmail}`}
                className="mt-1 flex items-center gap-1 text-sm text-link"
                dir="ltr"
              >
                <Mail size={13} />
                {order.customerEmail}
              </a>
            )}
          </div>
        </div>
        <div className="flex min-w-0 items-start gap-3">
          <MapPin size={18} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">
              {t("detail.destination")}
            </p>
            <p
              className={`mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold ${desk ? "bg-[var(--tone-info-bg)] text-[var(--tone-info-text)]" : "bg-muted text-foreground"}`}
              data-delivery-type={order.deliveryType}
            >
              {desk ? <Store size={14} aria-hidden="true" /> : <House size={14} aria-hidden="true" />}
              {desk ? t("form.delivery_type_desk") : t("form.delivery_type_home")}
              {desk && station && <span className="font-normal">· {t("detail.station", { code: station })}</span>}
            </p>
            <dl className="mt-3 space-y-1.5">
              <Row label={t("form.wilaya_label")} muted={!wilaya}>
                {wilaya ? (
                  <>
                    {order.wilayaId != null && <span className="tabular-nums text-muted-foreground">{String(order.wilayaId).padStart(2, "0")} · </span>}
                    <bdi>{wilaya}</bdi>
                  </>
                ) : (
                  t("detail.not_given")
                )}
              </Row>
              <Row label={t("form.commune_label")} muted={!commune}>
                {commune ? <bdi>{commune}</bdi> : t("detail.not_given")}
                {commune && order.communeRecord && <CommuneRecord record={order.communeRecord} />}
              </Row>
              {(!desk || address) && (
                <Row label={t("form.address_label")} muted={!address}>
                  {address ? <bdi>{address}</bdi> : t("detail.not_given")}
                </Row>
              )}
            </dl>
          </div>
        </div>
      </div>
    </Card>
  );
}
