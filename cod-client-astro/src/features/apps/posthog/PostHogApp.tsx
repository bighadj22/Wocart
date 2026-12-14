import { useEffect, useState } from "react";
import { ChartSpline } from "lucide-react";
import { Input, Select, SwitchField } from "@/components/ui";
import { useT } from "@/i18n/react";
import { getPostHogApp, savePostHogApp } from "@/features/apps/posthog/api";
import type { PostHogApp as PostHogAppData, PostHogRecordShare, PostHogRegion, PostHogSetupInput } from "@/features/apps/posthog/types";
import { tagSaveError } from "@/features/apps/tag-issues";
import type { AppBodyProps } from "@/features/apps/types";
import { FieldRow, SettingsSection } from "@/features/settings/components/SettingsSection";
import { TagNotes } from "@/features/apps/components/TagNotes";
import { postHogRegionIn } from "../../../../../cod-shared/tags/posthog";

type Form = Omit<PostHogSetupInput, "region"> & { region: PostHogRegion | "" };

const percent = (share: number) => Math.round(share * 100);

/** The PostHog App: PostHog's analytics and recordings on the storefront, with every choice the merchant's. */
export default function PostHogApp({ canManage, onSaved }: AppBodyProps) {
  const t = useT("apps");
  const [choices, setChoices] = useState<PostHogAppData["choices"] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [setUp, setSetUp] = useState(false);

  function load(app: PostHogAppData) {
    setChoices(app.choices);
    setSetUp(app.setup !== null);
    setForm(app.setup ? { ...app.setup } : { ...app.choices.defaults, projectKey: "", region: "" });
  }

  useEffect(() => {
    let alive = true;
    getPostHogApp().then((app) => {
      if (alive) load(app);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!form || !choices) return <div role="status" aria-busy="true" className="min-h-40" />;

  const change = (changes: Partial<Form>) => setForm((current) => (current ? { ...current, ...changes } : current));

  function changeKey(value: string) {
    const pasted = postHogRegionIn(value);
    change(pasted && !form!.region ? { projectKey: value, region: pasted } : { projectKey: value });
  }

  async function handleSave() {
    if (!form!.projectKey.trim()) throw new Error(t("tags.errors.PROJECT_KEY_REQUIRED"));
    try {
      load(await savePostHogApp({ ...form!, region: form!.region || null }));
    } catch (error) {
      throw tagSaveError(error, t);
    }
    onSaved();
  }

  return (
    <div className="space-y-5">
      <SettingsSection icon={ChartSpline} title={t("posthog.title")} subtitle={t("posthog.subtitle")} onSave={handleSave} readOnly={!canManage}>
        {!setUp && (
          <ol className="list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
            <li>{t("posthog.step_1")}</li>
            <li>{t("posthog.step_2")}</li>
            <li>{t("posthog.step_3")}</li>
          </ol>
        )}
        <SwitchField label={t("posthog.enabled_label")} help={t("posthog.enabled_hint")} checked={form.enabled} onChange={(enabled) => change({ enabled })} />
        <FieldRow label={t("posthog.key_label")} help={t("posthog.key_hint")}>
          <Input
            type="text"
            dir="ltr"
            value={form.projectKey}
            onChange={(event) => changeKey(event.currentTarget.value)}
            placeholder="phc_…"
            autoComplete="off"
            spellCheck={false}
          />
        </FieldRow>
        <FieldRow label={t("posthog.region_label")} help={t("posthog.region_hint")}>
          <Select aria-label={t("posthog.region_label")} value={form.region} onChange={(event) => change({ region: event.currentTarget.value as PostHogRegion | "" })}>
            <option value="">{t("posthog.region_choose")}</option>
            {choices.regions.map((region) => (
              <option key={region} value={region}>
                {t(`posthog.regions.${region}`)}
              </option>
            ))}
          </Select>
        </FieldRow>
        <SwitchField label={t("posthog.record_label")} help={t("posthog.record_hint")} checked={form.recordSessions} onChange={(recordSessions) => change({ recordSessions })} />
        {form.recordSessions && (
          <>
            <FieldRow label={t("posthog.share_label")} help={t("posthog.share_hint")}>
              <Select aria-label={t("posthog.share_label")} value={form.recordShare} onChange={(event) => change({ recordShare: Number(event.currentTarget.value) as PostHogRecordShare })}>
                {choices.recordShares.map((share) => (
                  <option key={share} value={share}>
                    {t("posthog.share_option", { percent: percent(share) })}
                  </option>
                ))}
              </Select>
            </FieldRow>
            <SwitchField label={t("posthog.typed_label")} help={t("posthog.typed_hint")} checked={form.recordTypedText} onChange={(recordTypedText) => change({ recordTypedText })} />
          </>
        )}
        <SwitchField label={t("posthog.clicks_label")} help={t("posthog.clicks_hint")} checked={form.captureClicks} onChange={(captureClicks) => change({ captureClicks })} />
      </SettingsSection>
      <TagNotes notes={[t("posthog.free_note"), t("tags.delay_note"), t("tags.theme_note"), t("posthog.privacy_note")]} />
    </div>
  );
}
