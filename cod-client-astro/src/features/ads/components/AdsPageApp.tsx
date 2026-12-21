import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarDays, Check, CheckCircle2, ChevronRight, Copy, Info, Megaphone, Scale, ShoppingBag } from "lucide-react";
import { Alert, Badge, Button, Card, CellEmpty, Dialog, EmptyState, InfoTip, LinkButton, PageHeader, Select, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSkeleton, Tabs } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import { useLocale, useT } from "@/i18n/react";
import { relativeTime } from "@/lib/relative-time";
import { formatStoreDay, storeDay } from "@/lib/store-time";
import { wilayaLabel } from "@/lib/places";
import { META_URL_TEMPLATE } from "../../../../../cod-shared/marketing/meta/url-template";
import { getAdsReport } from "../api";
import { formatIn } from "./RealCostSheet";
import { formatAdDinars, formatForeign, formatRoas, formatSpend, Head, MiniStats, numberLocale, percent } from "./table-parts";
import { CreativeTable, PlacementTable } from "./BreakdownTables";
import { GROUP_EDGE, Metric, MetricTable } from "./MetricTable";
import { accountMoney, COLUMNS, orderStages, resultPending, STAGES, type Stage, healthOf, lastSyncedAt, metaSays, PERIODS, periodDays, rowsAt, spendParts, verdictOf, type HealthItem, type Level, type PeriodKey, type Verdict } from "../report-model";
import type { AdsReport, ProductRow, ReportPart, ReportRow } from "../types";

type View = Level | "product" | "wilaya" | "placement" | "creative";

/** The views that are a breakdown of the whole period, not Meta's campaigns, ad sets and ads. */
const BREAKDOWNS: readonly View[] = ["product", "wilaya", "placement", "creative"];
type Within = { campaignId?: string; campaignName?: string; adsetId?: string; adsetName?: string };
type T = ReturnType<typeof useT>;
type Locale = ReturnType<typeof useLocale>;

/**
 * The ads report: what the ads spent and what they really brought. The few
 * numbers that matter on top, one table to drill into, and everything that
 * keeps the numbers from being whole in one Data health panel.
 */
