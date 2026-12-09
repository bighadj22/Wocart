import { BadgeCheck, Package } from "lucide-react";
import { Badge } from "@/components/ui";
import { useT } from "@/i18n/react";
import { EXTENSIONS, type BrowserExtension } from "@/extensions";
import type { BuiltInExtension } from "@/features/apps/types";

/** The dashboard's own copy of an extension the server lists, or null when this dashboard was built without it. */
export function dashboardExtension(key: string): BrowserExtension | null {
  return EXTENSIONS.find((extension) => extension.passport.key === key) ?? null;
}

export function ExtensionTile({ extensionKey, size = "default" }: { extensionKey: string; size?: "default" | "large" }) {
  const Icon = dashboardExtension(extensionKey)?.links?.[0]?.icon ?? Package;
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-xl bg-[var(--tone-neutral-bg)] text-foreground/75 shadow-[inset_0_0_0_1px_var(--border)] ${size === "large" ? "size-10" : "size-9"}`}
    >
      <Icon size={size === "large" ? 19 : 17} />
    </span>
  );
}

/** What deserves a look before anything else: the whole database, personal data, a secret not set. Nothing when all is calm. */
export function ExtensionSignals({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  const { storeDb, personalData, secrets } = extension.access;
  const missing = secrets.some((secret) => !secret.set);
  if (!storeDb && !personalData && !missing) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-signals={extension.key}>
      {storeDb && (
        <Badge tone="critical" size="sm">
          {t("built_in.signal_store_db")}
        </Badge>
      )}
      {personalData && (
        <Badge tone="warning" size="sm">
          {t("built_in.signal_personal_data")}
        </Badge>
      )}
      {missing && (
        <Badge tone="warning" size="sm">
          {t("built_in.signal_secret_missing")}
        </Badge>
      )}
    </span>
  );
}

/** Said only of an extension the platform verified: installed from npm under its publisher's own scope. */
export function VerifiedBadge({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  if (!extension.verifiedBy) return null;
  return (
    <span data-verified={extension.key} className="inline-flex">
      <Badge tone="info">
        <BadgeCheck size={13} aria-hidden="true" />
        {t("built_in.verified", { publisher: extension.verifiedBy })}
      </Badge>
    </span>
  );
}
