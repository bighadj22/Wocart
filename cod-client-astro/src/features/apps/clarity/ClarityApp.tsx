import { useEffect, useState } from "react";
import { ScanEye } from "lucide-react";
import { Input, SwitchField } from "@/components/ui";
import { useT } from "@/i18n/react";
import { getClarityApp, saveClarityApp } from "@/features/apps/clarity/api";
import { tagSaveError } from "@/features/apps/tag-issues";
import type { AppBodyProps } from "@/features/apps/types";
import { FieldRow, SettingsSection } from "@/features/settings/components/SettingsSection";
import { TagNotes } from "@/features/apps/components/TagNotes";

/** The Clarity App: Microsoft Clarity's recordings and heatmaps on the storefront. */
export default function ClarityApp({ canManage, onSaved }: AppBodyProps) {
  const t = useT("apps");
  const [projectId, setProjectId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [setUp, setSetUp] = useState(false);

  useEffect(() => {
    let alive = true;
    getClarityApp().then((app) => {
      if (!alive || !app.setup) return;
      setProjectId(app.setup.projectId);
      setEnabled(app.setup.enabled);
      setSetUp(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function handleSave() {
    if (!projectId.trim()) throw new Error(t("tags.errors.PROJECT_ID_REQUIRED"));
    try {
      const app = await saveClarityApp({ projectId, enabled });
      if (app.setup) {
        setProjectId(app.setup.projectId);
        setEnabled(app.setup.enabled);
        setSetUp(true);
      }
    } catch (error) {
      throw tagSaveError(error, t);
    }
    onSaved();
  }

  return (
    <div className="space-y-5">
      <SettingsSection icon={ScanEye} title={t("clarity.title")} subtitle={t("clarity.subtitle")} onSave={handleSave} readOnly={!canManage}>
        {!setUp && (
          <ol className="list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
            <li>{t("clarity.step_1")}</li>
            <li>{t("clarity.step_2")}</li>
            <li>{t("clarity.step_3")}</li>
          </ol>
        )}
        <SwitchField label={t("clarity.enabled_label")} help={t("clarity.enabled_hint")} checked={enabled} onChange={setEnabled} />
        <FieldRow label={t("clarity.project_id_label")} help={t("clarity.project_id_hint")}>
          <Input
            type="text"
            dir="ltr"
            value={projectId}
            onChange={(event) => setProjectId(event.currentTarget.value)}
            placeholder={t("clarity.project_id_placeholder")}
            autoComplete="off"
            spellCheck={false}
          />
        </FieldRow>
      </SettingsSection>
      <TagNotes notes={[t("clarity.masking_note"), t("tags.delay_note"), t("tags.theme_note"), t("tags.privacy_note")]} />
    </div>
  );
}
