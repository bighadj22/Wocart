import { AlertTriangle, Pencil, Receipt } from "lucide-react";
import { Card, CellEmpty, EmptyState, IconButton, RowActions, showRowOnClick, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui";
import { costStatus, formatAmount, formatDinars, versionOn, type CostVersionView } from "@/features/finance/model";
import type { Cost, CostLine } from "@/features/finance/types";
import { useLocale, useT } from "@/i18n/react";
import { formatMonth, formatStoreDay, storeMonth } from "@/lib/store-time";

/** When the amount shown counts, in a few words: since a day, until a day, from a day to a day, or the day it was paid. */
function useWhen() {
  const t = useT("finance");
  const locale = useLocale();
  return (cost: Cost, version: CostVersionView, today: string) => {
    const day = (value: string) => formatStoreDay(value, locale);
    const status = costStatus(cost, today);
    if (status === "scheduled") return t("when.starts", { date: day(cost.startsOn) });
    if (status === "paid") return t("when.on", { date: day(cost.startsOn) });
    if (version.validFrom !== cost.since) return t("when.between", { from: day(version.validFrom), to: day(version.validTo!) });
    if (status === "stopped") return t("when.stopped", { date: day(cost.stopsOn!) });
    return cost.stopsOn ? t("when.until", { date: day(cost.stopsOn) }) : t("when.since", { date: day(cost.since) });
  };
}

/** What a cost counted in the month: dinars, and under them its orders, its own currency, or why some of it is left out. */
function MonthCell({ line }: { line: CostLine | undefined }) {
  const t = useT("finance");
  const locale = useLocale();
  if (!line || (line.amount === 0 && line.missingFrom === null && !line.orders)) return <CellEmpty />;
  return (
    <span className="flex flex-col items-end">
      <span className="tabular-nums text-foreground">{formatDinars(line.amount, locale)}</span>
      {line.missingFrom !== null ? (
        <span className="flex items-center gap-1 text-xs text-tone-warning-text">
          <AlertTriangle size={12} aria-hidden="true" />
          {t("list.left_out")}
        </span>
      ) : line.orders !== null ? (
        <span className="text-xs text-muted-foreground">{t("list.orders", { count: line.orders })}</span>
      ) : line.ownAmount !== null && line.ownCurrency !== null && line.ownCurrency !== "DZD" ? (
        <span className="text-xs text-muted-foreground">{formatAmount(line.ownAmount, line.ownCurrency, locale)}</span>
      ) : null}
    </span>
  );
}

/** Every cost of the month with what it counted; a row opens it. */
export function CostsList({
  costs,
  lines,
  month,
  day,
  today,
  canManage,
  hidden,
  onShowOthers,
  onOpen,
}: {
  costs: Cost[];
  lines: Map<string, CostLine>;
  month: string;
  /** The day whose amount each cost shows: today in this month, a past month's last day. */
  day: string;
  today: string;
  canManage: boolean;
  hidden: number;
  onShowOthers: () => void;
  onOpen: (cost: Cost) => void;
}) {
  const t = useT("finance");
  const locale = useLocale();
  const when = useWhen();
  const monthLabel = month === storeMonth() ? t("list.this_month") : formatMonth(month, locale);
  const what = (cost: Cost, version: CostVersionView) =>
    [t(`category.${cost.category}`), version.product && (version.product.id === null ? t("list.product_gone", { name: version.product.name }) : version.product.name)].filter(Boolean).join(" · ");
  const openLabel = (cost: Cost) => (canManage ? t("list.edit_for", { name: cost.name }) : t("list.see_for", { name: cost.name }));

  return (
    <Card flush className="overflow-hidden">
      {costs.length === 0 ? (
        <EmptyState compact icon={<Receipt />} title={t("empty.month_title")} description={t("empty.month_body", { month: formatMonth(month, locale) })} />
      ) : (
        <>
          <ul className="divide-y divide-border @3xl:hidden">
            {costs.map((cost) => {
              const version = versionOn(cost, day);
              return (
                <li key={cost.id}>
                  <button type="button" onClick={() => onOpen(cost)} aria-label={openLabel(cost)} className="flex w-full items-start gap-3 px-4 py-3 text-start transition-colors active:bg-subtle">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{cost.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{what(cost, version)}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {formatAmount(version.amount, version.currency, locale)} · {t(`charge.${version.charge}`)} · {when(cost, version, today)}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm">
                      <MonthCell line={lines.get(cost.id)} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="relative hidden overflow-x-auto @3xl:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("list.cost")}</TableHead>
                  <TableHead>{t("list.charged")}</TableHead>
                  <TableHead numeric>{t("list.amount")}</TableHead>
                  <TableHead numeric>{monthLabel}</TableHead>
                  <TableHead className="w-px">
                    <span className="sr-only">{t("list.open")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {costs.map((cost) => {
                  const version = versionOn(cost, day);
                  return (
                    <TableRow key={cost.id} onClick={showRowOnClick(() => onOpen(cost))} className="cursor-pointer">
                      <TableCell className="w-full max-w-80">
                        <span className="block truncate font-medium text-foreground">{cost.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{what(cost, version)}</span>
                      </TableCell>
                      <TableCell>
                        <span className="block whitespace-nowrap text-foreground">{t(`charge.${version.charge}`)}</span>
                        <span className="block whitespace-nowrap text-xs text-muted-foreground">{when(cost, version, today)}</span>
                      </TableCell>
                      <TableCell numeric>{formatAmount(version.amount, version.currency, locale)}</TableCell>
                      <TableCell numeric>
                        <MonthCell line={lines.get(cost.id)} />
                      </TableCell>
                      <TableCell className="w-px">
                        <RowActions>
                          <IconButton type="button" onClick={() => onOpen(cost)} aria-label={openLabel(cost)} title={openLabel(cost)}>
                            <Pencil size={15} aria-hidden="true" />
                          </IconButton>
                        </RowActions>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      {hidden > 0 && (
        <div className="border-t border-border px-4 py-3">
          <button type="button" onClick={onShowOthers} className="text-xs font-semibold text-foreground underline-offset-4 hover:underline">
            {t("list.show_others", { count: hidden })}
          </button>
        </div>
      )}
    </Card>
  );
}
