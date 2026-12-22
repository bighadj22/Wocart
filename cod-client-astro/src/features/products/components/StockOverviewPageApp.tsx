import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Package, SearchX, Wallet, XCircle } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  FilterPill,
  ListToolbar,
  PageHeader,
  Pagination,
  SearchInput,
  SortHeader,
  StatCard,
  StatGroup,
  StickyFormActions,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  Tabs,
} from "@/components/ui";
import { ExportButton } from "@/components/ExportButton";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useOffsetPage } from "@/hooks/use-offset-page";
import { useSettled } from "@/hooks/use-settled";
import { useLocale, useT } from "@/i18n/react";
import { apart } from "@/lib/apart";
import { notify } from "@/lib/notify";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { COUNTED_AT_ONCE, type StockSort } from "../../../../../cod-shared/inventory/list-view";
import { exportStock, listStock, saveStockCounts } from "@/features/products/api";
import { StockAdjustmentDialog } from "@/features/products/components/StockAdjustmentDialog";
import { StockHistoryDrawer } from "@/features/products/components/StockHistoryDrawer";
import { StockDesktopRow, StockMobileRow } from "@/features/products/components/StockRow";
import { stockSheets } from "@/features/products/export";
import { formatMoneyValue } from "@/features/products/model";
import { afterSave, countsOf, leftEmpty, NO_DRAFTS, stockKey, undone, withTyped, type StockDrafts } from "@/features/products/stock-drafts";
import { orderOf, pressColumn, STOCK_ORDERS, stockViewFrom, stockViewSearch, WHOLE_STOCK, withOrder, type StockView } from "@/features/products/stock-view";
import type { StockListItem, StockSummary } from "@/features/products/types";

const PAGE_SIZE = 25;

/** The four numbers of the whole stock, in place from the start so nothing jumps when they arrive. */
function Totals({ summary }: { summary: StockSummary | null }) {
  const t = useT("products");
  const locale = useLocale();
  const shown = (value: (of: StockSummary) => string) => (summary ? value(summary) : <span className="inline-block h-6 w-16 shimmer rounded align-bottom" />);
  const number = (value: number) => value.toLocaleString(locale === "ar" ? "ar-DZ" : locale);
  return (
    <StatGroup columns={4}>
      <StatCard label={t("stock_overview.total_skus")} value={shown((of) => number(of.totalSkus))} icon={<Package />} />
      <StatCard label={t("stock_overview.out_of_stock")} value={shown((of) => number(of.outOfStockCount))} icon={<XCircle />} tone={summary?.outOfStockCount ? "critical" : "neutral"} />
      <StatCard label={t("stock_overview.low_stock")} value={shown((of) => number(of.lowStockCount))} icon={<AlertTriangle />} tone={summary?.lowStockCount ? "warning" : "neutral"} />
      <StatCard label={t("stock_overview.stock_value")} value={shown((of) => formatMoneyValue(of.totalInventoryValue, locale))} icon={<Wallet />} />
    </StatGroup>
  );
}

function NothingHere({ level, searching }: { level: StockView["level"]; searching: boolean }) {
  const t = useT("products");
  const common = useT("common");
  if (searching) return <EmptyState icon={<SearchX />} title={common("no_results_found")} description={t("stock_overview.empty_search_desc")} />;
  const Icon = { all: Package, low: AlertTriangle, out: XCircle }[level];
  return <EmptyState icon={<Icon />} title={t(`stock_overview.empty_${level}`)} description={t(`stock_overview.empty_${level}_desc`)} />;
}

type Refused = { key: string; name: string; inventory: number | null };

/** What a save did not write, as orders or a colleague changed it meanwhile. */
function MovedMeanwhile({ refused, onDismiss }: { refused: Refused[]; onDismiss: () => void }) {
  const t = useT("products");
  return (
    <Alert role="alert" tone="warning" onDismiss={onDismiss}>
      <div className="space-y-1">
        <p className="font-semibold">{t("stock_overview.moved_title")}</p>
        <p>{t("stock_overview.moved_hint")}</p>
        <ul className="list-inside list-disc">
          {refused.map(({ key, name, inventory }) => (
            <li key={key}>{inventory === null ? t("stock_overview.moved_gone", { name: apart(name) }) : t("stock_overview.moved_now", { name: apart(name), inventory })}</li>
          ))}
        </ul>
      </div>
    </Alert>
  );
}