function Gated() {
  const t = useT("ads");
  const common = useT("common");
  const locale = useLocale();
  const identity = useIdentity();
  const canRead = canScope(identity, "finance:read");
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const [view, setView] = useState<View>("campaign");
  const [within, setWithin] = useState<Within>({});
  const [healthOpen, setHealthOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [report, setReport] = useState<AdsReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const days = periodDays(period, storeDay());

  useEffect(() => {
    if (!canRead) return;
    let current = true;
    setReport(null);
    setFailed(false);
    getAdsReport(days.from, days.to)
      .then((loaded) => current && setReport(loaded))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [canRead, period, version]);

  if (!canRead) {
    return (
      <DashboardPage>
        <Alert tone="critical">{t("page.no_access")}</Alert>
      </DashboardPage>
    );
  }

  const followed = report?.accounts.filter((a) => a.followed) ?? [];
  const ready = report !== null && followed.length > 0;
  const health = report ? healthOf(report) : null;

  function showView(next: View) {
    setView(next);
    if (next === "campaign") setWithin({});
  }

  const views: { key: View; label: string; count?: number }[] = report
    ? [
        { key: "campaign", label: t("table.levels.campaign"), count: report.campaigns.length },
        { key: "adset", label: t("table.levels.adset"), count: report.adsets.length },
        { key: "ad", label: t("table.levels.ad"), count: report.ads.length },
        { key: "product", label: t("table.levels.product"), count: report.products?.length },
        { key: "wilaya", label: t("table.levels.wilaya") },
        { key: "placement", label: t("table.levels.placement") },
        { key: "creative", label: t("table.levels.creative") },
      ]
    : [];

  function open(row: ReportRow) {
    if (row.level === "campaign") {
      setWithin({ campaignId: row.id, campaignName: row.name });
      setView("adset");
    } else if (row.level === "adset") {
      const campaign = report?.campaigns.find((c) => c.id === row.campaignId);
      setWithin({ campaignId: row.campaignId ?? undefined, campaignName: campaign?.name ?? within.campaignName, adsetId: row.id, adsetName: row.name });
      setView("ad");
    }
  }

  return (
    <DashboardPage wide>
      <PageHeader title={t("page.title")} subtitle={t("page.subtitle")} className="mb-5" actions={ready ? <SyncStamp at={lastSyncedAt(report)} /> : undefined} />
      <div className="@container space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Select
            variant="pill"
            wrapperClassName="inline-flex"
            triggerClassName="h-8 text-sm pointer-coarse:h-10"
            aria-label={t("page.period")}
            prefix={<CalendarDays size={14} aria-hidden="true" className="text-muted-foreground" />}
            value={period}
            onChange={(event) => setPeriod(event.currentTarget.value as PeriodKey)}
          >
            {PERIODS.map((key) => (
              <option key={key} value={key}>
                {t(`page.periods.${key}`)}
              </option>
            ))}
          </Select>
          <span className="order-last flex basis-full flex-wrap items-center gap-x-3 gap-y-1 @3xl:order-none @3xl:basis-auto">
            <span className="text-xs text-muted-foreground">{t("page.dates", { from: formatStoreDay(days.from, locale), to: formatStoreDay(days.to, locale) })}</span>
            {ready && <ShownAccounts names={followed.map((a) => a.name)} />}
          </span>
          {ready && health && <HealthButton fix={health.fix.length} onOpen={() => setHealthOpen(true)} />}
        </div>

        {failed ? (
          <Alert role="alert" tone="critical">
            <p className="flex-1 font-semibold">{t("page.load_error")}</p>
            <button type="button" onClick={() => setVersion((v) => v + 1)} className="text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </Alert>
        ) : !report ? (
          <div className="space-y-4" role="status" aria-busy="true">
            <div className="h-28 shimmer rounded-xl" />
            <Card flush className="overflow-hidden">
              <TableSkeleton rows={5} columns={7} />
            </Card>
          </div>
        ) : !ready ? (
          <Onboarding />
        ) : (
          <>
            <Summary report={report} onCheck={() => setCheckOpen(true)} />
            <Card flush className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
                <div className="hidden min-w-0 items-center gap-2 @3xl:flex">
                  <Tabs<View> label={t("table.level")} value={view} onChange={showView} items={views.filter((v) => !BREAKDOWNS.includes(v.key))} />
                  <span aria-hidden="true" className="h-5 w-px bg-border" />
                  <span className="text-xs text-muted-foreground">{t("table.by")}</span>
                  <Tabs<View> label={t("table.breakdowns")} value={view} onChange={showView} items={views.filter((v) => BREAKDOWNS.includes(v.key))} />
                </div>
                <Select size="sm" wrapperClassName="min-w-0 flex-1 @3xl:hidden" aria-label={t("table.level")} prefix={<span className="text-muted-foreground">{t("table.view")}</span>} value={view} onChange={(event) => showView(event.currentTarget.value as View)}>
                  {views.map(({ key, label, count }) => (
                    <option key={key} value={key}>
                      {count === undefined ? label : `${label} · ${count}`}
                    </option>
                  ))}
                </Select>
              </div>
              {!BREAKDOWNS.includes(view) && within.campaignId && (
                <Breadcrumb
                  within={within}
                  onAll={() => {
                    setWithin({});
                    setView("campaign");
                  }}
                  onCampaign={() => {
                    setWithin({ campaignId: within.campaignId, campaignName: within.campaignName });
                    setView("adset");
                  }}
                />
              )}
              {view === "wilaya" ? (
                <WilayaTable report={report} />
              ) : view === "placement" ? (
                <PlacementTable report={report} />
              ) : view === "creative" ? (
                <CreativeTable report={report} />
              ) : view === "product" ? (
                <ProductTable products={report.products} />
              ) : (
                <LevelTable report={report} rows={rowsAt(report, view, within)} level={view} within={within} onOpen={open} />
              )}
            </Card>
          </>
        )}
      </div>
      {healthOpen && health && <HealthPanel health={health} onClose={() => setHealthOpen(false)} />}
      {checkOpen && report && <CheckPanel report={report} onClose={() => setCheckOpen(false)} />}
    </DashboardPage>
  );
}

/** The ad accounts the page counts: the followed ones, with the way to change them. */
function ShownAccounts({ names }: { names: string[] }) {
  const t = useT("ads");
  const locale = useLocale();
  const list = new Intl.ListFormat(locale, { style: "short", type: "conjunction" }).format(names);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="truncate max-w-64" title={list}>
        {t("page.accounts", { names: list })}
      </span>
      <InfoTip label={t("page.accounts_label")}>{t("page.accounts_tip")}</InfoTip>
      <a href="/apps/meta?tab=ads" className="shrink-0 font-medium text-foreground underline-offset-4 hover:underline">
        {t("page.change_accounts")}
      </a>
    </span>
  );
}

function SyncStamp({ at }: { at: string | null }) {
  const t = useT("ads");
  const locale = useLocale();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${at ? "bg-[var(--tone-success-text)]" : "bg-[var(--tone-warning-text)]"}`} />
      {at ? t("page.updated", { time: relativeTime(at, locale) }) : t("page.syncing")}
    </span>
  );
}

function HealthButton({ fix, onOpen }: { fix: number; onOpen: () => void }) {
  const t = useT("ads");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="ms-auto inline-flex h-8 items-center gap-2 rounded-full bg-card px-3 text-sm font-medium text-foreground shadow-button transition-colors hover:bg-subtle pointer-coarse:h-10"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${fix > 0 ? "bg-[var(--tone-warning-text)]" : "bg-[var(--tone-success-text)]"}`} />
      {fix > 0 ? t("health.button_fix", { count: fix }) : t("health.button_ok")}
      <ChevronRight size={14} aria-hidden="true" className="text-muted-foreground rtl:rotate-180" />
    </button>
  );
}

