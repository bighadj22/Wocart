import { useEffect, useState, type ReactNode } from "react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Badge, Card, LinkButton, PageHeader, Switch } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { listBuiltInExtensions, switchExtensionTools, toolsChangedMeanwhile } from "@/features/apps/api";
import { notify } from "@/lib/notify";
import { mayReadAnApp, storeDataLabel } from "@/features/apps/model";
import { dashboardExtension, ExtensionTile, VerifiedBadge } from "@/features/apps/components/ExtensionMarks";
import { ExtensionDataCard, ExtensionStandingCard, StandingBadge } from "@/features/apps/components/ExtensionOwner";
import { ExtensionSecretsCard, ExtensionSettingsCard } from "@/features/apps/components/ExtensionForm";
import { timingText } from "@/features/apps/extension-model";
import { relativeTime } from "@/lib/relative-time";
import type { BuiltInExtension, ExtensionToolsSwitch } from "@/features/apps/types";

const BACK = "/apps?tab=extensions";

const INSTALLED_FROM = { registry: "built_in.installed_npm", folder: "built_in.installed_folder", other: "built_in.installed_elsewhere" } as const;

function Row({ label, children, data }: { label: string; children: ReactNode; data?: string }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4" data-row={data}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code dir="ltr" className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
      {children}
    </code>
  );
}

