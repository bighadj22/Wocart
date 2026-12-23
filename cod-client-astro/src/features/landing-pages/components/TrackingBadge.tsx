import { Badge, type BadgeTone } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { TrackingStanding } from "../../../../../cod-shared/queries/tracking-config";

const NOT_USED: { tone: BadgeTone; key: string } = { tone: "warning", key: "tracking.badge_inactive" };
const LOOK: Record<TrackingStanding, { tone: BadgeTone; key: string }> = {
  own: { tone: "info", key: "tracking.badge_own" },
  store: { tone: "neutral", key: "tracking.badge_store" },
  none: { tone: "neutral", key: "tracking.badge_none" },
  tracking_off: NOT_USED,
  master_switch: NOT_USED,
  switched_off: NOT_USED,
};

/** Where a page's visits and sales are reported. Amber: it was given a pixel that is not used. */
export function TrackingBadge({ standing, testMode = false }: { standing: TrackingStanding; testMode?: boolean }) {
  const t = useT("landing-pages");
  if (standing === "own" && testMode) return <Badge tone="warning">{t("tracking.badge_own_test")}</Badge>;
  return <Badge tone={LOOK[standing].tone}>{t(LOOK[standing].key)}</Badge>;
}

/** Where a page's visits and sales are reported, in a sentence. */
export function standingText(standing: TrackingStanding, t: (key: string) => string): string {
  switch (standing) {
    case "own":
      return t("tracking.standing_own");
    case "store":
      return t("tracking.card_store_hint");
    case "none":
      return t("tracking.standing_none");
    case "tracking_off":
      return t("tracking.inactive_tracking_off");
    case "master_switch":
      return t("tracking.inactive_master_switch");
    case "switched_off":
      return t("tracking.inactive_switched_off");
  }
}