function Onboarding() {
  const t = useT("ads");
  return (
    <Card>
      <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center">
        <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
          <Megaphone size={20} />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-foreground">{t("page.empty_title")}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("page.empty_body")}</p>
        <ol className="mt-6 grid w-full gap-2 text-start sm:grid-cols-3">
          {[1, 2, 3].map((step) => (
            <li key={step} className="flex items-start gap-2.5 rounded-lg border border-border p-3 text-sm text-foreground">
              <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-semibold text-background">
                {step}
              </span>
              {t(`page.empty_step_${step}`)}
            </li>
          ))}
        </ol>
        <LinkButton href="/apps/meta?tab=ads" className="mt-6">
          {t("page.empty_action")}
        </LinkButton>
      </div>
    </Card>
  );
}

/** An amount's number and currency on one line: "2,002.02 DA" never breaks before "DA". */
const keepTogether = (amount: string) => amount.replace(/ /g, "\u00a0");

/** The order stages' colours, the same as the home page's queues. */
const STAGE_COLOR: Record<Stage, string> = {
  to_confirm: "var(--chart-to_confirm)",
  to_ship: "var(--chart-to_ship)",
  in_delivery: "var(--chart-on_the_way)",
  delivered: "var(--chart-delivered)",
  returned: "var(--chart-returns)",
  cancelled: "var(--chart-cancelled)",
};

/**
 * The whole period in one card, read top to bottom as a COD merchant runs
 * the business: what the ads cost, the orders they brought, what got
 * delivered and what is left; then where every order is now; then, in one
 * line, Meta's own count, with everything needed to check it against Ads
 * Manager one click away.
 */
