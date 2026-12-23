import { useState } from "react";
import { AlertTriangle, Check, Coins, Trash2 } from "lucide-react";
import { Alert, Button, Dialog, Field, IconButton, Input, Select, useConfirmDialog } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { formatIn, signOf } from "@/lib/money";
import { notify } from "@/lib/notify";
import { formatStoreDay, storeDay } from "@/lib/store-time";
import { parseAmount } from "@/features/finance/model";
import { removeRealCost, setRealCost } from "../api";
import { adsError, dinarsPerUnit, paidInDinars, plausibleRealCost } from "../model";
import type { AdAccount, AdAccountRealCost } from "../types";

const CARD_CURRENCIES = ["EUR", "USD", "DZD"] as const;
type CardCurrency = (typeof CARD_CURRENCIES)[number];
const MAX_TOP_UP = 1_000_000_000;

/**
 * What an ad account's spend really costs the merchant, from one top-up as
 * their card statement shows it: what Meta charged, what the card was
 * charged, and what each euro or dollar on the card cost them. From its day
 * on, the Ads page counts that account's spend at it; earlier days keep
 * theirs, and one entered by mistake is removed.
 */
export function RealCostSheet({ account, costs, canManage, onClose, onChanged }: { account: AdAccount; costs: AdAccountRealCost[]; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const t = useT("ads");
  const common = useT("common");
  const locale = useLocale();
  const confirm = useConfirmDialog();
  const [chargedText, setChargedText] = useState("");
  const [cardText, setCardText] = useState("");
  const [cardCurrency, setCardCurrency] = useState<CardCurrency>("EUR");
  const [unitText, setUnitText] = useState("");
  const [validFrom, setValidFrom] = useState(storeDay());
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const charged = parseAmount(chargedText, MAX_TOP_UP);
  const card = parseAmount(cardText, MAX_TOP_UP);
  const unit = cardCurrency === "DZD" ? null : parseAmount(unitText, 100_000);
  const paid = card === null ? null : paidInDinars(card, cardCurrency, unit);
  const perUnit = charged === null ? null : dinarsPerUnit(charged, paid);
  const history = costs.filter((cost) => cost.accountId === account.accountId).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const sign = signOf(account.currency);

  async function save() {
    setShowErrors(true);
    if (charged === null || paid === null) return;
    setBusy(true);
    setError(null);
    try {
      await setRealCost(account.accountId, { validFrom, charged, paidDzd: paid });
      notify.success(t("real_cost.saved", { name: account.name }));
      onChanged();
      onClose();
    } catch (cause) {
      setError(adsError(cause, t));
    } finally {
      setBusy(false);
    }
  }

  async function remove(cost: AdAccountRealCost) {
    const ok = await confirm({ title: t("real_cost.remove_title"), description: t("real_cost.remove_body"), confirmLabel: t("real_cost.remove"), tone: "danger" });
    if (!ok) return;
    try {
      await removeRealCost(account.accountId, cost.id);
      notify.success(t("real_cost.removed"));
      onChanged();
      onClose();
    } catch (cause) {
      setError(adsError(cause, t));
    }
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      placement="end"
      title={t("real_cost.title", { name: account.name })}
      icon={<Coins size={17} aria-hidden="true" />}
      footer={
        canManage ? (
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
              {common("cancel")}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void save()}>
              <Check size={15} aria-hidden="true" />
              {busy ? common("saving") : t("real_cost.save")}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-muted-foreground">{t("real_cost.intro", { currency: sign })}</p>
        {error && (
          <Alert tone="critical" role="alert">
            {error}
          </Alert>
        )}

        {canManage && (
          <>
            <Field label={t("real_cost.charged")} hint={t("real_cost.charged_hint")} error={showErrors && charged === null ? t("real_cost.amount_error") : undefined}>
              <div className="flex items-center gap-2">
                <Input value={chargedText} onChange={(event) => setChargedText(event.currentTarget.value)} inputMode="decimal" dir="ltr" placeholder="1000" autoFocus />
                <span className="w-10 shrink-0 text-sm font-medium text-muted-foreground">{sign}</span>
              </div>
            </Field>

            <Field label={t("real_cost.card")} hint={t("real_cost.card_hint")} error={showErrors && card === null ? t("real_cost.amount_error") : undefined}>
              <div className="flex items-center gap-2">
                <Input value={cardText} onChange={(event) => setCardText(event.currentTarget.value)} inputMode="decimal" dir="ltr" placeholder="6.69" />
                <Select aria-label={t("real_cost.card_currency")} value={cardCurrency} onChange={(event) => setCardCurrency(event.currentTarget.value as CardCurrency)} wrapperClassName="w-24 shrink-0">
                  {CARD_CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>
                      {signOf(currency)}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>

            {cardCurrency !== "DZD" && (
              <Field label={t("real_cost.unit", { currency: signOf(cardCurrency) })} hint={t("real_cost.unit_hint", { currency: signOf(cardCurrency) })} error={showErrors && unit === null ? t("real_cost.amount_error") : undefined}>
                <div className="flex items-center gap-2">
                  <Input value={unitText} onChange={(event) => setUnitText(event.currentTarget.value)} inputMode="decimal" dir="ltr" placeholder="280" />
                  <span className="w-10 shrink-0 text-sm font-medium text-muted-foreground">{signOf("DZD")}</span>
                </div>
              </Field>
            )}

            <section aria-live="polite" className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
              {charged !== null && paid !== null && perUnit !== null ? (
                <>
                  <p className="text-muted-foreground">{t("real_cost.sum", { charged: formatIn(charged, account.currency, locale), paid: formatIn(paid, "DZD", locale) })}</p>
                  <p className="mt-1 font-semibold text-foreground">{t("real_cost.result", { unit: formatIn(1, account.currency, locale), value: formatIn(perUnit, "DZD", locale, 3) })}</p>
                  {!plausibleRealCost(account.currency, perUnit) && (
                    <p className="mt-2 flex items-start gap-2 text-tone-warning-text">
                      <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                      {t("real_cost.unusual")}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">{t("real_cost.waiting")}</p>
              )}
            </section>

            <Field label={t("real_cost.from")} hint={t("real_cost.from_hint")}>
              <Input type="date" value={validFrom} max={storeDay()} onChange={(event) => setValidFrom(event.currentTarget.value)} />
            </Field>
          </>
        )}

        <section aria-labelledby="real-cost-history">
          <h3 id="real-cost-history" className="text-xs font-semibold text-muted-foreground">
            {t("real_cost.history")}
          </h3>
          {history.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("real_cost.history_empty", { currency: sign })}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
              {history.map((cost) => (
                <li key={cost.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block text-foreground">{t("real_cost.line", { unit: formatIn(1, account.currency, locale), value: formatIn(cost.dinarsPerUnit, "DZD", locale, 3), date: formatStoreDay(cost.validFrom, locale) })}</span>
                    <span className="block text-xs text-muted-foreground">{t("real_cost.sum", { charged: formatIn(cost.charged, account.currency, locale), paid: formatIn(cost.paidDzd, "DZD", locale) })}</span>
                  </span>
                  {canManage && (
                    <IconButton type="button" onClick={() => void remove(cost)} aria-label={t("real_cost.remove")} title={t("real_cost.remove")}>
                      <Trash2 size={15} aria-hidden="true" />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  );
}