/** Quantities typed in the list, kept while the member searches or turns the page, and saved together. */
function useCounts(onSaved: () => Promise<void>) {
  const t = useT("products");
  const [drafts, setDrafts] = useState<StockDrafts>(NO_DRAFTS);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<Refused[]>([]);
  const counts = countsOf(drafts);
  useLeaveGuard(counts.length > 0);

  async function save() {
    setSaving(true);
    setRefused([]);
    let written = 0;
    try {
      for (let from = 0; from < counts.length; from += COUNTED_AT_ONCE) {
        const sent = counts.slice(from, from + COUNTED_AT_ONCE);
        const result = await saveStockCounts(sent);
        written += result.written;
        setDrafts((current) => afterSave(current, sent, result.moved));
        setRefused((current) => [...current, ...result.moved.map((row) => ({ key: stockKey(row), name: drafts.get(stockKey(row))!.name, inventory: row.inventory }))]);
      }
      if (written > 0) notify.success(t("stock_overview.saved", { count: written }));
    } catch {
      notify.error(t("stock_overview.save_failed"));
    }
    await onSaved();
    setSaving(false);
  }

  return {
    drafts,
    saving,
    refused,
    changes: counts.length,
    save,
    discard: () => {
      setDrafts(NO_DRAFTS);
      setRefused([]);
    },
    closeRefused: () => setRefused([]),
    onType: useCallback((item: StockListItem, text: string) => setDrafts((current) => withTyped(current, item, text)), []),
    onLeave: useCallback((item: StockListItem) => setDrafts((current) => leftEmpty(current, item)), []),
    onUndo: useCallback((item: StockListItem) => setDrafts((current) => undone(current, item)), []),
  };
}

/**
 * The store's stock: every counted product or variant with its picture, what
 * is low or out, and its quantity to type over. The server searches, orders
 * and pages it, so a large catalog opens as fast as a small one.
 */
