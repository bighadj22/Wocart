import { useMemo, useState } from "react";
import { Plus, Receipt } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { LoadedPart } from "@/components/LoadedPart";
import { DashboardPage } from "@/components/layout/page";
import { MonthSwitcher } from "@/components/period/MonthSwitcher";
import { Alert, Button, Card, EmptyState, PageHeader, TableSkeleton } from "@/components/ui";
import { useLoaded, type Loaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { dayText, formatMonth, formatStoreDay, monthDays, storeDay, storeMonth } from "@/lib/store-time";
import { getCostsByMonth, getCostsSummary, listCosts, listRates } from "@/features/finance/api";
import { comparable, daysToCompare, PRESETS, touches, type CostPreset } from "@/features/finance/model";
import type { Cost, CostsSummary, ExchangeRate, ForeignCurrency, MonthCosts } from "@/features/finance/types";
import { CostDays } from "@/features/finance/components/CostDays";
import { CostFigures } from "@/features/finance/components/CostFigures";
import { CostMonths } from "@/features/finance/components/CostMonths";
import { CostSheet } from "@/features/finance/components/CostSheet";
import { CostShares } from "@/features/finance/components/CostShares";
import { CostsList } from "@/features/finance/components/CostsList";
import { RatesCard } from "@/features/finance/components/RatesCard";
import { RateSheet } from "@/features/finance/components/RateSheet";

type Editing = { cost: Cost } | { preset: CostPreset | null };

interface MonthProps {
  month: string;
  summary: CostsSummary;
  /** The same days of the month before; null when they could not be read. */
  previous: CostsSummary | null;
  costs: Cost[];
  rates: ExchangeRate[];
  byMonth: Loaded<MonthCosts[]>;
  showOthers: boolean;
  onShowOthers: () => void;
  onOpen: (cost: Cost) => void;
  /** Left out for who may only read. */
  onSetRate?: (rate: { currency: ForeignCurrency; from?: string }) => void;
}

/** What one month came to, and every cost that counts in it. */
function Month({ month, summary, previous, costs, rates, byMonth, showOthers, onShowOthers, onOpen, onSetRate }: MonthProps) {
  const t = useT("finance");
  const locale = useLocale();
  const today = storeDay();
  const days = monthDays(month);
  const lines = new Map(summary.costs.map((line) => [line.id, line]));
  const inMonth = costs.filter((cost) => touches(cost, days.from, days.to));
  const others = costs.filter((cost) => !touches(cost, days.from, days.to));
  const shown = [...inMonth, ...(showOthers ? others : [])].sort((a, b) => (lines.get(b.id)?.amount ?? 0) - (lines.get(a.id)?.amount ?? 0) || a.name.localeCompare(b.name));
  return (
    <>
      {summary.missing.map((gap) => (
        <Alert key={gap.currency} tone="warning" role="status">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span>{t(`missing.${gap.currency}`, { date: formatStoreDay(gap.from, locale) })}</span>
            {onSetRate && (
              <Button type="button" size="sm" variant="secondary" onClick={() => onSetRate({ currency: gap.currency, from: gap.from })}>
                {t(`missing.set_${gap.currency}`)}
              </Button>
            )}
          </div>
        </Alert>
      ))}

      <CostFigures summary={summary} previous={previous} soFar={month === storeMonth()} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <div className="lg:col-span-4">
          <RatesCard costs={costs} rates={rates} today={today} onSetRate={onSetRate} />
        </div>
        <div className="lg:col-span-8">
          <CostDays summary={summary} period={formatMonth(month, locale)} />
        </div>
        <div className="lg:col-span-5">
          <CostShares summary={summary} />
        </div>
        <div className="lg:col-span-7 [&>div]:h-full">
          <LoadedPart of={byMonth} height="h-[370px]">
            {(months) => <CostMonths months={months} soFar={month === storeMonth()} />}
          </LoadedPart>
        </div>
      </div>

      <div className="@container">
        <CostsList costs={shown} lines={lines} month={month} day={summary.to} today={today} canManage={onSetRate !== undefined} hidden={showOthers ? 0 : others.length} onShowOthers={onShowOthers} onOpen={onOpen} />
      </div>
    </>
  );
}

/**
 * The store's costs, a month at a time: what they come to beside the same
 * days of the month before, day by day and month by month, what they went
 * to, what is left out for want of a rate with the one button that fixes it,
 * and every cost that counts in the month. The current month counts up to
 * today.
 */
function Gated() {
  const t = useT("finance");
  const common = useT("common");
  const locale = useLocale();
  const identity = useIdentity();
  const canRead = canScope(identity, "finance:read");
  const canManage = canScope(identity, "finance:manage");
  const today = storeDay();
  const thisMonth = storeMonth();
  const [month, setMonth] = useState(thisMonth);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [rateFor, setRateFor] = useState<{ currency: ForeignCurrency; from?: string } | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const until = month === thisMonth ? today : monthDays(month).to;

  const entered = useLoaded(
    useMemo(
      () =>
        canRead
          ? async () => {
              const [costs, rates] = await Promise.all([listCosts(), listRates()]);
              return { costs, rates };
            }
          : null,
      [canRead, version],
    ),
  );
  const counted = useLoaded(
    useMemo(() => {
      if (!canRead) return null;
      const before = daysToCompare(month, until);
      return async () => {
        const [summary, previous] = await Promise.all([getCostsSummary(monthDays(month).from, until), getCostsSummary(before.from, before.to).catch(() => null)]);
        return { month, summary, previous };
      };
    }, [canRead, month, until, version]),
  );
  const byMonth = useLoaded(useMemo(() => (canRead ? () => getCostsByMonth(until) : null), [canRead, until, version]));

  if (!canRead) {
    return (
      <DashboardPage>
        <Alert tone="critical">{t("no_access")}</Alert>
      </DashboardPage>
    );
  }

  const compared = counted.data && comparable(counted.data.summary, counted.data.previous) ? counted.data.previous : null;
  const changed = () => setVersion((value) => value + 1);

  return (
    <DashboardPage wide>
      <PageHeader
        title={t("page_title")}
        subtitle={t("page_subtitle")}
        actions={
          canManage && (
            <Button type="button" onClick={() => setEditing({ preset: null })}>
              <Plus size={16} aria-hidden="true" />
              {t("add")}
            </Button>
          )
        }
        className="mb-4"
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <MonthSwitcher
            month={month}
            onChange={(next) => {
              setMonth(next);
              setShowOthers(false);
            }}
          />
          {compared && <span className="text-[13px] text-muted-foreground">{t("compared", { from: dayText(compared.from, locale, "short"), to: dayText(compared.to, locale, "short") })}</span>}
        </div>

        {entered.failed || counted.failed ? (
          <Alert role="alert" tone="critical">
            <p className="flex-1 font-semibold">{t("load_error")}</p>
            <button type="button" onClick={changed} className="text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </Alert>
        ) : !entered.data || !counted.data ? (
          <div className="space-y-4" role="status" aria-busy="true">
            <div className="h-36 shimmer rounded-xl" />
            <Card flush className="overflow-hidden">
              <TableSkeleton rows={4} columns={4} />
            </Card>
          </div>
        ) : entered.data.costs.length === 0 ? (
          <Card>
            <EmptyState icon={<Receipt />} title={t("empty.title")} description={canManage ? t("empty.body") : t("empty.body_read")} />
            {canManage && (
              <div className="-mt-6 flex flex-wrap justify-center gap-2 px-4 pb-8">
                {PRESETS.map((preset) => (
                  <Button key={preset.key} type="button" size="sm" variant="secondary" onClick={() => setEditing({ preset })}>
                    {t(`presets.${preset.key}`)}
                  </Button>
                ))}
              </div>
            )}
          </Card>
        ) : (
          <div aria-busy={counted.loading} className={`space-y-4 transition-opacity ${counted.loading ? "opacity-60" : ""}`}>
            <Month
              {...counted.data}
              {...entered.data}
              byMonth={byMonth}
              showOthers={showOthers}
              onShowOthers={() => setShowOthers(true)}
              onOpen={(cost) => setEditing({ cost })}
              onSetRate={canManage ? setRateFor : undefined}
            />
          </div>
        )}
      </div>

      {editing && entered.data && (
        <CostSheet
          cost={"cost" in editing ? editing.cost : null}
          preset={"preset" in editing ? editing.preset : null}
          rates={entered.data.rates}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onChanged={changed}
        />
      )}
      {rateFor && entered.data && <RateSheet currency={rateFor.currency} from={rateFor.from} rates={entered.data.rates} onClose={() => setRateFor(null)} onChanged={changed} />}
    </DashboardPage>
  );
}

export default function CostsPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
