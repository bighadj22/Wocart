import { useState } from "react";
import { ArrowRight, Settings2 } from "lucide-react";
import { LoadedPart } from "@/components/LoadedPart";
import { useConversionEventLabel } from "@/components/tracking/ConversionEventPicker";
import { Alert, Button, Card } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import type { Loaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { relativeTime } from "@/lib/relative-time";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import type { LandingPageTrackingActivity, LandingPageTrackingState } from "../types";
import { LandingPageTrackingDialog } from "./LandingPageTrackingDialog";
import { standingText, TrackingBadge } from "./TrackingBadge";

/** Which pixel the page's visits and sales are reported to, the last one reported, and the way to change it. */
export function LandingPagePixelCard({ landingPageId, tracking, canManage }: { landingPageId: string; tracking: Loaded<LandingPageTrackingState>; canManage: boolean }) {
  return (
    <LoadedPart of={tracking} height="h-40">
      {(state) => <Pixel landingPageId={landingPageId} state={state} canManage={canManage} onSaved={tracking.reload} />}
    </LoadedPart>
  );
}

function Pixel({ landingPageId, state: { config, standing, ownPixelAllowed, lastEvent }, canManage, onSaved }: { landingPageId: string; state: LandingPageTrackingState; canManage: boolean; onSaved: () => void }) {
  const t = useT("landing-pages");
  const conversionEventLabel = useConversionEventLabel();
  const canSeeMeta = canScope(useIdentity(), SCOPES.META_READ);
  const [editing, setEditing] = useState(false);
  const unused = config !== null && standing !== "own";

  return (
    <Card title={t("tracking.card_title")} action={<TrackingBadge standing={standing} testMode={config?.testMode} />}>
      <div className="space-y-3">
        {unused ? (
          <Alert tone="warning">{standingText(standing, t)}</Alert>
        ) : (
          <p className="text-sm text-muted-foreground">{standingText(standing, t)}</p>
        )}
        {config && (
          <dl className="space-y-1.5 text-sm">
            {config.adAccountName && <Fact name={t("tracking.card_account")} value={config.adAccountName} />}
            <Fact name={t("tracking.card_pixel")} value={<span dir="ltr" className="tabular-nums">{config.pixelId}</span>} />
            <Fact name={t("tracking.card_event")} value={conversionEventLabel(config.conversionEvent)} />
          </dl>
        )}
        {lastEvent && <LastEvent event={lastEvent} />}
        {!ownPixelAllowed && (
          <>
            {!config && <p className="text-xs text-muted-foreground">{t("tracking.own_not_allowed")}</p>}
            {canSeeMeta && (
              <a href="/apps/meta" className="inline-flex items-center gap-1 text-sm font-semibold text-link underline-offset-4 hover:underline">
                {t("tracking.open_meta_app")}
                <ArrowRight size={14} aria-hidden="true" className="rtl:rotate-180" />
              </a>
            )}
          </>
        )}
        {canManage && (ownPixelAllowed || config) && (
          <Button type="button" variant="secondary" className="w-full" onClick={() => setEditing(true)}>
            <Settings2 size={15} aria-hidden="true" />
            {config ? t("tracking.card_edit") : t("tracking.card_add")}
          </Button>
        )}
      </div>
      <LandingPageTrackingDialog landingPageId={landingPageId} existing={config} open={editing} onClose={() => setEditing(false)} onSaved={onSaved} />
    </Card>
  );
}

function Fact({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{name}</dt>
      <dd className="min-w-0 truncate font-medium text-foreground">{value}</dd>
    </div>
  );
}

/** Proof, not only configuration: the last sale told to Meta, or why Meta did not take it. */
function LastEvent({ event: { eventName, status, error, sentAt, pixelId } }: { event: LandingPageTrackingActivity }) {
  const t = useT("landing-pages");
  const locale = useLocale();
  const failed = status === "failed";
  const said = failed ? t("tracking.last_event_failed") : status === "sent" ? t("tracking.last_event_sent") : t("tracking.last_event_not_sent");
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
      <p className={failed ? "font-medium text-destructive" : "font-medium text-foreground"}>{said}</p>
      {failed && error && (
        <p dir="auto" className="break-words">
          {error}
        </p>
      )}
      <p>
        <span dir="ltr">{pixelId ? `${eventName} ••••${pixelId.slice(-4)}` : eventName}</span> · {relativeTime(sentAt, locale)}
      </p>
    </div>
  );
}
