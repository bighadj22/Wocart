import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { setLineReturn } from "@/features/orders/api";
import { deliveryLabel, formatMoney, lineBeforeCoupon, lineReturnError, lineReturnNote, offerLineLabel, orderTotal, subtotalBeforeCoupon } from "@/features/orders/model";
import { leftToCollect, paymentLabel } from "@/features/orders/payment";
import type { OrderDetail, OrderProduct } from "@/features/orders/types";
import type { Locale } from "@/i18n/config";
import { ProductThumbnail } from "@/features/products/components/ProductThumbnail";
import { OrderMarginRow } from "./OrderMarginRow";

function RefusedUnits({ orderId, line, onChanged }: { orderId: string; line: OrderProduct; onChanged: () => void | Promise<void> }) {
  const t = useT("orders");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(line.returnedQuantity));
  const [busy, setBusy] = useState(false);
  const quantity = Number(value);
  const valid = Number.isInteger(quantity) && quantity >= 0 && quantity <= line.quantity;

  async function save() {
    setBusy(true);
    try {
      await setLineReturn(orderId, line.id, quantity);
      notify.success(t("refused.saved", { count: quantity, product: line.productName }));
      setEditing(false);
      await onChanged();
    } catch (cause) {
      notify.error(lineReturnError(cause, t));
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="mt-1 text-xs font-semibold text-link underline-offset-4 hover:underline">
        {line.returnedQuantity > 0 ? t("refused.change") : t("refused.record")}
      </button>
    );
  }
  return (
    <div className="mt-2 flex items-center gap-2">
      <Input type="number" min="0" max={line.quantity} value={value} onChange={(event) => setValue(event.currentTarget.value)} aria-label={t("refused.units")} className="h-8 w-20" />
      <span className="text-xs text-muted-foreground">{t("refused.of", { count: line.quantity })}</span>
      <Button type="button" size="sm" disabled={!valid || busy} onClick={() => void save()}>
        {t("refused.save")}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
        {t("ship.close")}
      </Button>
    </div>
  );
}

/** What the customer ordered — and, once delivered, what they kept back at the door; once cancelled or back, what went back to stock. */
export function OrderProductsCard({
  order,
  locale,
  canRecordRefused,
  canOpenProducts,
  onChanged,
  onEdit,
}: {
  order: Pick<OrderDetail, "id" | "stage" | "products" | "price" | "deliveryFee" | "couponCode" | "couponDiscount" | "deliveryOfferId" | "deliveryOfferName" | "margin" | "codAmount" | "paymentMethod" | "paidOnline" | "refundedOnline"> & { shipment?: Pick<NonNullable<OrderDetail["shipment"]>, "codAmount"> | null };
  locale: Locale;
  canRecordRefused: boolean;
  /** Whether a line's name opens its product. */
  canOpenProducts: boolean;
  onChanged: () => void | Promise<void>;
  /** Given while the lines can still change: before the handoff, on an order not cancelled. */
  onEdit?: () => void;
}) {
  const t = useT("orders");
  const paidOnline = order.paidOnline ?? 0;
  const refunded = order.refundedOnline ?? 0;

  return (
    <Card
      title={t("form.products_section")}
      action={
        onEdit && (
          <Button type="button" size="sm" variant="secondary" onClick={onEdit}>
            <Pencil size={14} aria-hidden="true" />
            {t("lines_edit.open")}
          </Button>
        )
      }
    >
      <div className="divide-y divide-border">
        {order.products.map((product) => {
          const free = product.reward;
          const offered = lineBeforeCoupon(product);
          const offerLabel = offerLineLabel(product, t);
          const returned = lineReturnNote(order.stage, product, t);
          return (
            <div key={product.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <ProductThumbnail image={product.image} size="md" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {canOpenProducts && product.productId ? (
                    <a href={`/products/${encodeURIComponent(product.productId)}`} className="underline-offset-4 hover:text-link hover:underline">
                      <bdi>{product.productName}</bdi>
                    </a>
                  ) : (
                    <bdi>{product.productName}</bdi>
                  )}
                </p>
                {(product.variantLabel || product.sku) && (
                  <p className="text-xs text-muted-foreground">
                    {product.variantLabel && <bdi>{product.variantLabel}</bdi>}
                    {product.variantLabel && product.sku && " · "}
                    {product.sku && <span dir="ltr" className="font-mono text-[0.6875rem] tracking-tight">{product.sku}</span>}
                  </p>
                )}
                {offerLabel && <p className="mt-1 text-xs font-medium text-success">{offerLabel}</p>}
                {product.discount > 0 && (
                  <p className="mt-1 text-xs font-medium text-success">{t("detail.line_coupon", { amount: formatMoney(product.discount, locale) })}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {product.quantity} × {free ? t("form.free") : formatMoney(offered.unit, locale)}
                </p>
                {returned && (
                  <p className={`mt-1 text-xs ${returned.refused ? "font-semibold text-[var(--tone-critical-text)]" : "text-muted-foreground"}`}>{returned.text}</p>
                )}
                {canRecordRefused && <RefusedUnits orderId={order.id} line={product} onChanged={onChanged} />}
              </div>
              <span className={`text-sm tabular-nums ${free ? "text-success" : ""}`}>{free ? "-" : formatMoney(offered.total, locale)}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>{t("detail.subtotal")}</span>
          <span className="tabular-nums">{formatMoney(subtotalBeforeCoupon(order), locale)}</span>
        </div>
        {order.couponCode && (order.couponDiscount > 0 || order.deliveryFee === 0) && (
          <div className="flex justify-between text-success">
            <span>{t("detail.coupon_row", { code: order.couponCode })}</span>
            <span className="tabular-nums">{order.couponDiscount > 0 ? formatMoney(-order.couponDiscount, locale) : t("detail.coupon_free_delivery")}</span>
          </div>
        )}
        <div className="flex justify-between text-muted-foreground">
          <span>{t("detail.delivery_fee")}</span>
          <span className={order.deliveryFee === 0 ? "text-success" : "tabular-nums"}>{deliveryLabel(order, t, locale)}</span>
        </div>
        <div className="flex justify-between border-t border-border pt-3 font-semibold">
          <span>{t("detail.total_price")}</span>
          <span className="tabular-nums">{formatMoney(orderTotal(order), locale)}</span>
        </div>
        {paidOnline > 0 && (
          <>
            <div className="flex justify-between text-success">
              <span>{t("payment.paid_with", { provider: paymentLabel(order.paymentMethod, t)! })}</span>
              <span className="tabular-nums">{formatMoney(-paidOnline, locale)}</span>
            </div>
            {refunded > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>{t("payment.given_back")}</span>
                <span className="tabular-nums">{formatMoney(refunded, locale)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold">
              <span>{t("payment.at_the_door")}</span>
              <span className="tabular-nums">{formatMoney(order.shipment?.codAmount ?? leftToCollect(order), locale)}</span>
            </div>
          </>
        )}
        {order.margin && <OrderMarginRow margin={order.margin} locale={locale} />}
      </div>
    </Card>
  );
}