function Summary({ report, onCheck }: { report: AdsReport; onCheck: () => void }) {
  const t = useT("ads");
  const locale = useLocale();
  const { metrics: m, derived: d } = report.totals;
  const spend = spendParts(m);
  const meta = metaSays(report.totals, report.resultKind);
  const count = (value: number) => value.toLocaleString(numberLocale(locale));
  const money = (value: number | null) => (value === null ? "—" : formatAdDinars(value, locale));
  const accounts = report.byAccount ?? [];
  const pending = resultPending(m);
  const stages = orderStages(m);
  const finished = stages.delivered + stages.returned + stages.cancelled;
  const repeats = m.repeats ?? 0;

  const figures: { key: string; label: string; tip: string; value: ReactNode; lines: ReactNode[]; tone?: "success" | "critical" | "muted" }[] = [
    {
      key: "spend",
      label: t("kpi.spend"),
      tip: t("kpi.spend_tip"),
      value: spend.dinars !== null ? formatAdDinars(spend.dinars, locale) : formatForeign(spend.foreign[0]!, locale),
      lines: [
        spend.foreign.length > 0 && spend.dinars !== null ? <span className="text-tone-warning-text">{t("kpi.spend_unrated", { amount: `⁦${spend.foreign.map((f) => keepTogether(formatForeign(f, locale))).join(" + ")}⁩` })}</span> : null,
        accounts.length > 0 ? (
          <button type="button" onClick={onCheck} className="text-start underline decoration-muted-foreground/40 underline-offset-4 hover:text-foreground">
            {t("summary.accounts", { count: accounts.length, currencies: [...new Set(accounts.map((a) => a.currency))].join(" + ") })}
          </button>
        ) : null,
      ],
    },
    {
      key: "orders",
      label: t("kpi.orders"),
      tip: t("kpi.orders_tip"),
      value: count(m.orders),
      lines: [d.costPerOrder !== null ? t("summary.per_order", { amount: money(d.costPerOrder) }) : null, repeats > 0 ? t("kpi.repeats_included", { count: repeats }) : null],
    },
    {
      key: "delivered",
      label: t("kpi.delivered"),
      tip: t("kpi.delivered_tip"),
      value: count(m.delivered),
      lines: [d.costPerDelivered !== null ? t("summary.per_delivered", { amount: money(d.costPerDelivered) }) : t("summary.none_delivered"), d.deliveryRate !== null ? t("kpi.delivery_rate", { rate: percent(d.deliveryRate, locale) }) : null],
    },
    {
      key: "roas",
      label: t("kpi.roas"),
      tip: t("kpi.roas_tip"),
      value: d.roas === null || pending ? "—" : formatRoas(d.roas, locale),
      lines: [pending ? t("summary.roas_pending") : t("summary.roas_hint"), d.orderedRoas !== null ? t("summary.roas_if_all", { roas: formatRoas(d.orderedRoas, locale) }) : null],
      tone: d.roas === null || pending ? "muted" : undefined,
    },
    {
      key: "contribution",
      label: t("kpi.contribution"),
      tip: t("kpi.contribution_tip"),
      value: d.contribution === null || pending ? "—" : formatAdDinars(d.contribution, locale),
      lines: [d.contribution === null ? <span className="text-tone-warning-text">{t("kpi.needs_rate", { currencies: m.unratedSpend.map((x) => x.currency).join(", ") })}</span> : pending ? t("summary.pending") : t("kpi.contribution_hint")],
      tone: d.contribution === null || pending ? "muted" : d.contribution >= 0 ? "success" : "critical",
    },
  ];

  return (
    <Card flush className="overflow-hidden">
      <div className="grid grid-cols-2 gap-px bg-border @3xl:grid-cols-5">
        {figures.map(({ key, label, tip, value, lines, tone }, index) => (
          <div key={key} className={`min-w-0 bg-card p-4 @md:p-5 ${index === figures.length - 1 && figures.length % 2 === 1 ? "col-span-2 @3xl:col-span-1" : ""}`}>
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground @md:text-sm">
              <span className="truncate">{label}</span>
              <InfoTip label={label}>{tip}</InfoTip>
            </span>
            <span className={`mt-2 block truncate text-2xl font-semibold leading-none tabular-nums @md:text-[1.75rem] ${tone === "success" ? "text-tone-success-text" : tone === "critical" ? "text-tone-critical-text" : tone === "muted" ? "text-muted-foreground" : "text-foreground"}`}>{value}</span>
            <span className="mt-2 block space-y-0.5 text-xs text-muted-foreground">
              {lines.filter(Boolean).map((line, i) => (
                <span key={i} className="block">
                  {line}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>

      {m.orders > 0 && (
        <section className="border-t border-border px-4 py-4 @md:px-5" aria-labelledby="ads-stages">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="ads-stages" className="text-sm font-semibold text-foreground">
              {t("summary.stages_title", { count: m.orders })}
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              {finished < m.orders ? t("summary.stages_open", { finished: count(finished), total: count(m.orders) }) : t("summary.stages_done")}
              <InfoTip label={t("summary.stages_title", { count: m.orders })}>{t("summary.stages_tip")}</InfoTip>
            </span>
          </div>
          <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={STAGES.map((stage) => `${t(`summary.stage.${stage}`)} ${stages[stage]}`).join(", ")}>
            {STAGES.filter((stage) => stages[stage] > 0).map((stage) => (
              <span
                key={stage}
                className="h-full origin-left animate-[cf-grow_600ms_var(--ease-out-quint)_both] first:rounded-s-full last:rounded-e-full rtl:origin-right"
                style={{ flexGrow: stages[stage], flexBasis: 0, minWidth: 4, backgroundColor: STAGE_COLOR[stage] }}
              />
            ))}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2 @xl:grid-cols-3 @4xl:flex @4xl:flex-wrap">
            {STAGES.map((stage) => (
              <li key={stage} className={`inline-flex items-center gap-2 text-sm ${stages[stage] === 0 ? "text-muted-foreground" : "text-foreground"}`}>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: stages[stage] === 0 ? "var(--color-border)" : STAGE_COLOR[stage] }} />
                {t(`summary.stage.${stage}`)}
                <span className="font-semibold tabular-nums">{count(stages[stage])}</span>
                {stages[stage] > 0 && <span className="text-xs tabular-nums text-muted-foreground">{percent(stages[stage] / m.orders, locale)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(m.orders > 0 || meta) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border bg-subtle/60 px-4 py-2.5 text-xs text-muted-foreground @md:px-5">
          <span>
            {meta?.kind === "purchases" ? t("summary.meta_line", { count: meta.count, sent: count(m.sentToMeta ?? 0) }) : meta ? t(`kpi.meta_${meta.kind}`, { count: meta.count }) : t("kpi.meta_none")}
          </span>
          <button type="button" onClick={onCheck} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline underline-offset-4">
            {t("summary.check")}
            <ChevronRight size={13} aria-hidden="true" className="rtl:rotate-180" />
          </button>
        </div>
      )}
    </Card>
  );
}

/**
 * Everything needed to check the page against Ads Manager, out of the way
 * until asked for: each ad account's spend in its own currency and the dinars
 * it was counted at, then the orders beside what Meta was told and counted.
 */
function CheckPanel({ report, onClose }: { report: AdsReport; onClose: () => void }) {
  const t = useT("ads");
  const locale = useLocale();
  const m = report.totals.metrics;
  const meta = metaSays(report.totals, report.resultKind);
  const count = (value: number) => value.toLocaleString(numberLocale(locale));
  const accounts = report.byAccount ?? [];
  const repeats = m.repeats ?? 0;
  const sent = m.sentToMeta ?? 0;
  const metaCount = meta?.kind === "purchases" ? meta.count : 0;
  const repeatsSent = report.tracking.repeatOrdersSent ?? 0;
  const repeatsHeld = repeats - repeatsSent;
  const otherNotSent = m.orders - sent - repeatsHeld;
  const notes: string[] = [];
  if (repeatsHeld > 0) notes.push(t("versus.repeats_held", { count: repeatsHeld }));
  if (repeatsSent > 0) notes.push(t("versus.repeats_sent", { count: repeatsSent }));
  if (otherNotSent > 0) notes.push(t("versus.not_sent", { count: otherNotSent }));
  if (sent > metaCount) notes.push(t("versus.meta_fewer", { count: sent - metaCount }));
  else if (metaCount > sent) notes.push(t("versus.meta_more", { count: metaCount - sent }));
  const rateOf = (currency: string, perUnit: number | null) =>
    perUnit === null ? <span className="text-tone-warning-text">{t("accounts_table.no_rate")}</span> : t("accounts_table.rate", { unit: formatIn(1, currency, locale), dinars: formatIn(perUnit, "DZD", locale, perUnit < 10 ? 4 : 2) });
  const steps = [
    { key: "orders", label: t("versus.orders"), value: m.orders, hint: repeats > 0 ? t("versus.orders_hint", { first: count(m.orders - repeats), repeats: count(repeats) }) : t("versus.orders_hint_none") },
    { key: "sent", label: t("versus.sent"), value: sent, hint: t("versus.sent_tip") },
    { key: "meta", label: t("versus.meta"), value: metaCount, hint: t("versus.meta_tip") },
  ];
  return (
    <Dialog open onClose={onClose} placement="end" title={t("check.title")} description={t("check.subtitle")} icon={<Scale size={17} aria-hidden="true" />}>
      <div className="space-y-7">
        {accounts.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-foreground">{t("check.spend_title")}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("accounts_table.tip")}</p>
            <ul className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border">
              {accounts.map((row) => {
                const money = accountMoney(row.metrics, row.currency);
                return (
                  <li key={row.accountId} className="px-3 py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <bdi className="truncate font-medium text-foreground">{row.name}</bdi>
                        <Badge size="sm" tone="neutral">
                          {row.currency}
                        </Badge>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">{money.dinars === null ? "—" : formatAdDinars(money.dinars, locale)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      <span>{t("check.charged", { amount: formatIn(money.charged, row.currency, locale) })}</span>
                      <span aria-hidden="true">×</span>
                      <span>{rateOf(row.currency, money.perUnit)}</span>
                    </div>
                    {row.derived.metaRoas !== null && (
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {t("check.meta_roas", { roas: formatRoas(row.derived.metaRoas, locale), purchases: count(row.metrics.metaPurchases) })}
                      </div>
                    )}
                  </li>
                );
              })}
              {accounts.length > 1 && (
                <li className="flex items-center justify-between bg-subtle/60 px-3 py-2.5 text-sm font-semibold">
                  <span>{t("kpi.spend")}</span>
                  <span className="tabular-nums">{formatSpend(m, locale)}</span>
                </li>
              )}
            </ul>
          </section>
        )}
        {(m.orders > 0 || meta) && (
          <section>
            <h3 className="text-sm font-semibold text-foreground">{t("versus.title")}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("versus.title_tip")}</p>
            <ol className="mt-3 space-y-2">
              {steps.map((step, index) => (
                <li key={step.key} className="flex gap-3 rounded-lg border border-border p-3">
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-foreground">{step.label}</span>
                      <span className="text-lg font-semibold leading-none tabular-nums text-foreground">{count(step.value)}</span>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">{step.hint}</span>
                  </span>
                </li>
              ))}
            </ol>
            {repeatsHeld > 0 && (
              <a href="/orders?metaHeldBack=true" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline">
                {t("check.see_held", { count: repeatsHeld })}
                <ChevronRight size={14} aria-hidden="true" className="rtl:rotate-180" />
              </a>
            )}
            {notes.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                {notes.map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                    {note}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}

function Breadcrumb({ within, onAll, onCampaign }: { within: Within; onAll: () => void; onCampaign: () => void }) {
  const t = useT("ads");
  const crumb = "max-w-[16rem] truncate rounded-md px-1.5 py-0.5 hover:bg-foreground/[0.05] hover:text-foreground";
  return (
    <nav aria-label={t("table.level")} className="flex min-w-0 items-center gap-1 border-b border-border px-3 py-2 text-sm text-muted-foreground">
      <button type="button" onClick={onAll} className={crumb}>
        {t("table.all")}
      </button>
      <ChevronRight size={13} aria-hidden="true" className="shrink-0 rtl:rotate-180" />
      {within.adsetId ? (
        <>
          <button type="button" onClick={onCampaign} className={crumb}>
            <bdi>{within.campaignName}</bdi>
          </button>
          <ChevronRight size={13} aria-hidden="true" className="shrink-0 rtl:rotate-180" />
          <span className="max-w-[16rem] truncate px-1.5 font-medium text-foreground" aria-current="page">
            <bdi>{within.adsetName}</bdi>
          </span>
        </>
      ) : (
        <span className="max-w-[16rem] truncate px-1.5 font-medium text-foreground" aria-current="page">
          <bdi>{within.campaignName}</bdi>
        </span>
      )}
    </nav>
  );
}


/** Campaigns, ad sets or ads: each with its ad account and where it sits, and every number in one table. */
function LevelTable({ report, rows, level, within, onOpen }: { report: AdsReport; rows: ReportRow[]; level: Level; within: Within; onOpen: (row: ReportRow) => void }) {
  const t = useT("ads");
  if (rows.length === 0) return <EmptyState compact icon={<Megaphone />} title={t("table.no_rows_title")} description={t("table.no_rows_body")} />;
  const accounts = new Map(report.accounts.map((account) => [account.accountId, account]));
  const showAccount = new Set(rows.map((row) => row.accountId)).size > 1 || report.accounts.filter((a) => a.followed).length > 1;
  const campaigns = new Map(report.campaigns.map((row) => [row.id, row.name]));
  const adsets = new Map(report.adsets.map((row) => [row.id, row.name]));

  function where(row: ReportRow): string | null {
    const path: string[] = [];
    if (row.level !== "campaign" && !within.campaignId && row.campaignId) path.push(campaigns.get(row.campaignId) ?? "");
    if (row.level === "ad" && !within.adsetId && row.adsetId) path.push(adsets.get(row.adsetId) ?? "");
    return path.filter(Boolean).join(" › ") || null;
  }

  return (
    <MetricTable
      rows={rows}
      rowKey={(row) => row.id}
      nameLabel={t(`table.name.${level}`)}
      onOpen={onOpen}
      canOpen={(row) => row.level !== "ad"}
      renderName={(row, place) => {
        const account = row.accountId ? accounts.get(row.accountId) : undefined;
        const path = where(row);
        return (
          <div className="flex items-center gap-3">
            <Thumb row={row} />
            <div className={`min-w-0 ${place === "table" ? "max-w-52" : ""}`}>
              <span className="block truncate font-medium text-foreground" title={row.name}>
                <bdi>{row.name}</bdi>
              </span>
              <RowStatus row={row} withTip={place === "table"} account={showAccount && account ? account.name : null} />
              {path && (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={path}>
                  <bdi>{path}</bdi>
                </span>
              )}
            </div>
          </div>
        );
      }}
    />
  );
}


const STATUSES = new Set(["ACTIVE", "PAUSED", "ARCHIVED", "DELETED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "WITH_ISSUES", "DISAPPROVED", "PENDING_REVIEW", "IN_PROCESS"]);
const statusKey = (status: string) => (STATUSES.has(status) ? status.toLowerCase() : "other");
const STATUS_DOT: Record<string, string> = {
  active: "bg-[var(--tone-success-text)]",
  with_issues: "bg-[var(--tone-critical-text)]",
  disapproved: "bg-[var(--tone-critical-text)]",
  pending_review: "bg-[var(--tone-warning-text)]",
  in_process: "bg-[var(--tone-warning-text)]",
};

function RowStatus({ row, withTip = true, account = null }: { row: ReportRow; withTip?: boolean; account?: string | null }) {
  const t = useT("ads");
  const key = row.effectiveStatus ? statusKey(row.effectiveStatus) : null;
  // Only a running ad can still be fixed; on a paused or archived one the warning is noise (Data health counts active ads too).
  const untemplated = row.level === "ad" && row.carriesAdId === false && key === "active";
  if (!key && !untemplated && !account) return null;
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-x-2 gap-y-0.5 whitespace-nowrap text-xs text-muted-foreground">
      {key && (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${STATUS_DOT[key] ?? "bg-muted-foreground/50"}`} />
          {t(`table.status.${key}`)}
        </span>
      )}
      {account && (
        <span className={`inline-flex min-w-0 items-center gap-1.5 ${key ? "before:text-subtle-foreground before:content-['·']" : ""}`}>
          <bdi className="truncate">{account}</bdi>
        </span>
      )}
      {untemplated && (
        <span className="inline-flex items-center gap-1 text-tone-warning-text" onClick={(event) => event.stopPropagation()}>
          <AlertTriangle size={12} aria-hidden="true" />
          {t("table.no_template")}
          {withTip && <InfoTip label={t("table.no_template")}>{t("table.no_template_tip")}</InfoTip>}
        </span>
      )}
    </span>
  );
}

const VERDICT_TONES: Record<Exclude<Verdict, "no_spend">, "success" | "critical" | "warning" | "neutral"> = { under: "success", over: "critical", no_orders: "critical", too_early: "neutral", unrated: "warning" };

function VerdictBadge({ row }: { row: ProductRow }) {
  const t = useT("ads");
  const verdict = verdictOf(row);
  return verdict === "no_spend" ? null : (
    <Badge tone={VERDICT_TONES[verdict]} size="sm">
      {t(`products.verdict.${verdict}`)}
    </Badge>
  );
}

/**
 * Each product's orders and what became of them, its ads' spend and cost per
 * order, and the money it brought beside its break-even: the most an order of
 * it can cost in ads without losing money.
 */
function ProductTable({ products }: { products: ProductRow[] | null | undefined }) {
  const t = useT("ads");
  const locale = useLocale();
  const money = (value: number | null) => (value === null ? <CellEmpty /> : formatAdDinars(value, locale));
  const count = (value: number) => value.toLocaleString(numberLocale(locale));
  if (products === null) return <EmptyState compact icon={<ShoppingBag />} title={t("products.too_long")} />;
  if (!products || products.length === 0) return <EmptyState compact icon={<ShoppingBag />} title={t("table.no_rows_title")} description={t("table.no_rows_body")} />;
  const name = (row: ProductRow) => (
    <>
      <span className="block truncate font-medium text-foreground" title={row.name}>
        <bdi>{row.name}</bdi>
      </span>
      {row.productId === null && <span className="block text-xs text-muted-foreground">{t("products.deleted")}</span>}
    </>
  );
  const spend = (row: ProductRow) => (row.spend === null ? <span className="text-tone-warning-text">{t("table.sub.no_rate")}</span> : row.spend === 0 ? <CellEmpty /> : money(row.spend));
  const perOrder = (row: ProductRow) => (row.spend === null || row.spend === 0 || row.costPerAdOrder === null ? <CellEmpty /> : money(row.costPerAdOrder));
  const orders = (row: ProductRow) => <Metric main={count(row.orders)} sub={t("products.sub.from_ads", { count: row.adOrders })} />;
  const delivered = (row: ProductRow) =>
    row.orders === 0 ? (
      <CellEmpty />
    ) : (
      <Metric main={count(row.delivered)} sub={[row.deliveryRate === null ? null : percent(row.deliveryRate, locale), row.returned > 0 ? t("table.sub.returned", { count: row.returned }) : null].filter(Boolean)} />
    );
  const collected = (row: ProductRow) =>
    row.delivered === 0 ? <CellEmpty /> : <Metric main={formatAdDinars(row.revenue, locale)} sub={row.marginPerDelivered === null ? null : t("products.sub.margin", { amount: formatAdDinars(row.marginPerDelivered, locale) })} />;
  const breakEvenCell = (row: ProductRow) => (row.breakEven === null ? <CellEmpty /> : <Metric main={formatAdDinars(row.breakEven, locale)} tone={row.breakEven < 0 ? "critical" : undefined} />);
  const groups = [
    { key: "orders", label: t("table.group.orders"), span: 2 },
    { key: "ads", label: t("products.group.ads"), span: 2 },
    { key: "money", label: t("table.group.money"), span: 3 },
  ];
  return (
    <>
      <ul className="divide-y divide-border @3xl:hidden">
        {products.map((row) => (
          <li key={row.productId ?? `name:${row.name}`} className="px-4 py-3.5">
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">{name(row)}</span>
              <span className="shrink-0">{verdictOf(row) === "no_spend" ? null : <VerdictBadge row={row} />}</span>
            </div>
            <MiniStats
              items={[
                { label: t("products.col.orders"), value: orders(row) },
                { label: t("products.col.per_ad_order"), value: perOrder(row) },
                { label: t("products.col.break_even"), value: breakEvenCell(row) },
              ]}
            />
          </li>
        ))}
      </ul>
      <div className="relative hidden overflow-x-auto @3xl:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-8" />
              {groups.map((group) => (
                <TableHead key={group.key} colSpan={group.span} className={`h-8 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground ${GROUP_EDGE}`}>
                  {group.label}
                </TableHead>
              ))}
            </TableRow>
            <TableRow className="hover:bg-transparent">
              <TableHead className="align-bottom!">{t("products.col.product")}</TableHead>
              <Head label={t("products.col.orders")} tip={t("products.tip.orders")} edge />
              <Head label={t("products.col.delivered")} tip={t("products.tip.delivered")} />
              <Head label={t("products.col.spend")} tip={t("products.tip.spend")} edge />
              <Head label={t("products.col.per_ad_order")} tip={t("products.tip.per_ad_order")} />
              <Head label={t("products.col.collected")} tip={t("products.tip.collected")} edge />
              <Head label={t("products.col.break_even")} tip={t("products.tip.break_even")} />
              <Head label={t("products.col.verdict")} tip={t("products.tip.verdict")} numeric={false} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((row) => (
              <TableRow key={row.productId ?? `name:${row.name}`}>
                <TableCell className="w-full max-w-80">{name(row)}</TableCell>
                <TableCell numeric className={`py-2.5 ${GROUP_EDGE}`}>{orders(row)}</TableCell>
                <TableCell numeric className="py-2.5">{delivered(row)}</TableCell>
                <TableCell numeric className={`py-2.5 ${GROUP_EDGE}`}>{spend(row)}</TableCell>
                <TableCell numeric className="py-2.5">{perOrder(row)}</TableCell>
                <TableCell numeric className={`py-2.5 ${GROUP_EDGE}`}>{collected(row)}</TableCell>
                <TableCell numeric className="py-2.5">{breakEvenCell(row)}</TableCell>
                <TableCell className="py-2.5">{verdictOf(row) === "no_spend" ? <CellEmpty /> : <VerdictBadge row={row} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/** Meta's spend in each region beside the orders from that wilaya: the cost per delivered order where it was spent. */
function WilayaTable({ report }: { report: AdsReport }) {
  const t = useT("ads");
  const locale = useLocale();
  if (report.wilayas.length === 0) return <EmptyState compact icon={<Megaphone />} title={t("table.no_rows_title")} description={t("table.no_rows_body")} />;
  const rows = report.wilayas.map((w) => ({ ...w, name: w.wilayaId === null ? t("table.wilaya_unknown") : (wilayaLabel(w.wilayaId, String(w.wilayaId), locale) ?? String(w.wilayaId)) }));
  return (
    <>
      <p className="flex items-start gap-2 border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
        <Info size={13} aria-hidden="true" className="mt-px shrink-0" />
        {t("table.wilaya_tip")}
      </p>
      <MetricTable
        rows={rows}
        rowKey={(row) => String(row.wilayaId ?? "none")}
        nameLabel={t("table.wilaya")}
        columns={COLUMNS.filter((key) => key !== "meta_results")}
        mobile={["spend", "orders", "cost_per_order", "confirmed", "delivered", "cost_per_delivered"]}
        renderName={(row) => (
          <span className={`block truncate font-medium ${row.wilayaId === null ? "text-muted-foreground" : "text-foreground"}`}>
            <bdi>{row.name}</bdi>
          </span>
        )}
      />
    </>
  );
}

/** A region has no ad account of its own: Meta's count and its currency stay in the campaign tables. */

/** Everything that keeps the numbers from being whole: what to fix, with its fix; what is good to know; what works. */
function HealthPanel({ health, onClose }: { health: ReturnType<typeof healthOf>; onClose: () => void }) {
  const t = useT("ads");
  const locale = useLocale();
  const accounts = <LinkButton href="/apps/meta?tab=ads" size="sm" variant="secondary">{t("health.open_accounts")}</LinkButton>;
  const item = (entry: HealthItem): { title: string; body: string; action?: ReactNode } => {
    switch (entry.kind) {
      case "unrated":
        return { title: t("health.unrated_title", { currencies: entry.currencies.join(", ") }), body: t("health.unrated_body"), action: <LinkButton href="/finance/costs" size="sm" variant="secondary">{t("health.set_rate")}</LinkButton> };
      case "untemplated":
        return { title: t("health.untemplated_title", { count: entry.count }), body: t("health.untemplated_body", { names: entry.names.join(", ") }), action: <CopyTemplate /> };
      case "ad_orders_without_ad":
        return { title: t("health.ad_orders_title", { count: entry.count }), body: t("health.ad_orders_body"), action: <CopyTemplate /> };
      case "sync_errors":
        return { title: t("health.sync_title", { count: entry.count }), body: t("health.sync_body"), action: accounts };
      case "unknown_cost":
        return { title: t("health.unknown_cost_title", { count: entry.units }), body: t("health.unknown_cost_body"), action: <LinkButton href="/products" size="sm" variant="secondary">{t("health.open_products")}</LinkButton> };
      case "without_orders":
        return { title: t("health.without_orders_title", { count: entry.ads, amount: formatSpend(entry.spend, locale) }), body: t("health.without_orders_body") };
      case "unknown_ads":
        return { title: t("health.unknown_ads_title", { count: entry.orders }), body: t("health.unknown_ads_body"), action: accounts };
      case "at_meta_price":
        return { title: t("health.at_meta_price_title", { names: entry.names.join(", ") }), body: t("health.at_meta_price_body"), action: <LinkButton href="/apps/meta?tab=ads" size="sm" variant="secondary">{t("real_cost.set")}</LinkButton> };
      case "repeat_orders":
        return { title: t("health.repeat_title", { count: entry.orders }), body: `${t("health.repeat_body")} ${entry.sent > 0 ? t("health.repeat_sent", { count: entry.sent }) : t("health.repeat_held")}`, action: <LinkButton href="/orders?samePhone=true" size="sm" variant="secondary">{t("health.repeat_open")}</LinkButton> };
      case "unfollowed_orders":
        return { title: t("health.unfollowed_title", { count: entry.orders }), body: t("health.unfollowed_body"), action: accounts };
      case "estimated_delivery":
        return { title: t("health.estimated_title", { amount: formatAdDinars(entry.amount, locale) }), body: t("health.estimated_body") };
      case "unknown_delivery":
        return { title: t("health.unknown_delivery_title", { count: entry.parcels }), body: t("health.unknown_delivery_body") };
      case "maturing":
        return { title: entry.share === 0 ? t("health.maturing_none_title") : t("health.maturing_title", { share: percent(entry.share, locale) }), body: t("health.maturing_body") };
    }
  };
  const group = (title: string, entries: HealthItem[], tone: "warning" | "info") =>
    entries.length > 0 && (
      <section>
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h3>
        <ul className="space-y-2">
          {entries.map((entry) => {
            const { title: heading, body, action } = item(entry);
            const Icon = tone === "warning" ? AlertTriangle : Info;
            return (
              <li key={entry.kind} className="flex gap-3 rounded-lg border border-border p-3">
                <Icon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${tone === "warning" ? "text-tone-warning-text" : "text-muted-foreground"}`} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{heading}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
                  {action && <div className="mt-2.5">{action}</div>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );
  return (
    <Dialog open onClose={onClose} placement="end" title={t("health.title")} description={t("health.subtitle")} icon={<CheckCircle2 size={17} aria-hidden="true" />}>
      <div className="space-y-6">
        {group(t("health.fix"), health.fix, "warning")}
        {group(t("health.know"), health.know, "info")}
        {health.ok.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{t("health.ok")}</h3>
            <ul className="space-y-2">
              {health.ok.map((check) => (
                <li key={check} className="flex items-start gap-2.5 text-sm text-foreground">
                  <CheckCircle2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-tone-success-text" />
                  {t(`health.ok_${check}`)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}

function CopyTemplate() {
  const t = useT("ads");
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(META_URL_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? t("health.copied") : t("health.copy_template")}
    </Button>
  );
}

function Thumb({ row }: { row: ReportRow }) {
  const [broken, setBroken] = useState(false);
  if (row.level !== "ad") return null;
  return row.thumbnailUrl && !broken ? (
    <img src={row.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-10 shrink-0 rounded-md border border-border object-cover" />
  ) : (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-md border border-border bg-muted text-muted-foreground">
      <Megaphone size={15} />
    </span>
  );
}





export default function AdsPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
