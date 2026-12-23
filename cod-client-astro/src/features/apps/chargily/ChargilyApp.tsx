import { useEffect, useState } from "react";
import { Check, CreditCard, Eye, EyeOff } from "lucide-react";
import { Alert, Badge, Button, Input, SwitchField } from "@/components/ui";
import { useT } from "@/i18n/react";
import { FEE_PAYERS } from "../../../../../cod-shared/payments/model";
import { getChargilyApp, saveChargilyApp, testChargilyKey } from "@/features/apps/chargily/api";
import type { ChargilyKeyCheck, ChargilySetup, FeePayer } from "@/features/apps/chargily/types";
import { TagNotes } from "@/features/apps/components/TagNotes";
import { paymentAppError } from "@/features/apps/payment-errors";
import type { AppBodyProps } from "@/features/apps/types";
import { FieldRow, SettingsSection } from "@/features/settings/components/SettingsSection";

/** The Chargily App: shoppers pay the whole order online. Who pays Chargily's fee has no answer until the merchant gives one. */
export default function ChargilyApp({ canManage, onSaved }: AppBodyProps) {
  const t = useT("apps");
  const common = useT("common");
  const [setup, setSetup] = useState<ChargilySetup | null>(null);
  const [unread, setUnread] = useState(false);
  const [secretKey, setSecretKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [feePayer, setFeePayer] = useState<FeePayer | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [confirmPaidOrders, setConfirmPaidOrders] = useState(true);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<ChargilyKeyCheck | { failed: string } | null>(null);

  function show(next: ChargilySetup) {
    setSetup(next);
    setFeePayer(next.feePayer);
    setEnabled(next.enabled);
    setConfirmPaidOrders(next.confirmPaidOrders);
  }

  useEffect(() => {
    let alive = true;
    getChargilyApp()
      .then((data) => alive && data && show(data))
      .catch(() => alive && setUnread(true));
    return () => {
      alive = false;
    };
  }, []);

  async function handleSave() {
    if (!secretKey.trim() && !setup) throw new Error(t("chargily.key_required"));
    if (!feePayer) throw new Error(t("chargily.fee_required"));
    try {
      show(await saveChargilyApp({ secretKey: secretKey.trim() || undefined, feePayer, enabled, confirmPaidOrders }));
    } catch (error) {
      throw paymentAppError(error, t);
    }
    setSecretKey("");
    setCheck(null);
    onSaved();
  }

  async function handleTest() {
    setChecking(true);
    setCheck(null);
    try {
      setCheck(await testChargilyKey(secretKey.trim() || undefined));
    } catch (error) {
      setCheck({ failed: paymentAppError(error, t).message });
    } finally {
      setChecking(false);
    }
  }

  if (unread) {
    return (
      <Alert role="alert" tone="critical">
        {common("load_failed")}
      </Alert>
    );
  }

  const works = check !== null && "ok" in check && check.ok;
  return (
    <div className="space-y-5">
      {setup && !setup.live && setup.enabled && <Alert tone="warning">{t("chargily.test_mode")}</Alert>}
      <SettingsSection icon={CreditCard} title={t("chargily.title")} subtitle={t("chargily.subtitle")} savedAt={setup?.updatedAt} onSave={handleSave} readOnly={!canManage}>
        {!setup && (
          <ol className="list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
            <li>{t("chargily.step_1")}</li>
            <li>{t("chargily.step_2")}</li>
            <li>{t("chargily.step_3")}</li>
          </ol>
        )}

        <SwitchField label={t("chargily.enabled_label")} help={t("chargily.enabled_hint")} checked={enabled} onChange={setEnabled} />

        <FieldRow label={t("chargily.key_label")} help={t("chargily.key_hint")}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div dir="ltr" className="relative min-w-0 flex-1">
              <Input
                type={showKey ? "text" : "password"}
                dir="ltr"
                value={secretKey}
                onChange={(event) => {
                  setSecretKey(event.currentTarget.value);
                  setCheck(null);
                }}
                placeholder={setup?.secretKeyMasked ?? "live_sk_…"}
                aria-label={t("chargily.key_label")}
                autoComplete="off"
                spellCheck={false}
                className="pe-10"
              />
              <button
                type="button"
                onClick={() => setShowKey((current) => !current)}
                tabIndex={-1}
                aria-label={showKey ? t("secret.hide") : t("secret.reveal")}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <Button type="button" variant="secondary" onClick={() => void handleTest()} disabled={checking || (!secretKey.trim() && !setup)}>
              {checking ? t("chargily.checking") : t("chargily.check")}
            </Button>
          </div>
          {check ? (
            <p role="status" className={`text-xs font-medium ${works ? "text-[var(--tone-success-text)]" : "text-destructive"}`}>
              {"failed" in check ? check.failed : check.ok ? t(check.live ? "chargily.check_live" : "chargily.check_test") : t("chargily.errors.PAYMENT_KEY_REFUSED")}
            </p>
          ) : (
            setup && (
              <Badge tone={setup.live ? "success" : "warning"} size="sm">
                {t(setup.live ? "chargily.live_key" : "chargily.test_key")}
              </Badge>
            )
          )}
        </FieldRow>

        <FieldRow label={t("chargily.fee_label")} help={t("chargily.fee_hint")}>
          <div role="radiogroup" aria-label={t("chargily.fee_label")} className="grid gap-2 sm:grid-cols-3">
            {FEE_PAYERS.map((payer) => (
              <button
                key={payer}
                type="button"
                role="radio"
                aria-checked={feePayer === payer}
                onClick={() => setFeePayer(payer)}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-start transition-colors ${feePayer === payer ? "border-primary bg-primary/10" : "border-border hover:bg-muted"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{t(`chargily.fee.${payer}`)}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{t(`chargily.fee.${payer}_hint`)}</span>
                </span>
                {feePayer === payer && <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />}
              </button>
            ))}
          </div>
        </FieldRow>

        <SwitchField label={t("chargily.confirm_label")} help={t("chargily.confirm_hint")} checked={confirmPaidOrders} onChange={setConfirmPaidOrders} />
      </SettingsSection>
      <TagNotes notes={[t("chargily.note_whole"), t("chargily.note_unpaid"), t("chargily.note_cash"), t("chargily.note_email"), t("chargily.note_webhook"), t("chargily.note_refund"), t("chargily.note_theme")]} />
    </div>
  );
}
