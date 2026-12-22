import { useState, type SyntheticEvent } from "react";
import { UserRound } from "lucide-react";
import { SectionCard } from "@/components/layout/SectionCard";
import { Button, Input, Select } from "@/components/ui";
import { useIdentity } from "@/features/auth/components/RequireAuth";
import { MemberPhoto } from "@/features/team/components/MemberPhoto";
import { useT } from "@/i18n/react";
import { authClient } from "@/lib/auth/client";
import { notify } from "@/lib/notify";
import { renewIdentity } from "@/lib/session";

export interface Account {
  name: string;
  language: "ar" | "en";
  image: string | null;
}

/** What a member says about themselves: their photo, saved as it is chosen, their name and the language of their emails. */
export function AccountSection({ account, onChange }: { account: Account; onChange: (changed: Partial<Account>) => void }) {
  const t = useT("profile");
  const identity = useIdentity();
  const [saving, setSaving] = useState(false);
  if (!identity) return null;
  const { id, email } = identity.user;

  async function save(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const updates: { name: string; language: Account["language"] } = { name: account.name.trim(), language: account.language };
      const { error } = await authClient.updateUser(updates);
      if (error) throw error;
      notify.success(t("saved"));
      void renewIdentity().catch(() => undefined);
    } catch {
      notify.error(t("save_error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <SectionCard
        icon={UserRound}
        title={t("identity_title")}
        subtitle={t("identity_subtitle")}
        footer={
          <Button type="submit" disabled={saving}>
            {saving ? t("saving") : t("save")}
          </Button>
        }
      >
        <div className="border-b border-border px-5 py-5">
          <MemberPhoto userId={id} name={account.name || email} image={account.image} onChange={(image) => onChange({ image })} />
        </div>
        <div className="space-y-5 px-5 py-5">
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground" htmlFor="profile-name">
              {t("name_label")}
            </label>
            <Input id="profile-name" autoComplete="name" value={account.name} onChange={(event) => onChange({ name: event.currentTarget.value })} placeholder={t("name_placeholder")} disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground" htmlFor="profile-email">
              {t("email_label")}
            </label>
            <Input id="profile-email" dir="ltr" value={email} readOnly disabled className="opacity-70" />
            <p className="text-xs text-muted-foreground">{t("email_hint")}</p>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground" htmlFor="profile-language">
              {t("language_label")}
            </label>
            <Select id="profile-language" value={account.language} onChange={(event) => onChange({ language: event.currentTarget.value as Account["language"] })} disabled={saving}>
              <option value="ar">{t("language_ar")}</option>
              <option value="en">{t("language_en")}</option>
            </Select>
            <p className="text-xs text-muted-foreground">{t("language_hint")}</p>
          </div>
        </div>
      </SectionCard>
    </form>
  );
}
