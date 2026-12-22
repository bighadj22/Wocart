import type { ReactNode } from "react";
import { House, Mail, MapPin, MessageCircle, Phone, Store } from "lucide-react";
import { Card, InfoTip, LinkButton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { communeLabel, wilayaLabel } from "@/lib/places";
import { OftenReturns } from "@/features/customers/components/OftenReturns";
import type { OrderDetail } from "@/features/orders/types";
import { COMMUNE_RECORD_MIN_PARCELS, deliveredRateOf } from "../../../../../cod-shared/orders/delivery-record";

interface OrderCustomerCardProps {
  order: Pick<
    OrderDetail,
    "customerName" | "phone" | "wilaya" | "commune" | "address" | "customerEmail" | "deliveryType" | "stationCode"
  > &
    Partial<Pick<OrderDetail, "wilayaId" | "communeId" | "customerId" | "customerRecord" | "communeRecord">
  >;
  /** Opens a chat with the customer; none when their number is on no WhatsApp. */
  chat?: string | null;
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
            <span key={tag.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-xs font-medium">
              <span className="size-2 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden="true" />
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

function Row({ label, children, muted = false, wide = false }: { label: string; children: ReactNode; muted?: boolean; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 text-sm ${muted ? "text-muted-foreground" : "font-medium"}`}>{children}</dd>
    </div>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase() || "?";
}

/** Who the order is for, a call or a WhatsApp message one tap away; then where it goes: home or a stop desk, wilaya, commune and address. */
export function OrderCustomerCard({ order, chat = null, canOpenCustomer = false }: OrderCustomerCardProps) {
  const t = useT("orders");
  const locale = useLocale();
  const wilaya = wilayaLabel(order.wilayaId, order.wilaya, locale);
  const commune = communeLabel(order.communeId, order.commune, locale);
  const desk = order.deliveryType === "stop_desk";
  const station = order.stationCode && !UUID.test(order.stationCode) ? order.stationCode : null;
  const address = order.address?.trim() || null;

  return (
    <Card title={t("detail.customer_info")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground" aria-hidden="true">
          {initials(order.customerName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold leading-6">
            {canOpenCustomer && order.customerId ? (
              <a href={`/customers/${encodeURIComponent(order.customerId)}`} className="underline-offset-4 hover:text-link hover:underline" aria-label={t("customer_record.open_customer", { name: order.customerName })}>
                <bdi>{order.customerName}</bdi>
              </a>
            ) : (
              <bdi>{order.customerName}</bdi>
            )}
            <OftenReturns record={order.customerRecord} />
          </p>
          {order.customerRecord && <CustomerHistory record={order.customerRecord} />}
          {order.customerEmail && (
            <a href={`mailto:${order.customerEmail}`} className="mt-1 flex items-center gap-1 text-sm text-link" dir="ltr">
              <Mail size={13} />
              {order.customerEmail}
            </a>
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          <a
            href={`tel:${order.phone}`}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-base font-semibold tabular-nums tracking-wide text-foreground transition-colors hover:bg-subtle"
            dir="ltr"
            aria-label={t("detail.call", { phone: order.phone })}
          >
            <Phone size={15} aria-hidden="true" className="text-link" />
            {order.phone}
          </a>
          {chat && (
            <LinkButton variant="secondary" className="h-10" href={chat} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={15} aria-hidden="true" className="text-link" />
              {t("detail.whatsapp")}
            </LinkButton>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-[16px] bg-muted/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <MapPin size={14} aria-hidden="true" />
            {t("detail.destination")}
          </p>
          <p
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${desk ? "bg-[var(--tone-info-bg)] text-[var(--tone-info-text)]" : "bg-card text-foreground"}`}
            data-delivery-type={order.deliveryType}
          >
            {desk ? <Store size={14} aria-hidden="true" /> : <House size={14} aria-hidden="true" />}
            {desk ? t("form.delivery_type_desk") : t("form.delivery_type_home")}
            {desk && station && <span className="font-normal">· {t("detail.station", { code: station })}</span>}
          </p>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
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
            <Row label={t("form.address_label")} muted={!address} wide>
              {address ? <bdi>{address}</bdi> : t("detail.not_given")}
            </Row>
          )}
        </dl>
      </div>
    </Card>
  );
}