function StockList() {
  const t = useT("products");
  const common = useT("common");
  const file = useT("export");
  const manage = canScope(useIdentity(), SCOPES.PRODUCTS_MANAGE);
  const [view, setView] = useState<StockView>(() => stockViewFrom(window.location.search));
  const [summary, setSummary] = useState<StockSummary | null>(null);
  const [adjusted, setAdjusted] = useState<StockListItem | null>(null);
  const [history, setHistory] = useState<StockListItem | null>(null);
  const search = useSettled(view.search);
  const { level, sort, direction } = view;

  const filters = useMemo(() => ({ search: search.trim(), level: level === "all" ? undefined : level, sort, direction }), [search, level, sort, direction]);
  const fetchPage = useCallback(
    async (page: { limit: number; offset: number }) => {
      const answer = await listStock({ ...filters, ...page });
      setSummary(answer.summary);
      return answer;
    },
    [filters],
  );
  const { rows, total, failed, page, setPage, pageCount, reload } = useOffsetPage(fetchPage, PAGE_SIZE);
  const counts = useCounts(reload);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${stockViewSearch(view)}`);
  }, [view]);

  const change = (next: Partial<StockView>) => setView((current) => ({ ...current, ...next }));
  const sortBy = { activeKey: sort, direction, onSort: (key: string) => setView((current) => pressColumn(current, key as StockSort)) };
  const searching = view.search.trim() !== "";
  const rowOf = (item: StockListItem) => ({
    item,
    draft: counts.drafts.get(stockKey(item)),
    manage,
    saving: counts.saving,
    onType: counts.onType,
    onLeave: counts.onLeave,
    onUndo: counts.onUndo,
    onAdjust: setAdjusted,
    onHistory: setHistory,
  });

  return (
    <div className="space-y-3">
      <Totals summary={summary} />
      {failed && (
        <Alert role="alert" tone="critical">
          <div className="flex-1">
            <p className="font-semibold">{t("error_load")}</p>
            <button type="button" onClick={() => void reload()} className="mt-3 text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </div>
        </Alert>
      )}
      {counts.refused.length > 0 && <MovedMeanwhile refused={counts.refused} onDismiss={counts.closeRefused} />}
      <Card flush>
        <div className="px-2 pt-2">
          <Tabs
            label={t("stock_overview.page_title")}
            value={level}
            onChange={(next) => change({ level: next })}
            items={[
              { key: "all", label: t("stock_overview.tab_all") },
              { key: "low", label: t("stock_overview.tab_low"), count: summary?.lowStockCount },
              { key: "out", label: t("stock_overview.tab_out"), count: summary?.outOfStockCount },
            ]}
          />
        </div>
        <ListToolbar count={rows && t("stock_overview.count", { count: total })}>
          <SearchInput value={view.search} onChange={(value) => change({ search: value })} placeholder={t("stock_overview.search_placeholder")} className="basis-full sm:basis-72" />
          <div className="md:hidden">
            <FilterPill label={t("stock_overview.order.label")} value={orderOf(view)} active={orderOf(view) !== orderOf(WHOLE_STOCK)} onChange={(order) => setView((current) => withOrder(current, order))}>
              {STOCK_ORDERS.map((order) => (
                <option key={order} value={order}>
                  {t(`stock_overview.order.${order}`)}
                </option>
              ))}
            </FilterPill>
          </div>
          <ExportButton
            source={{
              of: "stock",
              read: async () => {
                const all = await exportStock(filters);
                return { rows: all, next: null, total: all.length };
              },
              sheets: (all) => stockSheets(all, { file, products: t }),
            }}
            narrowed={searching || level !== "all"}
            disabled={!rows?.length}
          />
        </ListToolbar>
        {rows === null ? (
          !failed && <TableSkeleton columns={6} />
        ) : rows.length === 0 ? (
          <NothingHere level={level} searching={searching} />
        ) : (
          <>
            <div data-stock-rows className="divide-y divide-border border-t border-border md:hidden">
              {rows.map((item) => (
                <StockMobileRow key={stockKey(item)} {...rowOf(item)} />
              ))}
            </div>
            <div data-stock-rows className="hidden overflow-x-auto md:block">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <SortHeader label={t("stock_overview.col_product")} sortKey="name" {...sortBy} />
                    <TableHead>{t("form.variant_sku")}</TableHead>
                    <TableHead>{t("table.status")}</TableHead>
                    <TableHead numeric>{t("stock_overview.col_threshold")}</TableHead>
                    <SortHeader label={t("stock_overview.col_stock")} sortKey="inventory" align="end" {...sortBy} />
                    <SortHeader label={t("stock_overview.updated_label")} sortKey="updated" {...sortBy} />
                    <TableHead className="w-px">
                      <span className="sr-only">{common("table.actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((item) => (
                    <StockDesktopRow key={stockKey(item)} {...rowOf(item)} />
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={page} totalPages={pageCount} total={total} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </>
        )}
      </Card>
      {counts.changes > 0 && (
        <StickyFormActions info={<span className="text-sm font-medium text-foreground">{t("stock_overview.unsaved", { count: counts.changes })}</span>}>
          <Button type="button" variant="secondary" onClick={counts.discard} disabled={counts.saving}>
            {t("stock_overview.discard")}
          </Button>
          <Button type="button" onClick={() => void counts.save()} disabled={counts.saving}>
            {counts.saving ? t("stock_dialog.saving") : t("stock_overview.save")}
          </Button>
        </StickyFormActions>
      )}
      {adjusted && (
        <StockAdjustmentDialog
          productId={adjusted.productId}
          variantId={adjusted.variantId}
          variantDisplayLabel={adjusted.variantLabel}
          simpleInventory={adjusted.inventory}
          onClose={() => setAdjusted(null)}
          onSuccess={() => {
            setAdjusted(null);
            void reload();
          }}
        />
      )}
      {history && (
        <StockHistoryDrawer
          productId={history.productId}
          variantId={history.variantId ?? undefined}
          productName={history.productName}
          variantLabel={history.variantLabel}
          open
          onClose={() => setHistory(null)}
        />
      )}
    </div>
  );
}

export function StockScreen() {
  const auth = useT("auth");
  if (canScope(useIdentity(), SCOPES.PRODUCTS_READ)) return <StockList />;
  return (
    <Alert role="alert" tone="critical">
      {auth("no_access")}
    </Alert>
  );
}

function Gated() {
  const t = useT("products");
  return (
    <DashboardPage>
      <PageHeader title={t("stock_overview.page_title")} />
      <StockScreen />
    </DashboardPage>
  );
}

export default function StockOverviewPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
