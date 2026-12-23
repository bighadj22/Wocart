import { useEffect, useState } from "react";
import { Blocks, ChevronRight, LayoutGrid } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import { Alert, NewBadge, PageHeader, Tabs } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { listApps, listBuiltInExtensions } from "@/features/apps/api";
import { appsByCategory, mayReadAnApp } from "@/features/apps/model";
import { AppStatusBadge, AppTile } from "@/features/apps/components/AppMarks";
import { dashboardExtension, ExtensionSignals, ExtensionTile, VerifiedBadge } from "@/features/apps/components/ExtensionMarks";
import { StandingBadge } from "@/features/apps/components/ExtensionOwner";
import type { AppSummary, BuiltInExtension } from "@/features/apps/types";

function AppsList() {
  const t = useT("apps");
  const common = useT("common");
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      setApps(await listApps());
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  if (failed)
    return (
      <Alert role="alert" tone="critical">
        <div className="flex-1">
          <p className="font-semibold">{t("page.load_error")}</p>
          <button type="button" onClick={() => void load()} className="mt-3 text-xs font-semibold underline underline-offset-4">
            {common("retry")}
          </button>
        </div>
      </Alert>
    );
  if (apps === null)
    return (
      <div role="status" aria-busy="true" className="grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((item) => <div key={item} className="h-28 shimmer rounded-xl" />)}
      </div>
    );
  if (apps.length === 0) return <p className="text-sm text-muted-foreground">{t("page.none")}</p>;

  return (
    <div className="space-y-8">
      {appsByCategory(apps).map(({ category, apps: listed }) => (
        <section key={category} aria-labelledby={`apps-${category}`}>
          <h2 id={`apps-${category}`} className="mb-3 text-xs font-semibold text-muted-foreground">
            {t(`categories.${category}`)}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {listed.map((app) => (
              <li key={app.key}>
                <a
                  href={`/apps/${app.key}`}
                  data-app={app.key}
                  className="group flex h-full items-start gap-3 rounded-xl bg-card p-4 shadow-card transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AppTile appKey={app.key} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-semibold text-foreground">{t(`names.${app.key}`)}</span>
                      <AppStatusBadge status={app.status} />
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t(`descriptions.${app.key}`)}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="mt-2.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type AppsTab = "apps" | "extensions";

const TAB_PARAM = "tab";

function tabInUrl(): AppsTab {
  return new URLSearchParams(window.location.search).get(TAB_PARAM) === "extensions" ? "extensions" : "apps";
}

function showTabInUrl(tab: AppsTab) {
  const url = new URL(window.location.href);
  if (tab === "extensions") url.searchParams.set(TAB_PARAM, tab);
  else url.searchParams.delete(TAB_PARAM);
  window.history.replaceState(window.history.state, "", url);
}

/** The code this store was built with, beyond the platform: one calm row each, opening its own page. */
function ExtensionsList({ extensions, failed, onRetry }: { extensions: BuiltInExtension[] | null; failed: boolean; onRetry: () => void }) {
  const t = useT("apps");
  const common = useT("common");
  const locale = useLocale();
  if (failed)
    return (
      <Alert role="alert" tone="critical">
        <div className="flex-1">
          <p className="font-semibold">{t("built_in.load_error")}</p>
          <button type="button" onClick={onRetry} className="mt-3 text-xs font-semibold underline underline-offset-4">
            {common("retry")}
          </button>
        </div>
      </Alert>
    );
  if (extensions === null)
    return (
      <div role="status" aria-busy="true" className="space-y-2">
        {[0, 1, 2].map((item) => <div key={item} className="h-16 shimmer rounded-xl" />)}
      </div>
    );
  return (
    <section aria-labelledby="apps-built-in">
      <h2 id="apps-built-in" className="sr-only">
        {t("built_in.title")}
      </h2>
      <p className="mb-3 text-xs text-muted-foreground">{t("built_in.subtitle")}</p>
      <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card shadow-card">
        {extensions.map((extension) => {
          const known = dashboardExtension(extension.key) !== null;
          const row = (
            <>
              <ExtensionTile extensionKey={extension.key} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-foreground">{extension.name}</span>
                  <StandingBadge extension={extension} size="sm" />
                  <VerifiedBadge extension={extension} />
                  <span className="text-xs text-muted-foreground">{t("built_in.version", { version: extension.version, publisher: extension.publisher })}</span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{extension.about[locale]}</span>
              </span>
              <span className="hidden shrink-0 sm:block">
                <ExtensionSignals extension={extension} />
              </span>
              {known && (
                <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
              )}
            </>
          );
          const signalsOnPhone = (
            <span className="block ps-16 pb-3 -mt-1 sm:hidden empty:hidden">
              <ExtensionSignals extension={extension} />
            </span>
          );
          return (
            <li key={extension.key} data-extension={extension.key}>
              {known ? (
                <a
                  href={`/apps/extensions/${encodeURIComponent(extension.key)}`}
                  className="group block transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-3 px-4 py-3.5">{row}</span>
                  {signalsOnPhone}
                </a>
              ) : (
                <div>
                  <div className="flex items-center gap-3 px-4 py-3.5">{row}</div>
                  {signalsOnPhone}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AppsAndExtensions() {
  const t = useT("apps");
  const [tab, setTab] = useState<AppsTab>(tabInUrl);
  const [extensions, setExtensions] = useState<BuiltInExtension[] | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      setExtensions(await listBuiltInExtensions());
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function choose(next: AppsTab) {
    setTab(next);
    showTabInUrl(next);
  }

  const hasExtensions = failed || (extensions !== null && extensions.length > 0);
  const shown: AppsTab = tab === "extensions" && (hasExtensions || extensions === null) ? "extensions" : "apps";

  return (
    <>
      {hasExtensions && (
        <Tabs
          label={t("built_in.tabs_label")}
          value={shown}
          onChange={choose}
          className="-mt-1 mb-5"
          items={[
            { key: "apps", label: t("built_in.tab_apps"), icon: LayoutGrid },
            { key: "extensions", label: t("built_in.tab_extensions"), icon: Blocks, count: extensions?.length },
          ]}
        />
      )}
      {shown === "apps" ? <AppsList /> : <ExtensionsList extensions={extensions} failed={failed} onRetry={() => void load()} />}
    </>
  );
}

function Gated() {
  const t = useT("apps");
  const auth = useT("auth");
  const tN = useT("navigation");
  const identity = useIdentity();
  return (
    <DashboardPage>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
              <LayoutGrid size={17} aria-hidden="true" />
            </span>
            <span>{t("page.title")}</span>
          </span>
        }
        badges={<NewBadge label={tN("badge.new")} />}
        subtitle={t("page.subtitle")}
      />
      {mayReadAnApp((scope) => canScope(identity, scope)) ? (
        <>
          <AppsAndExtensions />
        </>
      ) : (
        <Alert tone="critical">{auth("no_access")}</Alert>
      )}
    </DashboardPage>
  );
}

export default function AppsPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
