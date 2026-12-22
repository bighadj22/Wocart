import { useState, type SyntheticEvent } from "react";
import { KeyRound } from "lucide-react";
import { SectionCard } from "@/components/layout/SectionCard";
import { Alert, Button, Input } from "@/components/ui";
import { useT } from "@/i18n/react";
import { authClient } from "@/lib/auth/client";
import { notify } from "@/lib/notify";

const MIN_LENGTH = 8;
const EMPTY = { current: "", next: "", again: "" };

/** Changing one's password, the current one required; every other session ends. */
export function PasswordSection() {
  const t = useT("profile");
  const [typed, setTyped] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function refusal(): string | null {
    if (!typed.current) return t("password_error_required");
    if (typed.next.length < MIN_LENGTH) return t("password_error_min_length");
    if (typed.next !== typed.again) return t("password_error_mismatch");
    return null;
  }

  async function change(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const refused = refusal();
    setError(refused);
    if (refused) return;
    setSaving(true);
    try {
      const { error } = await authClient.changePassword({ currentPassword: typed.current, newPassword: typed.next, revokeOtherSessions: true });
      if (error) {
        setError(t(error.code === "INVALID_PASSWORD" ? "password_error_wrong" : "password_error_failed"));
        return;
      }
      setTyped(EMPTY);
      notify.success(t("password_saved"));
    } catch {
      setError(t("password_error_failed"));
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof typeof EMPTY, name: "current_password" | "new_password" | "confirm_password", hint?: string) => (
    <div className="space-y-1.5">
      <label className="text-sm font-semibold text-foreground" htmlFor={`profile-${name}`}>
        {t(`${name}_label`)}
      </label>
      <Input
        id={`profile-${name}`}
        type="password"
        autoComplete={key === "current" ? "current-password" : "new-password"}
        value={typed[key]}
        onChange={(event) => {
          const { value } = event.currentTarget;
          setTyped((now) => ({ ...now, [key]: value }));
        }}
        placeholder={t(`${name}_placeholder`)}
        disabled={saving}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <form onSubmit={change} noValidate>
      <SectionCard
        icon={KeyRound}
        title={t("security_title")}
        subtitle={t("security_subtitle")}
        footer={
          <Button type="submit" disabled={saving}>
            {saving ? t("changing") : t("change_password")}
          </Button>
        }
      >
        <div className="space-y-5 px-5 py-5">
          {field("current", "current_password")}
          {field("next", "new_password", t("new_password_hint"))}
          {field("again", "confirm_password")}
          {error && (
            <Alert role="alert" tone="critical">
              {error}
            </Alert>
          )}
        </div>
      </SectionCard>
    </form>
  );
}
