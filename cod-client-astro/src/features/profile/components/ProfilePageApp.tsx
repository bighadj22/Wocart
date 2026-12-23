import { useState } from "react";
import { BellRing, KeyRound, Palette, UserRound } from "lucide-react";
import { AppearancePicker } from "@/components/layout/AppearancePicker";
import { DashboardPage } from "@/components/layout/page";
import { SectionCard } from "@/components/layout/SectionCard";
import { SectionedPage } from "@/components/layout/SectionedPage";
import { PageHeader } from "@/components/ui";
import { RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { AccountSection, type Account } from "@/features/profile/components/AccountSection";
import { PasswordSection } from "@/features/profile/components/PasswordSection";
import { NotificationsCard } from "@/features/push/NotificationsCard";
import { useT } from "@/i18n/react";
import { useSection } from "@/lib/section";

const SECTIONS = ["account", "notifications", "password", "appearance"] as const;

/**
 * What a member sets for themselves, a section at a time, whatever their
 * permissions: who they are, their notifications, their password and how
 * the dashboard looks. Their role and permissions are an admin's to change.
 */
function Profile() {
  const t = useT("profile");
  const tN = useT("navigation");
  const identity = useIdentity();
  const [open, setOpen] = useSection(SECTIONS);
  const [account, setAccount] = useState<Account>(() => ({
    name: identity?.user.name ?? "",
    language: identity?.user.language === "ar" ? "ar" : "en",
    image: identity?.user.image ?? null,
  }));

  return (
    <DashboardPage>
      <PageHeader title={t("title")} />
      <SectionedPage
        label={t("nav_label")}
        active={open}
        onOpen={setOpen}
        sections={[
          { id: "account", icon: UserRound, label: t("identity_title") },
          { id: "notifications", icon: BellRing, label: t("notifications_title") },
          { id: "password", icon: KeyRound, label: t("security_title") },
          { id: "appearance", icon: Palette, label: tN("theme.label") },
        ]}
      >
        {open === "account" && <AccountSection account={account} onChange={(changed) => setAccount((now) => ({ ...now, ...changed }))} />}
        {open === "notifications" && <NotificationsCard />}
        {open === "password" && <PasswordSection />}
        {open === "appearance" && (
          <SectionCard icon={Palette} title={tN("theme.label")} subtitle={tN("theme.appearance_hint")}>
            <div className="space-y-3 px-5 py-5">
              <AppearancePicker roomy />
              <p className="text-xs text-muted-foreground">{tN("theme.palette_hint")}</p>
            </div>
          </SectionCard>
        )}
      </SectionedPage>
    </DashboardPage>
  );
}

export default function ProfilePageApp() {
  return (
    <RequireAuth>
      <Profile />
    </RequireAuth>
  );
}
