import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Select, SwitchField, Textarea, useConfirmDialog } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { saveExtensionForm } from "@/features/apps/api";
import { changedSettings, fieldProblem, formValues, type FormValues } from "@/features/apps/extension-model";
import type { BuiltInExtension, ExtensionSetting } from "@/features/apps/types";

function SettingInput({ setting, value, error, onChange }: { setting: ExtensionSetting; value: string | boolean; error?: string; onChange: (value: string | boolean) => void }) {
  const locale = useLocale();
  const label = setting.label[locale];
  const hint = setting.hint?.[locale];
  if (typeof value === "boolean")
    return (
      <div data-setting={setting.name}>
        <SwitchField label={label} checked={value} onChange={onChange} />
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </div>
    );
  const text = { value, onChange: (event: { currentTarget: { value: string } }) => onChange(event.currentTarget.value), "aria-invalid": error ? true : undefined };
  return (
    <div data-setting={setting.name}>
      <Field label={label} hint={hint} error={error}>
        {setting.type === "choice" ? (
          <Select value={value} onChange={(event) => onChange(event.target.value)}>
            {setting.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label[locale]}
              </option>
            ))}
          </Select>
        ) : setting.multiline ? (
          <Textarea {...text} rows={4} maxLength={setting.maxLength ?? 500} dir="auto" />
        ) : setting.type === "number" ? (
          <Input {...text} type="text" inputMode={setting.integer ? "numeric" : "decimal"} dir="ltr" className="max-w-40" />
        ) : (
          <Input {...text} type="text" inputMode={setting.type === "url" || setting.type === "email" ? setting.type : undefined} maxLength={setting.maxLength ?? 500} dir={setting.type === "text" ? "auto" : "ltr"} />
        )}
      </Field>
    </div>
  );
}

/** The choices an extension leaves to the owner, as the form its passport declares. */
export function ExtensionSettingsCard({ extension, onSaved }: { extension: BuiltInExtension; onSaved: (settings: ExtensionSetting[]) => void }) {
  const t = useT("apps");
  const common = useT("common");
  const { settings } = extension;
  const [values, setValues] = useState<FormValues>(() => formValues(settings));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const changed = changedSettings(settings, values);
  const dirty = Object.keys(changed).length > 0;
  const problemOf = (setting: ExtensionSetting) => {
    const problem = tried ? fieldProblem(setting, values[setting.name]!) : null;
    return problem ? t(problem.key, problem.values) : undefined;
  };

  async function save() {
    setTried(true);
    if (settings.some((setting) => fieldProblem(setting, values[setting.name]!))) return;
    setSaving(true);
    try {
      const saved = await saveExtensionForm(extension.key, { settings: changed });
      setValues(formValues(saved.settings));
      setTried(false);
      onSaved(saved.settings);
      notify.success(common("feedback.saved"));
    } catch {
      notify.error(t("built_in.save_error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title={t("built_in.settings_title")}>
      <form
        data-settings={extension.key}
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {settings.map((setting) => (
          <SettingInput key={setting.name} setting={setting} value={values[setting.name]!} error={problemOf(setting)} onChange={(value) => setValues((current) => ({ ...current, [setting.name]: value }))} />
        ))}
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty || saving}>
            {saving ? common("saving") : common("save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

type Secret = BuiltInExtension["access"]["secrets"][number];

function SecretRow({ extension, secret, isAdmin, onSaved }: { extension: BuiltInExtension; secret: Secret; isAdmin: boolean; onSaved: () => Promise<void> }) {
  const t = useT("apps");
  const common = useT("common");
  const locale = useLocale();
  const confirm = useConfirmDialog();
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const label = secret.label[locale];
  const editable = isAdmin && !secret.byServer;
  const open = editable && (typing || !secret.set);

  async function save(next: string | null) {
    if (next === null && !(await confirm({ title: common("confirm_remove_title", { name: label }), description: t("built_in.secret_remove_note", { name: extension.name }), confirmLabel: common("remove"), tone: "danger" }))) return;
    setSaving(true);
    try {
      await saveExtensionForm(extension.key, { secrets: { [secret.name]: next } });
      setValue("");
      setTyping(false);
      await onSaved();
      notify.success(common("feedback.saved"));
    } catch {
      notify.error(t("built_in.save_error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="space-y-3 px-5 py-3.5" data-secret={secret.name}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <span className="min-w-0">
          <span className="block text-sm text-foreground">{label}</span>
          {secret.byServer && <span className="mt-0.5 block text-xs text-muted-foreground">{t("built_in.secret_by_server")}</span>}
        </span>
        <span className="flex items-center gap-2">
          <Badge tone={secret.set ? "success" : "warning"} dot>
            {secret.set ? t("built_in.secret_set") : t("built_in.secret_missing")}
          </Badge>
          {editable && secret.set && !typing && (
            <>
              <Button type="button" size="sm" variant="secondary" onClick={() => setTyping(true)}>
                {t("built_in.secret_replace")}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void save(null)}>
                {common("remove")}
              </Button>
            </>
          )}
        </span>
      </div>
      {open && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) void save(value.trim());
          }}
        >
          <Input type="password" value={value} onChange={(event) => setValue(event.currentTarget.value)} aria-label={label} placeholder={t("built_in.secret_placeholder")} dir="ltr" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 basis-56" />
          <Button type="submit" disabled={saving || value.trim() === ""}>
            {saving ? common("saving") : common("save")}
          </Button>
          {typing && (
            <Button type="button" variant="ghost" onClick={() => { setTyping(false); setValue(""); }}>
              {common("cancel")}
            </Button>
          )}
        </form>
      )}
    </li>
  );
}

/** The keys an extension needs: typed here and kept encrypted, or set on the store's server. A value is never shown again. */
export function ExtensionSecretsCard({ extension, isAdmin, onSaved }: { extension: BuiltInExtension; isAdmin: boolean; onSaved: () => Promise<void> }) {
  const t = useT("apps");
  return (
    <Card title={t("built_in.secrets")} subtitle={t("built_in.secrets_note")} flush>
      <ul className="divide-y divide-border border-t border-border">
        {extension.access.secrets.map((secret) => (
          <SecretRow key={secret.name} extension={extension} secret={secret} isAdmin={isAdmin} onSaved={onSaved} />
        ))}
      </ul>
      {!isAdmin && extension.access.secrets.some((secret) => !secret.set) && (
        <div className="px-5 pb-4">
          <Alert tone="info">{t("built_in.secret_admin_only")}</Alert>
        </div>
      )}
    </Card>
  );
}
