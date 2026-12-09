import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, LayoutGrid, Package } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Badge, NewBadge, PageHeader } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { listApps, listBuiltInExtensions } from "@/features/apps/api";
import { appsByCategory, mayReadAnApp, storeDataLabel } from "@/features/apps/model";
import { AppStatusBadge, AppTile } from "@/features/apps/components/AppMarks";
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

function ReachGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-3">
      <p className="text-[11px] font-semibold text-muted-foreground">{title}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

/** Everything an extension reaches beyond its own code, as its passport declares it and the store enforces it; personal data and the whole database said plainly. */
function ExtensionReach({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  const team = useT("team");
  const locale = useLocale();
  const { access, routes, tools } = extension;
  const reachesOutside = access.scopes.length > 0 || access.hosts.length > 0 || access.secrets.length > 0 || access.storeDb || access.media !== null;
  return (
    <div data-extension-reach={extension.key}>
      {access.storeDb && (
        <Alert tone="critical" className="mt-3 text-xs">
          <span data-reach="store-db">
            <span className="block font-semibold">{t("built_in.store_db")}</span>
            <span className="block">{t("built_in.store_db_note")}</span>
          </span>
        </Alert>
      )}
      {access.personalData && (
        <Alert tone="warning" className="mt-3 text-xs">
          <span data-reach="personal-data">{t("built_in.personal_data_note")}</span>
        </Alert>
      )}
      {access.scopes.length > 0 && (
        <ReachGroup title={t("built_in.store_data")}>
          {access.scopes.map(({ scope, personalData }) => (
            <Badge key={scope} tone={personalData ? "warning" : "neutral"}>
              {storeDataLabel(scope, team, t)}
              {personalData && <span className="sr-only"> ({t("built_in.personal_data")})</span>}
            </Badge>
          ))}
        </ReachGroup>
      )}
      {access.hosts.length > 0 && (
        <ReachGroup title={t("built_in.hosts")}>
          {access.hosts.map((host) => (
            <code key={host} dir="ltr" className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground">
              {host}
            </code>
          ))}
        </ReachGroup>
      )}
      {access.secrets.length > 0 && (
        <ReachGroup title={t("built_in.secrets")}>
          {access.secrets.map((secret) => (
            <span key={secret.name} className="flex flex-wrap items-center gap-1.5 text-xs text-foreground" data-secret={secret.name}>
              {secret.label[locale]}
              <Badge tone={secret.set ? "success" : "warning"} size="sm">
                {secret.set ? t("built_in.secret_set") : t("built_in.secret_missing")}
              </Badge>
              {!secret.set && (
                <span className="text-[11px] text-muted-foreground">
                  {t("built_in.secret_where")}{" "}
                  <code dir="ltr" className="font-mono">
                    {secret.binding}
                  </code>
                </span>
              )}
            </span>
          ))}
        </ReachGroup>
      )}
      {access.media && (
        <ReachGroup title={t("built_in.media")}>
          <span className="text-xs text-foreground" data-reach="media">
            {t("built_in.media_note")}
          </span>
        </ReachGroup>
      )}
      {access.storage.length > 0 && (
        <ReachGroup title={t("built_in.storage")}>
          {access.storage.map(({ collection }) => (
            <code key={collection} dir="ltr" className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground">
              {collection}
            </code>
          ))}
        </ReachGroup>
      )}
      {!reachesOutside && <span className="mt-3 block text-xs text-muted-foreground">{t("built_in.own_only")}</span>}
      {(routes.length > 0 || tools.length > 0) && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold text-muted-foreground">{t("built_in.details")}</summary>
          {routes.length > 0 && (
            <span className="mt-2 block">
              <span className="block text-[11px] font-semibold text-muted-foreground">{t("built_in.routes")}</span>
              <ul dir="ltr" className="mt-1 space-y-0.5 font-mono text-[11px] text-foreground">
                {routes.map((route) => (
                  <li key={`${route.method} ${route.path}`}>
                    {route.method} {route.path} <span className="text-muted-foreground">· {route.permission}</span>
                  </li>
                ))}
              </ul>
            </span>
          )}
          {tools.length > 0 && (
            <span className="mt-2 block">
              <span className="block text-[11px] font-semibold text-muted-foreground">{t("built_in.tools")}</span>
              <ul dir="ltr" className="mt-1 space-y-0.5 font-mono text-[11px] text-foreground">
                {tools.map((tool) => (
                  <li key={tool.name}>
                    {tool.name} <span className="text-muted-foreground">· {tool.requires.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </span>
          )}
        </details>
      )}
    </div>
  );
}

/** The code this store was built with, beyond the platform, so its owner always sees it. Nothing when there is none. */
function BuiltIntoStore() {
  const t = useT("apps");
  const common = useT("common");
  const locale = useLocale();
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

  if (failed)
    return (
      <Alert role="alert" tone="critical">
        <div className="flex-1">
          <p className="font-semibold">{t("built_in.load_error")}</p>
          <button type="button" onClick={() => void load()} className="mt-3 text-xs font-semibold underline underline-offset-4">
            {common("retry")}
          </button>
        </div>
      </Alert>
    );
  if (!extensions || extensions.length === 0) return null;

  return (
    <section aria-labelledby="apps-built-in" className="mt-10">
      <h2 id="apps-built-in" className="text-xs font-semibold text-muted-foreground">
        {t("built_in.title")}
      </h2>
      <p className="mb-3 mt-1 text-xs text-muted-foreground">{t("built_in.subtitle")}</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {extensions.map((extension) => (
          <li key={extension.key} data-extension={extension.key} className="flex h-full items-start gap-3 rounded-xl bg-card p-4 shadow-card">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Package size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">{extension.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t("built_in.version", { version: extension.version, publisher: extension.publisher })}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{extension.about[locale]}</span>
              {extension.permissions.length > 0 && (
                <span className="mt-3 block">
                  <span className="block text-[11px] font-semibold text-muted-foreground">{t("built_in.permissions")}</span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    {extension.permissions.map(({ permission, label }) => (
                      <Badge key={permission} tone="neutral">
                        {label[locale]}
                      </Badge>
                    ))}
                  </span>
                </span>
              )}
              <ExtensionReach extension={extension} />
            </div>
          </li>
        ))}
      </ul>
    </section>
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
            <span className="grid size-9 place-items-center rounded-xl bg-[var(--tone-magic-bg)] text-[var(--tone-magic-text)] shadow-[inset_0_0_0_1px_var(--tone-magic-border)]">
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
          <AppsList />
          <BuiltIntoStore />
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