/** Everything an extension reaches beyond its own code, as its passport declares it and the store enforces it. */
function Reach({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  const team = useT("team");
  const events = useT("events");
  const locale = useLocale();
  const { access } = extension;
  const reachesOutside = access.scopes.length > 0 || access.hosts.length > 0 || access.secrets.length > 0 || access.storeDb || access.media !== null;
  return (
    <Card title={t("built_in.reach_title")} subtitle={t("built_in.reach_note")} flush>
      <dl className="divide-y divide-border border-t border-border" data-extension-reach={extension.key}>
        {access.scopes.length > 0 && (
          <Row label={t("built_in.store_data")} data="store-data">
            <span className="flex flex-wrap gap-1.5">
              {access.scopes.map(({ scope, personalData }) => (
                <Badge key={scope} tone={personalData ? "warning" : "neutral"}>
                  {storeDataLabel(scope, team, t)}
                  {personalData && <span className="sr-only"> ({t("built_in.personal_data")})</span>}
                </Badge>
              ))}
            </span>
          </Row>
        )}
        {access.hosts.length > 0 && (
          <Row label={t("built_in.hosts")} data="hosts">
            <span className="flex flex-wrap gap-1.5">
              {access.hosts.map((host) => (
                <Code key={host}>{host}</Code>
              ))}
            </span>
          </Row>
        )}
        {access.media && (
          <Row label={t("built_in.media")} data="media">
            <span data-reach="media">{t("built_in.media_note")}</span>
          </Row>
        )}
        {extension.events.length > 0 && (
          <Row label={t("built_in.events")} data="events">
            <span className="flex flex-wrap gap-1.5">
              {extension.events.map((type) => (
                <Badge key={type} tone="neutral">
                  {events(`types.${type}`)}
                </Badge>
              ))}
            </span>
          </Row>
        )}
        {extension.storefront.length > 0 && (
          <Row label={t("built_in.blocks")} data="storefront">
            <ul className="space-y-1.5">
              {extension.storefront.map(({ block, label, about }) => (
                <li key={block}>
                  <span className="font-medium">{label[locale]}</span>
                  {about && <span className="block text-xs text-muted-foreground">{about[locale]}</span>}
                </li>
              ))}
            </ul>
          </Row>
        )}
        {access.storage.length > 0 && (
          <Row label={t("built_in.storage")} data="storage">
            <span className="flex flex-wrap gap-1.5">
              {access.storage.map(({ collection }) => (
                <Code key={collection}>{collection}</Code>
              ))}
            </span>
          </Row>
        )}
        {!reachesOutside && (
          <div className="px-4 py-3 text-sm text-muted-foreground" data-reach="own-only">
            {t("built_in.own_only")}
          </div>
        )}
      </dl>
    </Card>
  );
}

/** The jobs the store runs for it: when, and how the last one went. */
function Jobs({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  const locale = useLocale();
  return (
    <Card title={t("built_in.jobs_title")} subtitle={t("built_in.jobs_note")} flush>
      <ul className="divide-y divide-border border-t border-border" data-jobs={extension.key}>
        {extension.schedules.map((job) => (
          <li key={job.name} className="space-y-1.5 px-5 py-3.5" data-job={job.name}>
            <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <Code>{job.name}</Code>
              <span className="text-sm text-foreground">{timingText(job, locale, t)}</span>
            </span>
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>{job.lastFinishedAt ? t("built_in.job_last", { when: relativeTime(job.lastFinishedAt, locale) }) : t("built_in.job_never")}</span>
              {job.nextRunAt && extension.state.standing === "on" && <span>{Date.parse(job.nextRunAt) > Date.now() ? t("built_in.job_next", { when: relativeTime(job.nextRunAt, locale) }) : t("built_in.job_due")}</span>}
            </span>
            {job.lastError && (
              <Alert tone="warning">
                <span>
                  {t("built_in.job_failed")}{" "}
                  <code dir="ltr" className="text-xs [overflow-wrap:anywhere]">{job.lastError}</code>
                </span>
              </Alert>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const STATE_TONE = { on: "success", off: "neutral", "not-turned-on": "neutral", changed: "warning" } as const;
const STATE_LABEL = { on: "built_in.agents_state_on", off: "built_in.agents_state_off", "not-turned-on": "built_in.agents_state_not_turned_on", changed: "built_in.agents_state_changed" } as const;
const RISK = { read: { tone: "neutral", label: "built_in.risk_read" }, write: { tone: "info", label: "built_in.risk_write" }, destructive: { tone: "critical", label: "built_in.risk_destructive" } } as const;

/** Its AI tools, and the admin's switch: agents use them only while it is on, for the tools shown here. */
function Agents({ extension, isAdmin, onChanged }: { extension: BuiltInExtension; isAdmin: boolean; onChanged: () => Promise<void> }) {
  const t = useT("apps");
  const locale = useLocale();
  const [saving, setSaving] = useState(false);
  const toolsSwitch = extension.mcp;
  if (!toolsSwitch || extension.tools.length === 0) return null;
  const permissionLabel = (permission: string) => extension.permissions.find((entry) => entry.permission === permission)?.label[locale];

  async function change(next: boolean, current: ExtensionToolsSwitch) {
    setSaving(true);
    try {
      await switchExtensionTools(extension.key, next, current.fingerprint);
      notify.success(t(next ? "built_in.agents_turned_on" : "built_in.agents_turned_off", { name: extension.name }));
    } catch (error) {
      notify.error(t(toolsChangedMeanwhile(error) ? "built_in.agents_stale" : "built_in.agents_save_error"));
    } finally {
      await onChanged();
      setSaving(false);
    }
  }

  const on = toolsSwitch.state === "on";
  return (
    <Card
      title={t("built_in.agents_title")}
      subtitle={t("built_in.agents_note")}
      flush
      action={
        <Badge tone={STATE_TONE[toolsSwitch.state]} dot>
          {t(STATE_LABEL[toolsSwitch.state])}
        </Badge>
      }
    >
      <div className="border-t border-border" data-agents={extension.key} data-agents-state={toolsSwitch.state}>
        {toolsSwitch.state === "changed" && (
          <div className="px-4 pt-3">
            <Alert tone="warning">{t("built_in.agents_changed_note")}</Alert>
          </div>
        )}
        <ul className="divide-y divide-border">
          {extension.tools.map((tool) => (
            <li key={tool.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3" data-tool={tool.name}>
              <span className="min-w-0">
                <span className="block text-sm text-foreground">{tool.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{permissionLabel(tool.permission) ?? <Code>{tool.permission}</Code>}</span>
              </span>
              <Badge tone={RISK[tool.risk].tone}>{t(RISK[tool.risk].label)}</Badge>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-4 border-t border-border px-4 py-3">
          <span id={`agents-switch-${extension.key}`} className="text-sm text-foreground">
            {t("built_in.agents_switch")}
            {!isAdmin && <span className="mt-0.5 block text-xs text-muted-foreground">{t("built_in.agents_admin_only")}</span>}
            {isAdmin && !on && toolsSwitch.state !== "changed" && <span className="mt-0.5 block text-xs text-muted-foreground">{t("built_in.agents_off_note")}</span>}
          </span>
          <Switch checked={on} disabled={!isAdmin || saving} onChange={(next) => void change(next, toolsSwitch)} aria-labelledby={`agents-switch-${extension.key}`} />
        </div>
      </div>
    </Card>
  );
}

function Technical({ extension }: { extension: BuiltInExtension }) {
  const t = useT("apps");
  const { routes, tools } = extension;
  return (
    <Card title={t("built_in.details")} subtitle={t("built_in.details_note")} flush>
      <dl className="divide-y divide-border border-t border-border" data-technical={extension.key}>
        <Row label={t("built_in.key")}>
          <Code>{extension.key}</Code>
        </Row>
        {extension.package && (
          <Row label={t("built_in.package")} data="package">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Code>{extension.package.name}</Code>
              <span className="text-xs text-muted-foreground">{t(INSTALLED_FROM[extension.package.source])}</span>
            </span>
          </Row>
        )}
        <Row label={t("built_in.platform")}>
          <Code>{extension.platform}</Code>
        </Row>
        {routes.length > 0 && (
          <Row label={t("built_in.routes")} data="routes">
            <ul dir="ltr" className="space-y-1 font-mono text-xs">
              {routes.map((route) => (
                <li key={`${route.method} ${route.path}`} className="[overflow-wrap:anywhere]">
                  <span className="font-semibold">{route.method}</span> {route.path} <span className="text-muted-foreground">· {route.permission}</span>
                </li>
              ))}
            </ul>
          </Row>
        )}
        {tools.length > 0 && (
          <Row label={t("built_in.tools")} data="tools">
            <ul dir="ltr" className="space-y-1 font-mono text-xs">
              {tools.map((tool) => (
                <li key={tool.name} className="[overflow-wrap:anywhere]">
                  {tool.name} <span className="text-muted-foreground">· {tool.route} · {tool.permission}</span>
                </li>
              ))}
            </ul>
          </Row>
        )}
      </dl>
    </Card>
  );
}

function ExtensionPage({ extensionKey }: { extensionKey: string }) {
  const t = useT("apps");
  const auth = useT("auth");
  const common = useT("common");
  const locale = useLocale();
  const identity = useIdentity();
  const allowed = mayReadAnApp((scope) => canScope(identity, scope));
  const [extension, setExtension] = useState<BuiltInExtension | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      setExtension((await listBuiltInExtensions()).find((item) => item.key === extensionKey) ?? null);
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, extensionKey]);

  if (!allowed) return <Alert tone="critical">{auth("no_access")}</Alert>;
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
  if (extension === undefined)
    return (
      <div role="status" aria-busy="true" className="space-y-4">
        <div className="h-14 shimmer rounded-xl" />
        <div className="h-40 shimmer rounded-xl" />
      </div>
    );
  if (extension === null)
    return (
      <>
        <PageHeader backHref={BACK} backLabel={t("page.back")} title={t("built_in.not_found")} />
        <Alert tone="info">{t("built_in.not_found_note")}</Alert>
      </>
    );

  const isAdmin = identity?.role === "admin";
  const isOn = extension.state.standing === "on";
  const links = (isOn ? (dashboardExtension(extension.key)?.links ?? []) : []).filter((link) => canScope(identity, link.permission));

  return (
    <>
      <PageHeader
        backHref={BACK}
        backLabel={t("page.back")}
        media={<ExtensionTile extensionKey={extension.key} size="large" />}
        title={extension.name}
        badges={
          <>
            <StandingBadge extension={extension} />
            <VerifiedBadge extension={extension} />
            <Badge tone="neutral">{t("built_in.version_badge", { version: extension.version })}</Badge>
          </>
        }
        subtitle={
          <>
            {extension.about[locale]}
            <span className="mt-1 block text-xs">{t("built_in.publisher", { publisher: extension.publisher })}</span>
          </>
        }
        actions={
          links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {links.map((link, index) => (
                <LinkButton key={link.href} href={link.href} variant={index === 0 ? "primary" : "secondary"}>
                  {t("built_in.open", { page: link.label[locale] })}
                </LinkButton>
              ))}
            </div>
          )
        }
      />
      <div className="space-y-4" data-extension-page={extension.key}>
        <ExtensionStandingCard extension={extension} isAdmin={isAdmin} onChanged={load} />
        {extension.access.storeDb && (
          <Alert tone="critical">
            <span data-reach="store-db">
              <span className="block font-semibold">{t("built_in.store_db")}</span>
              <span className="block">{t("built_in.store_db_note")}</span>
            </span>
          </Alert>
        )}
        {extension.access.personalData && (
          <Alert tone="warning">
            <span data-reach="personal-data">{t("built_in.personal_data_note")}</span>
          </Alert>
        )}
        {isAdmin && extension.settings.length > 0 && <ExtensionSettingsCard extension={extension} onSaved={(settings) => setExtension({ ...extension, settings })} />}
        {extension.access.secrets.length > 0 && <ExtensionSecretsCard extension={extension} isAdmin={isAdmin} onSaved={load} />}
        {extension.schedules.length > 0 && <Jobs extension={extension} />}
        {extension.permissions.length > 0 && (
          <Card title={t("built_in.permissions")} subtitle={t("built_in.permissions_note")} flush>
            <ul className="divide-y divide-border border-t border-border">
              {extension.permissions.map(({ permission, label }) => (
                <li key={permission} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3" data-permission={permission}>
                  <span className="text-sm text-foreground">{label[locale]}</span>
                  <Code>{permission}</Code>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Reach extension={extension} />
        <Agents extension={extension} isAdmin={isAdmin} onChanged={load} />
        <Technical extension={extension} />
        {isAdmin && !isOn && <ExtensionDataCard extension={extension} onChanged={load} />}
      </div>
    </>
  );
}

export default function ExtensionPageApp({ extensionKey }: { extensionKey: string }) {
  return (
    <RequireAuth>
      <DashboardPage narrow>
        <ExtensionPage extensionKey={extensionKey} />
      </DashboardPage>
    </RequireAuth>
  );
}
