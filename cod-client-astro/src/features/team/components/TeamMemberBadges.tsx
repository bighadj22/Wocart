import { Crown } from "lucide-react";
import { Badge } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { TeamMember } from "@/features/team/types";

export function StatusBadge({ status }: { status: TeamMember["status"] }) {
  const t = useT("team");
  return status === "active" ? (
    <Badge tone="success">{t("status.active")}</Badge>
  ) : (
    <Badge tone="neutral">{t("status.inactive")}</Badge>
  );
}

export function RoleBadge({ role }: { role: TeamMember["role"] }) {
  const common = useT("common");
  return role === "admin" ? (
    <Badge tone="warning">
      <Crown size={11} fill="currentColor" aria-hidden="true" />
      <span className="ms-1">{common("roles.admin")}</span>
    </Badge>
  ) : (
    <Badge tone="neutral">{common("roles.staff")}</Badge>
  );
}
