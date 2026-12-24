import { useState } from "react";
import { Check, Power, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, useConfirmDialog } from "@/components/ui";
import { refreshActiveExtensions } from "@/extensions/active";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { accessChangedMeanwhile, deleteExtensionData, switchExtension } from "@/features/apps/api";
import { grantLabel } from "@/features/apps/extension-model";
import type { BuiltInExtension } from "@/features/apps/types";

const STANDING = {
  on: { tone: "success", label: "built_in.standing_on" },
  off: { tone: "neutral", label: "built_in.standing_off" },
  "not-turned-on": { tone: "warning", label: "built_in.standing_not_turned_on" },
  "asks-more": { tone: "warning", label: "built_in.standing_asks_more" },
} as const;

/** Where an extension stands, in one word; a problem is said before "on". */
export function StandingBadge({ extension, size }: { extension: BuiltInExtension; size?: "sm" }) {
  const t = useT("apps");
  const { standing, problem, eventsStopped } = extension.state;
  const troubled = standing === "on" && (problem !== null || eventsStopped);
  return (
    <span data-standing={standing} className="inline-flex">
      <Badge tone={troubled ? "critical" : STANDING[standing].tone} size={size} dot>
        {t(troubled ? "built_in.standing_problem" : STANDING[standing].label)}
      </Badge>
    </span>
  );
}

function Grants({ grants }: { grants: readonly string[] }) {
  const t = useT("apps");
  const team = useT("team");
  if (grants.length === 0) return <p className="text-sm text-muted-foreground">{t("built_in.own_only")}</p>;
  return (
    <ul className="space-y-2" data-grants="">
      {grants.map((grant) => (
        <li key={grant} className="flex items-start gap-2 text-sm text-foreground" data-grant={grant}>
          <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{grantLabel(grant, team, t)}</span>
        </li>
      ))}
    </ul>
  );
}

interface OwnerProps {
  extension: BuiltInExtension;
  isAdmin: boolean;
  onChanged: () => Promise<void>;
}

/** The owner's switch: what an extension asks for before it is turned on, and what went wrong once it is. */
export function ExtensionStandingCard({ extension, isAdmin, onChanged }: OwnerProps) {
  const t = useT("apps");
  const confirm = useConfirmDialog();
  const [saving, setSaving] = useState(false);
  const { standing, grants, newGrants, problem, eventsStopped } = extension.state;
  const { name } = extension;

  async function change(enabled: boolean) {
    if (
      !enabled &&
      !(await confirm({
        title: t("built_in.turn_off_title", { name }),
        confirmLabel: t("built_in.turn_off"),
        consequences: [{ text: t("built_in.turn_off_stops") }, { text: t("built_in.turn_off_missed"), warning: true }, { text: t("built_in.turn_off_keeps"), kept: true }],
      }))
    )
      return;
    setSaving(true);
    try {
      const state = await switchExtension(extension.key, enabled ? { enabled, grants } : { enabled });
      if (enabled && state.problem) notify.error(t("built_in.problem_title", { name }));
      else notify.success(t(enabled ? "built_in.turned_on" : "built_in.turned_off", { name }));
    } catch (error) {
      notify.error(t(accessChangedMeanwhile(error) ? "built_in.access_changed" : "built_in.save_error"));
    } finally {
      await Promise.all([onChanged(), refreshActiveExtensions()]);
      setSaving(false);
    }
  }

  const turnOn = (label: string) =>
    isAdmin ? (
      <Button disabled={saving} onClick={() => void change(true)}>
        <Power size={15} aria-hidden="true" />
        {t(label)}
      </Button>
    ) : (
      <p className="text-sm text-muted-foreground">{t("built_in.standing_admin_only")}</p>
    );

  if (standing !== "on") {
    const asksMore = standing === "asks-more";
    return (
      <Card title={t(asksMore ? "built_in.asks_more_title" : "built_in.turn_on_title", { name })} subtitle={t(asksMore ? "built_in.asks_more_note" : standing === "off" ? "built_in.off_note" : "built_in.turn_on_note")}>
        <div className="space-y-4" data-owner={standing}>
          <Grants grants={asksMore ? newGrants : grants} />
          <p className="text-xs text-muted-foreground">{t("built_in.trust_note")}</p>
          {turnOn(asksMore ? "built_in.agree" : "built_in.turn_on")}
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-4" data-owner="on">
      {problem !== null && (
        <Alert tone="critical">
          <span>
            <span className="block font-semibold">{t("built_in.problem_title", { name })}</span>
            <span className="block">{t("built_in.problem_note")}</span>
            <code dir="ltr" className="mt-1.5 block text-xs [overflow-wrap:anywhere]">{problem}</code>
          </span>
        </Alert>
      )}
      {eventsStopped && (
        <Alert tone="warning">
          <span className="flex-1">
            <span className="block font-semibold">{t("built_in.events_stopped_title")}</span>
            <span className="block">{t("built_in.events_stopped_note")}</span>
            {isAdmin && (
              <Button size="sm" variant="secondary" className="mt-2.5" disabled={saving} onClick={() => void change(true)}>
                {t("built_in.events_restart")}
              </Button>
            )}
          </span>
        </Alert>
      )}
      <section className="flex flex-col gap-3 rounded-xl bg-card px-5 py-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t("built_in.is_on")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t(isAdmin ? "built_in.is_on_note" : "built_in.standing_admin_only")}</p>
        </div>
        {isAdmin && (
          <Button variant="secondary" className="shrink-0" disabled={saving} onClick={() => void change(false)}>
            <Power size={15} aria-hidden="true" />
            {t("built_in.turn_off")}
          </Button>
        )}
      </section>
    </div>
  );
}

/** Deleting everything an extension kept, once it is off. */
export function ExtensionDataCard({ extension, onChanged }: Omit<OwnerProps, "isAdmin">) {
  const t = useT("apps");
  const confirm = useConfirmDialog();
  const [deleting, setDeleting] = useState(false);
  const { name } = extension;

  async function remove() {
    const sure = await confirm({
      title: t("built_in.delete_title", { name }),
      confirmLabel: t("built_in.delete_action"),
      tone: "danger",
      confirmText: name,
      consequences: [{ text: t("built_in.delete_data") }, { text: t("built_in.delete_form") }, { text: t("built_in.delete_keeps"), kept: true }],
    });
    if (!sure) return;
    setDeleting(true);
    try {
      await deleteExtensionData(extension.key);
      notify.success(t("built_in.deleted", { name }));
    } catch {
      notify.error(t("built_in.delete_error"));
    } finally {
      await onChanged();
      setDeleting(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-card px-5 py-4 shadow-card sm:flex-row sm:items-center sm:justify-between" data-delete-data={extension.key}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-foreground">{t("built_in.delete_card")}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("built_in.delete_note")}</p>
      </div>
      <Button variant="dangerOutline" className="shrink-0" disabled={deleting} onClick={() => void remove()}>
        <Trash2 size={15} aria-hidden="true" />
        {t("built_in.delete_action")}
      </Button>
    </section>
  );
}
