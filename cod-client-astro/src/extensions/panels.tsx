/**
 * Extensions' panels inside the dashboard's own pages (experimental). Each is
 * a card among the page's, titled by the platform, loaded only for a member
 * holding its permission while its extension is on. One that cannot load or
 * throws says so inside its own card: the page around it stays.
 */
import { lazy, Suspense, useMemo } from "react";
import { Alert, Card, ErrorBoundary, Skeleton } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { useLocale, useT } from "@/i18n/react";
import { useActiveExtensions } from "./active";
import { EXTENSIONS, type BrowserPanel, type PanelPlace } from "./index";
import { ExtensionProvider } from "./runtime/runtime";

function Panel({ extension, name, panel, id }: { extension: string; name: string; panel: BrowserPanel; id: string | null }) {
  const t = useT("apps");
  const locale = useLocale();
  const Body = useMemo(() => lazy(panel.load), [panel]);
  return (
    <div data-extension-panel={extension}>
      <Card title={panel.title[locale]} subtitle={t("built_in.panel_by", { name })}>
        <ErrorBoundary key={id} fallback={<Alert tone="warning">{t("built_in.panel_failed", { name })}</Alert>}>
          <Suspense fallback={<Skeleton className="h-16 w-full" />}>
            <ExtensionProvider extension={extension}>
              <Body place={panel.place} id={id} />
            </ExtensionProvider>
          </Suspense>
        </ErrorBoundary>
      </Card>
    </div>
  );
}

/** The panels extensions put on this page, for this record; nothing when there are none. */
export function ExtensionPanels({ place, id = null }: { place: PanelPlace; id?: string | null }) {
  const identity = useIdentity();
  const active = useActiveExtensions();
  const shown = EXTENSIONS.flatMap(({ passport, panels = [] }) =>
    active?.has(passport.key) ? panels.filter((panel) => panel.place === place && canScope(identity, panel.permission)).map((panel, index) => ({ passport, panel, index })) : [],
  );
  return shown.map(({ passport, panel, index }) => <Panel key={`${passport.key}-${index}`} extension={passport.key} name={passport.name} panel={panel} id={id} />);
}
