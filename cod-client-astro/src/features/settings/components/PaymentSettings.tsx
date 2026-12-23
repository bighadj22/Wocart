import { useCallback, useEffect, useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { Alert, Badge, SwitchField, useConfirmDialog } from "@/components/ui";
import { formatMoney } from "@/features/orders/model";
import { getPaymentChoice, savePaymentChoice } from "@/features/settings/api";
import { FieldRow, SettingsSection } from "@/features/settings/components/SettingsSection";
import type { PaymentChoice } from "@/features/settings/types";
import { useLocale, useT } from "@/i18n/react";
import { ApiError } from "@/lib/api";

const REFUSALS = ["NO_WAY_TO_PAY", "STOREFRONT_TAKES_CASH_ONLY"];
const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/** Cash on delivery, online, or both. Cash can be turned off only while a way to pay online is on. */
export function PaymentSettings() {
  const t = useT("settings");
  const common = useT("common");
  const locale = useLocale();
  const confirm = useConfirmDialog();
  const [choice, setChoice] = useState<PaymentChoice | null>(null);
  const [cash, setCash] = useState(true);
  const [unread, setUnread] = useState(false);

  function show(next: PaymentChoice) {
    setChoice(next);
    setCash(next.cashOnDelivery);
  }

  const load = useCallback(async () => {
    setUnread(false);
    try {
      show(await getPaymentChoice());
    } catch {
      setUnread(true);
    }
  }, []);

  useEffect(() => void load(), [load]);

  async function save(uncheckedStorefront?: true): Promise<void | false> {
    try {
      show(await savePaymentChoice({ cashOnDelivery: cash, uncheckedStorefront }));
    } catch (error) {
      const code = codeOf(error);
      if (code === "STOREFRONT_NOT_CHECKED" && !uncheckedStorefront) {
        const sure = await confirm({ title: t("store.payments_unchecked_title"), description: t("store.payments_unchecked_body"), confirmLabel: t("store.payments_unchecked_confirm"), tone: "danger" });
        return sure ? save(true) : false;
      }
      if (code === "NO_WAY_TO_PAY") void load();
      throw new Error(t(code && REFUSALS.includes(code) ? `store.payments_error.${code}` : "store.save_error"));
    }
  }

  if (unread)
    return (
      <Alert role="alert" tone="critical">
        <p className="font-semibold">{t("store.error_load")}</p>
        <button type="button" onClick={() => void load()} className="mt-3 text-xs font-semibold underline underline-offset-4">
          {common("retry")}
        </button>
      </Alert>
    );
  if (!choice)
    return (
      <div role="status" aria-busy="true" className="flex min-h-40 items-center justify-center">
        <Loader2 size={22} className="animate-spin text-muted-foreground" />
      </div>
    );

  const { online } = choice;
  const listed = (methods: PaymentChoice["online"]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(methods.map(({ name }) => name));
  const smallest = Math.min(...online.map(({ minimum }) => minimum));
  const allTest = online.every(({ test }) => test);

  return (
    <SettingsSection icon={CreditCard} title={t("store.payments_title")} subtitle={t("store.payments_subtitle")} onSave={() => save()}>
      <SwitchField label={t("store.payments_cash_label")} help={t("store.payments_cash_hint")} checked={cash} onChange={setCash} disabled={cash && online.length === 0} />
      <FieldRow label={t("store.payments_online_label")}>
        {online.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("store.payments_none")} {t("store.payments_none_hint")}{" "}
            <a href="/apps" className="font-medium text-link underline-offset-4 hover:underline">
              {t("store.payments_open_apps")}
            </a>
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {online.map(({ method, name, minimum, test }) => (
              <li key={method} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <a href={`/apps/${method}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                    <bdi>{name}</bdi>
                  </a>
                  {test && (
                    <Badge tone="warning" size="sm">
                      {t("store.payments_test")}
                    </Badge>
                  )}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{t("store.payments_from", { amount: formatMoney(minimum, locale) })}</span>
              </li>
            ))}
          </ul>
        )}
      </FieldRow>
      {!cash && online.length > 0 && (
        <>
          {allTest && <Alert tone="critical">{t("store.payments_test_warning", { names: listed(online) })}</Alert>}
          <Alert tone="warning">
            <p>{t("store.payments_only_warning", { names: listed(online), amount: formatMoney(smallest, locale) })}</p>
            <p className="mt-1.5">{t("store.payments_texts_note")}</p>
          </Alert>
        </>
      )}
    </SettingsSection>
  );
}
