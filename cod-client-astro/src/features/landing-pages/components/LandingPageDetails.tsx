import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert, Button, Card, Field, Input, Textarea, useConfirmDialog } from "@/components/ui";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { updateLandingPage } from "../api";
import { landingPageChanges, landingPageErrorMessage, landingPageForm, landingPageFormProblem, META_DESCRIPTION_MAX, META_TITLE_MAX, NAME_LENGTH, typedSlug } from "../model";
import type { LandingPage } from "../types";

/** The page's name, its link, and what Google and a shared link show of it: saved together, and never lost by leaving. */
export function LandingPageDetails({ page, canManage, onSaved }: { page: LandingPage; canManage: boolean; onSaved: (page: LandingPage) => void }) {
  const t = useT("landing-pages");
  const common = useT("common");
  const confirm = useConfirmDialog();
  const [form, setForm] = useState(() => landingPageForm(page));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = landingPageChanges(page, form);
  const problem = landingPageFormProblem(form);
  useLeaveGuard(changes !== null);
  const write = (part: Partial<typeof form>) => setForm((current) => ({ ...current, ...part }));

  async function save() {
    if (!changes || problem) return;
    if (
      changes.slug &&
      page.status === "published" &&
      !(await confirm({ title: t("page.change_link_title"), description: t("page.change_link_body", { link: `/lp/${page.slug}` }), confirmLabel: t("page.change_link") }))
    )
      return;
    setSaving(true);
    setError(null);
    try {
      const { data } = await updateLandingPage(page.id, changes);
      setForm(landingPageForm(data));
      onSaved(data);
      notify.success(common("feedback.saved"));
    } catch (cause) {
      setError(landingPageErrorMessage(cause, t));
    } finally {
      setSaving(false);
    }
  }

  const disabled = !canManage || saving;
  return (
    <Card title={t("page.details_title")}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {error && (
          <Alert role="alert" tone="critical">
            {error}
          </Alert>
        )}
        <Field label={t("page.name_label")} hint={t("page.name_hint")} error={problem === "name" ? t("page.name_invalid") : undefined}>
          <Input value={form.name} maxLength={NAME_LENGTH.max} disabled={disabled} onChange={(event) => write({ name: event.currentTarget.value })} />
        </Field>
        <Field label={t("page.link_label")} hint={problem === "slug" ? undefined : t("page.link_hint")} error={problem === "slug" ? t("page.link_invalid") : undefined}>
          <div dir="ltr" className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-muted-foreground">/lp/</span>
            <Input dir="ltr" value={form.slug} maxLength={60} spellCheck={false} autoComplete="off" disabled={disabled} onChange={(event) => write({ slug: typedSlug(event.currentTarget.value) })} />
          </div>
        </Field>
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-sm font-semibold text-foreground">{t("page.seo_title")}</p>
          <Field label={t("page.meta_title_label")} hint={t("page.meta_title_hint")}>
            <Input dir={form.metaTitle ? "auto" : undefined} value={form.metaTitle} maxLength={META_TITLE_MAX} disabled={disabled} placeholder={page.product?.name} onChange={(event) => write({ metaTitle: event.currentTarget.value })} />
          </Field>
          <Field label={t("page.meta_description_label")} hint={t("page.meta_description_hint")}>
            <Textarea dir={form.metaDescription ? "auto" : undefined} rows={3} value={form.metaDescription} maxLength={META_DESCRIPTION_MAX} disabled={disabled} onChange={(event) => write({ metaDescription: event.currentTarget.value })} />
          </Field>
        </div>
        {canManage && (
          <div className="flex justify-end gap-2">
            {changes && (
              <Button type="button" variant="secondary" disabled={saving} onClick={() => setForm(landingPageForm(page))}>
                {common("cancel")}
              </Button>
            )}
            <Button type="submit" disabled={saving || !changes || problem !== null}>
              {saving && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
              {saving ? common("saving") : common("save")}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
