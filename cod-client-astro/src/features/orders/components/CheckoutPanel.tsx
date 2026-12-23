import { useState, type ReactNode } from "react";
import { MessageCircle, Phone, RotateCcw, ShoppingBag, Trash2, UserX } from "lucide-react";
import { Alert, Button, Dialog, Field, LinkButton, Select, Textarea } from "@/components/ui";
import { MemberAvatar } from "@/features/team/components/MemberAvatar";
import { useStoreSummary } from "@/features/settings/useStoreSummary";
import { useLocale, useT } from "@/i18n/react";
import { communeLabel, wilayaLabel } from "@/lib/places";
import { abandonedBasketView, formatMoney } from "@/features/orders/model";
import { canBecomeOrder, orderFromCheckout, recoveryChat } from "@/features/orders/recovery";
import { CheckoutState, lastContact } from "@/features/orders/components/CheckoutState";
import type { AbandonedOrder, CheckoutStatus, ContactChannel, FollowUpMember } from "@/features/orders/types";

const MAX_NOTE = 1000;

export interface CheckoutPanelProps {
  checkout: AbandonedOrder;
  members: FollowUpMember[];
  /** Whether the person may follow it up, and make its order. */
  canManage: boolean;
  canOrder: boolean;
  busy: boolean;
  onContact: (channel: ContactChannel) => void;
  onChange: (changes: { status?: CheckoutStatus; note?: string; assigneeId?: string | null }) => void;
  onDelete: () => void;
  onClose: () => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** One abandoned checkout, with everything a member needs on the phone: what the shopper wanted, where to, what was said before, and the order to make. */
export function CheckoutPanel({ checkout, members, canManage, canOrder, busy, onContact, onChange, onDelete, onClose }: CheckoutPanelProps) {
  const t = useT("orders");
  const common = useT("common");
  const locale = useLocale();
  const store = useStoreSummary();
  const [note, setNote] = useState(checkout.note ?? "");
  const basket = abandonedBasketView(checkout);
  const chat = recoveryChat(checkout, store);
  const contact = lastContact(checkout, t, locale);
  const place = [communeLabel(checkout.communeId, checkout.communeName, locale), wilayaLabel(checkout.wilayaId, checkout.wilayaName, locale)].filter(Boolean).join(locale === "ar" ? "، " : ", ");
  const open = canBecomeOrder(checkout);
  const noteChanged = note.trim() !== (checkout.note ?? "");
  const lines =
    basket.kind === "unknown"
      ? []
      : basket.kind === "product"
        ? [{ key: "product", productName: basket.productName, variantLabel: basket.variantLabel, quantity: null, total: null }]
        : basket.lines.map((line, index) => ({ ...line, total: checkout.items![index]!.unitPrice * line.quantity }));

  return (
    <Dialog
      title={<bdi>{checkout.customerName}</bdi>}
      description={<bdi dir="ltr" className="tabular-nums">{checkout.phone}</bdi>}
      onClose={onClose}
      placement="end"
      footer={
        <div className="flex w-full flex-wrap gap-2 [&>*]:flex-1">
          <LinkButton variant="secondary" href={`tel:${checkout.phone}`} onClick={() => canManage && onContact("call")}>
            <Phone size={15} aria-hidden="true" />
            {t("abandoned.call")}
          </LinkButton>
          {chat && (
            <LinkButton variant="secondary" href={chat} target="_blank" rel="noopener noreferrer" onClick={() => canManage && onContact("whatsapp")}>
              <MessageCircle size={15} aria-hidden="true" />
              {t("abandoned.contact.whatsapp")}
            </LinkButton>
          )}
          {open
            ? canManage && canOrder && (
                <LinkButton href={orderFromCheckout(checkout.id)} className="max-sm:basis-full">
                  <ShoppingBag size={15} aria-hidden="true" />
                  {t("abandoned.create_order")}
                </LinkButton>
              )
            : checkout.convertedOrderId && (
                <LinkButton href={`/orders/${checkout.convertedOrderId}`} className="max-sm:basis-full">
                  {t("abandoned.open_order")}
                </LinkButton>
              )}
        </div>
      }
    >
      <div className="space-y-5">
        <CheckoutState checkout={checkout} withContact={false} />
        {open && checkout.orderedSince && (
          <Alert tone="info">
            <span>{t("abandoned.ordered_since_help", { number: checkout.orderedSince.orderNumber })}</span>
          </Alert>
        )}

        {open && !checkout.orderedSince && checkout.leftAgain && (
          <Alert tone="info">
            <span>{t("abandoned.older_try_help")}</span>
          </Alert>
        )}

        <section>
          <h3 className="text-sm font-semibold">{t("abandoned.basket_title")}</h3>
          {lines.length === 0 ? (
            <p className="mt-1.5 text-sm text-muted-foreground">{t("abandoned.basket_unknown")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-[16px] bg-muted/60 px-4">
              {lines.map((line) => (
                <li key={line.key} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    {line.quantity !== null && <span className="me-1.5 tabular-nums text-muted-foreground">{line.quantity}×</span>}
                    <bdi className="font-medium">{line.productName}</bdi>
                    {line.variantLabel && <bdi className="block text-xs text-muted-foreground">{line.variantLabel}</bdi>}
                  </span>
                  {line.total !== null && <span className="shrink-0 tabular-nums">{formatMoney(line.total, locale)}</span>}
                </li>
              ))}
              {checkout.price !== null && (
                <li className="flex items-baseline justify-between gap-3 py-2.5 text-sm font-semibold">
                  <span>{t("abandoned.table.basket")}</span>
                  <span className="tabular-nums">{formatMoney(checkout.price, locale)}</span>
                </li>
              )}
            </ul>
          )}
        </section>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label={t("abandoned.left")}>{new Date(checkout.abandonedAt ?? checkout.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</Fact>
          <Fact label={t("detail.destination")}>
            {place || t("detail.not_given")}
            {checkout.deliveryType && <span className="block text-xs font-normal text-muted-foreground">{checkout.deliveryType === "stop_desk" ? t("form.delivery_type_desk") : t("form.delivery_type_home")}</span>}
          </Fact>
          {checkout.recoveryAttempts > 0 && <Fact label={t("abandoned.contacts")}>{t("abandoned.contact_count", { count: checkout.recoveryAttempts })}</Fact>}
          {contact && <Fact label={t("abandoned.last_contact")}>{contact}</Fact>}
        </dl>

        {canManage && members.length > 1 && (
          <Field label={t("abandoned.assignee")}>
            <Select
              value={checkout.assigneeId ?? ""}
              disabled={busy}
              onChange={(event) => onChange({ assigneeId: event.currentTarget.value || null })}
              mark={(userId) => {
                const member = members.find((one) => one.userId === userId);
                return member && <MemberAvatar userId={userId} name={member.name} className="size-5 text-[10px]" />;
              }}
            >
              <option value="">{t("abandoned.nobody")}</option>
              {checkout.assigneeId && !members.some((member) => member.userId === checkout.assigneeId) && <option value={checkout.assigneeId}>{checkout.assigneeName}</option>}
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {canManage ? (
          <div>
            <Field label={t("abandoned.note")}>
              <Textarea value={note} maxLength={MAX_NOTE} rows={3} onChange={(event) => setNote(event.currentTarget.value)} placeholder={t("abandoned.note_placeholder")} />
            </Field>
            {noteChanged && (
              <div className="mt-2 flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setNote(checkout.note ?? "")} disabled={busy}>
                  {common("cancel")}
                </Button>
                <Button type="button" size="sm" onClick={() => onChange({ note: note.trim() })} disabled={busy}>
                  {t("abandoned.save_note")}
                </Button>
              </div>
            )}
          </div>
        ) : (
          checkout.note && (
            <dl>
              <Fact label={t("abandoned.note")}>
                <span className="whitespace-pre-wrap">{checkout.note}</span>
              </Fact>
            </dl>
          )
        )}

        {canManage && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            {(checkout.status === "abandoned" || checkout.status === "contacted") && (
              <Button type="button" size="sm" variant="outline" onClick={() => onChange({ status: "lost" })} disabled={busy}>
                <UserX size={14} aria-hidden="true" />
                {t("abandoned.mark_lost")}
              </Button>
            )}
            {(checkout.status === "contacted" || checkout.status === "lost") && (
              <Button type="button" size="sm" variant="outline" onClick={() => onChange({ status: "abandoned" })} disabled={busy}>
                <RotateCcw size={14} aria-hidden="true" />
                {t("abandoned.put_back")}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" className="ms-auto text-destructive" onClick={onDelete} disabled={busy}>
              <Trash2 size={14} aria-hidden="true" />
              {common("delete")}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
