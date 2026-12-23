import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Alert, Badge, Button, Card, Dialog, Field, Input, type BadgeTone } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { recordRefund } from "@/features/orders/api";
import { formatMoney } from "@/features/orders/model";
import { paymentLabel, refundable, refundError } from "@/features/orders/payment";
import type { OrderDetail, OrderPayment } from "@/features/orders/types";

const TONE: Record<OrderPayment["state"], BadgeTone> = { paid: "success", waiting: "info", creating: "info", failed: "critical", expired: "neutral" };

function RefundDialog({ orderId, payment, suggested, onClose, onDone }: { orderId: string; payment: OrderPayment; suggested: number; onClose: () => void; onDone: () => void | Promise<void> }) {
  const t = useT("orders");
  const common = useT("common");
  const locale = useLocale();
  const most = refundable(payment);
  const [value, setValue] = useState(String(suggested > 0 ? Math.min(suggested, most) : most));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(amount) && amount > 0 && amount <= most;
  const provider = paymentLabel(payment.provider, t)!;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await recordRefund(orderId, payment.id, { amount, refunded: payment.refunded });
      notify.success(t("payment.refund.saved"));
      onClose();
    } catch (cause) {
      setError(refundError(cause, t));
      setBusy(false);
    }
    await onDone();
  }

  return (
    <Dialog
      title={t("payment.refund.title")}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {common("cancel")}
          </Button>
          <Button type="button" onClick={() => void save()} disabled={!valid || busy}>
            {t("payment.refund.save")}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Alert tone="info">{t("payment.refund.moves_nothing", { provider })}</Alert>
        <Field label={t("payment.refund.amount")} error={valid || value.trim() === "" ? undefined : t("payment.refund.most", { amount: formatMoney(most, locale) })}>
          <Input type="number" inputMode="numeric" min="1" max={most} value={value} onChange={(event) => setValue(event.currentTarget.value)} />
        </Field>
        {error && (
          <Alert role="alert" tone="critical">
            {error}
          </Alert>
        )}
      </div>
    </Dialog>
  );
}

/** What was paid online, what is still owed back to the customer, and writing down that it was given back. */
export function OrderPaymentCard({ order, canRefund, onChanged }: { order: Pick<OrderDetail, "id" | "payments" | "toRefund">; canRefund: boolean; onChanged: () => void | Promise<void> }) {
  const t = useT("orders");
  const locale = useLocale();
  const [refunding, setRefunding] = useState<string | null>(null);
  const payments = order.payments ?? [];
  if (payments.length === 0) return null;
  const toRefund = order.toRefund ?? 0;
  const when = (at: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at));
  const asked = payments.find((payment) => payment.id === refunding);

  return (
    <Card title={t("payment.title")}>
      <div className="space-y-4">
        {toRefund > 0 && <Alert tone="warning">{t("payment.to_refund", { amount: formatMoney(toRefund, locale) })}</Alert>}
        <ul className="divide-y divide-border">
          {payments.map((payment) => (
            <li key={payment.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    <bdi>{paymentLabel(payment.provider, t)}</bdi>
                    <Badge tone={TONE[payment.state]} size="sm">
                      {t(`payment.state.${payment.state}`)}
                    </Badge>
                    {!payment.live && (
                      <Badge tone="warning" size="sm">
                        {t("payment.standing.test")}
                      </Badge>
                    )}
                  </p>
                  <time dateTime={payment.paidAt ?? payment.createdAt} className="mt-0.5 block text-xs text-muted-foreground">
                    {when(payment.paidAt ?? payment.createdAt)}
                  </time>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(payment.amount, locale)}</span>
              </div>
              {payment.state === "paid" && !payment.live && <p className="text-xs text-muted-foreground">{t("payment.test_help")}</p>}
              {payment.problem === "no_stock" || payment.problem === "mismatch" ? <Alert tone="critical">{t(`payment.problem.${payment.problem}`, { provider: paymentLabel(payment.provider, t)! })}</Alert> : null}
              <dl className="space-y-1 text-xs text-muted-foreground">
                {payment.payer && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0">{t("payment.paid_by")}</dt>
                    <dd className="min-w-0 text-end text-foreground">
                      {payment.payer.name && <bdi className="block break-words">{payment.payer.name}</bdi>}
                      {payment.payer.email && <span dir="ltr" className="block select-all break-all">{payment.payer.email}</span>}
                      {payment.payer.phone && <span dir="ltr" className="block select-all tabular-nums">{payment.payer.phone}</span>}
                    </dd>
                  </div>
                )}
                {(payment.storeFee ?? 0) > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt>{t("payment.fee")}</dt>
                    <dd className="tabular-nums">{formatMoney(payment.storeFee, locale)}</dd>
                  </div>
                )}
                {payment.refunded > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt>
                      {t("payment.given_back")}
                      {payment.refundedAt && <span className="block">{[when(payment.refundedAt), payment.refundedByName].filter(Boolean).join(" · ")}</span>}
                    </dt>
                    <dd className="font-medium tabular-nums text-foreground">{formatMoney(payment.refunded, locale)}</dd>
                  </div>
                )}
                {payment.reference && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0">{t("payment.reference")}</dt>
                    <dd dir="ltr" className="min-w-0 select-all truncate font-mono text-[0.6875rem]" title={payment.reference}>
                      {payment.reference}
                    </dd>
                  </div>
                )}
              </dl>
              {canRefund && refundable(payment) > 0 && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setRefunding(payment.id)}>
                  <Undo2 size={14} aria-hidden="true" className="rtl:-scale-x-100" />
                  {t("payment.refund.open")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {asked && <RefundDialog orderId={order.id} payment={asked} suggested={toRefund} onClose={() => setRefunding(null)} onDone={onChanged} />}
    </Card>
  );
}
