import { DashboardPage } from "@/components/layout/page";
import { Alert, PageHeader } from "@/components/ui";
import { RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { useT } from "@/i18n/react";
import { ActivityFeed } from "./ActivityFeed";

function Gated() {
  const t = useT("activity");
  const auth = useT("auth");
  const admin = useIdentity()?.role === "admin";
  return (
    <DashboardPage>
      <PageHeader title={t("page_title")} subtitle={t("page_subtitle")} />
      {admin ? (
        <ActivityFeed />
      ) : (
        <Alert role="alert" tone="critical">
          {auth("no_access")}
        </Alert>
      )}
    </DashboardPage>
  );
}

export default function ActivityPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
