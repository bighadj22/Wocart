import { useState } from "react";
import { ExternalLink, Radio, Trash2 } from "lucide-react";
import { Button, useConfirmDialog } from "@/components/ui";
import { useT } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notify";
import { registerCarrierWebhook, unregisterCarrierWebhook } from "@/features/delivery/api";
import { webhookRefusal } from "@/features/delivery/model";
import type { DeliveryCompany } from "@/features/delivery/types";

/**
 * A carrier webhook the merchant may turn on (E-com Delivery): one click sets
 * the account's one webhook to this store with a new secret, and E-com sends
 * a test event. Its updates are checked every few minutes either way, so
 * turning it off loses nothing.
 */
export function CompanyEcomWebhookCard({
  company,
  canManage,
  onSaved,
}: {
  company: DeliveryCompany | null;
  canManage: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const t = useT("delivery_companies");
  const confirm = useConfirmDialog();
  const on = !!company?.webhookEndpointId;
  const [busy, setBusy] = useState<"on" | "off" | null>(null);

  async function turnOn(replace = false): Promise<void> {
    if (!company) return;
    setBusy("on");
    try {
      const result = await registerCarrierWebhook(company.id, { replace });
      if (result.test && !result.test.ok) notify.error(t("ecom_webhook_test_failed", { detail: result.test.detail ?? "—" }));
      else notify.flashSuccess(t("ecom_webhook_turned_on"));
      await onSaved();
    } catch (cause) {
      const refusal = webhookRefusal(cause);
      if (refusal?.kind === "taken") {
        setBusy(null);
        const replaceIt = await confirm({
          title: t("ecom_webhook_taken_title"),
          description: t("ecom_webhook_taken_body", { url: refusal.url }),
          confirmLabel: t("ecom_webhook_replace"),
          tone: "danger",
        });
        if (replaceIt) await turnOn(true);
        return;
      }
      notify.error(refusal?.kind === "needs_public_url" ? t("ecom_webhook_needs_public_url") : cause instanceof Error ? cause.message : t("ecom_webhook_failed"));
    } finally {
      setBusy(null);
    }
  }

  async function turnOff() {
    if (!company) return;
    setBusy("off");
    try {
      await unregisterCarrierWebhook(company.id);
      notify.flashSuccess(t("ecom_webhook_turned_off"));
      await onSaved();
    } catch (cause) {
      notify.error(cause instanceof Error ? cause.message : t("ecom_webhook_failed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl bg-card p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-card-foreground">
          <Radio size={14} className="text-primary/50" aria-hidden="true" />
          {t("ecom_webhook_title")}
        </h2>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-[11px] font-semibold",
            on ? "bg-[var(--tone-success-bg)] text-[var(--tone-success-text)]" : "bg-muted text-muted-foreground",
          )}
        >
          {on ? t("ecom_webhook_status_on") : t("ecom_webhook_status_off")}
        </span>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <p className="text-xs font-medium leading-relaxed text-muted-foreground">
            {on ? t("ecom_webhook_on_hint") : t("ecom_webhook_off_hint")}
          </p>
          {canManage && (
            <div className="flex shrink-0 gap-2">
              {on ? (
                <Button type="button" variant="dangerOutline" onClick={() => void turnOff()} disabled={busy !== null}>
                  <Trash2 size={13} />
                  {busy === "off" ? t("saving") : t("ecom_webhook_turn_off")}
                </Button>
              ) : (
                <Button type="button" onClick={() => void turnOn()} disabled={busy !== null || !company?.isConnected}>
                  {busy === "on" ? t("saving") : t("ecom_webhook_turn_on")}
                </Button>
              )}
            </div>
          )}
        </div>

        <p className="text-xs font-medium leading-relaxed text-muted-foreground/70">{t("ecom_webhook_one_per_account")}</p>

        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70">
          <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
          {t("webhook_events_hint")}
        </p>
      </div>
    </div>
  );
}
