import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { CellEmpty, InfoTip, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import type { Locale } from "@/i18n/config";
import { COLUMN_GROUPS, COLUMNS, commonKind, groupOf, metaCostPerResult, metaSays, perUnit, resultPending, sortRows, totalsOf, type ColumnGroup, type ColumnKey, type ResultKind } from "../report-model";
import type { ReportPart } from "../types";
import { formatIn } from "@/lib/money";
import { formatAdDinars, formatRoas, formatSpend, MiniStats, numberLocale, percent } from "./table-parts";

type T = ReturnType<typeof useT>;
export type MetricRow = ReportPart & { name?: string | null; resultKind?: ResultKind | null };

/** One number, and beneath it what explains it. */
export function Metric({ main, sub, tone }: { main: ReactNode; sub?: ReactNode | ReactNode[]; tone?: "success" | "critical" | "muted" | "warning" }) {
  const color = tone === "success" ? "text-tone-success-text" : tone === "critical" ? "text-tone-critical-text" : tone === "warning" ? "text-tone-warning-text" : tone === "muted" ? "text-muted-foreground" : "";
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={color}>{main}</span>
      {(Array.isArray(sub) ? sub : [sub]).filter(Boolean).map((line, index) => (
        <span key={index} className={`${index === 0 ? "mt-1" : "mt-px"} whitespace-nowrap text-[11px] font-normal text-muted-foreground`}>
          {line}
        </span>
      ))}
    </span>
  );
}

const lines = (parts: (string | null | false | undefined)[]) => parts.filter((part): part is string => Boolean(part));

/** A row's cell in a column: its number, and what explains it beneath. */
export function metricCell(key: ColumnKey, part: MetricRow, t: T, locale: Locale): ReactNode {
  const { metrics: m, derived: d } = part;
  const count = (value: number) => value.toLocaleString(numberLocale(locale));
  const money = (value: number | null) => (value === null ? null : formatAdDinars(value, locale));
  const pending = resultPending(m);
  switch (key) {
    case "spend": {
      const [own] = m.spendOwn;
      const foreign = own && m.spendOwn.length === 1 && own.currency !== "DZD" ? t("table.sub.charged", { amount: formatIn(own.amount, own.currency, locale) }) : null;
      return d.spend === null ? <Metric main={formatSpend(m, locale)} sub={t("table.sub.no_rate")} tone="warning" /> : <Metric main={money(d.spend)} sub={foreign} />;
    }
    case "link_clicks": {
      const ctr = m.impressions > 0 ? t("table.sub.ctr", { rate: percent(m.linkClicks / m.impressions, locale, 1) }) : null;
      const cpc = money(perUnit(d.spend, m.linkClicks));
      return <Metric main={count(m.linkClicks)} sub={lines([ctr, cpc && t("table.sub.per_click", { amount: cpc })])} />;
    }
    case "orders":
      return (
        <Metric
          main={count(m.orders)}
          sub={lines([d.clickToOrder === null ? null : t("table.sub.of_clicks", { rate: percent(d.clickToOrder, locale, 1) }), (m.repeats ?? 0) > 0 && t("table.repeats", { count: m.repeats })])}
        />
      );
    case "cost_per_order":
      return d.costPerOrder === null ? <CellEmpty /> : <Metric main={money(d.costPerOrder)} />;
    case "confirmed":
      return m.orders === 0 ? (
        <CellEmpty />
      ) : (
        <Metric main={count(m.confirmed)} sub={lines([d.confirmationRate === null || m.confirmed === 0 ? null : percent(d.confirmationRate, locale), (m.toConfirm ?? 0) > 0 && t("table.sub.to_call", { count: m.toConfirm })])} />
      );
    case "delivered":
      return m.orders === 0 ? (
        <CellEmpty />
      ) : (
        <Metric main={count(m.delivered)} sub={lines([d.deliveryRate === null || m.delivered + m.returned === 0 ? null : percent(d.deliveryRate, locale), m.returned > 0 && t("table.sub.returned", { count: m.returned })])} />
      );
    case "cost_per_delivered":
      return d.costPerDelivered === null ? <CellEmpty /> : <Metric main={money(d.costPerDelivered)} />;
    case "roas":
      if (d.roas === null && d.orderedRoas === null) return <CellEmpty />;
      if (pending || d.roas === null)
        return <Metric main="—" tone="muted" sub={d.orderedRoas === null ? t("table.sub.pending") : t("table.sub.if_delivered", { roas: formatRoas(d.orderedRoas, locale) })} />;
      return <Metric main={formatRoas(d.roas, locale)} tone={d.roas >= 1 ? undefined : "critical"} sub={t("table.sub.collected", { amount: formatAdDinars(m.collected, locale) })} />;
    case "contribution":
      if (d.contribution === null) return <CellEmpty />;
      if (pending) return <Metric main="—" tone="muted" sub={t("table.sub.pending")} />;
      return <Metric main={formatAdDinars(d.contribution, locale)} tone={d.contribution < 0 ? "critical" : "success"} />;
    case "meta_results": {
      const said = metaSays(part, part.resultKind);
      if (!said) return <CellEmpty />;
      const cost = metaCostPerResult(part);
      return (
        <Metric
          main={t(`table.meta_${said.kind}`, { count: said.count })}
          sub={lines([
            said.kind === "purchases" && t("table.sub.sent", { count: m.sentToMeta ?? 0 }),
            cost && t("table.sub.each", { amount: formatIn(cost.amount, cost.currency, locale) }),
            d.metaRoas !== null && t("table.sub.meta_roas", { roas: formatRoas(d.metaRoas, locale) }),
          ])}
        />
      );
    }
  }
}

export const GROUP_EDGE = "border-s border-border";
const firstOf = (key: ColumnKey) => COLUMN_GROUPS[groupOf(key)][0] === key;

/**
 * A report table: the rows' name column held in place while the numbers
 * scroll, the columns under their groups, sortable by any column, the total
 * last. On a phone, each row is a card with the few numbers that matter.
 */
export function MetricTable<R extends MetricRow>({
  rows,
  rowKey,
  nameLabel,
  nameTip,
  renderName,
  columns = COLUMNS,
  mobile = ["spend", "orders", "cost_per_order", "confirmed", "delivered", "contribution"],
  onOpen,
  canOpen,
  extra,
}: {
  rows: readonly R[];
  rowKey: (row: R) => string;
  nameLabel: string;
  nameTip?: string;
  renderName: (row: R, place: "table" | "card") => ReactNode;
  columns?: readonly ColumnKey[];
  mobile?: readonly ColumnKey[];
  onOpen?: (row: R) => void;
  canOpen?: (row: R) => boolean;
  /** A column of the view's own, shown right after the name (a placement's share of spend). */
  extra?: { label: string; tip: string; cell: (row: R) => ReactNode };
}) {
  const t = useT("ads");
  const locale = useLocale();
  const [sort, setSort] = useState<{ key: ColumnKey; direction: "asc" | "desc" }>({ key: "spend", direction: "desc" });
  const sorted = sortRows(rows, sort.key, sort.direction);
  const total: MetricRow = { ...totalsOf([...rows]), resultKind: commonKind(rows.map((row) => row.resultKind ?? null)) };
  const opens = (row: R) => !!onOpen && (canOpen ? canOpen(row) : true);
  const anyOpens = rows.some(opens);
  const groups = (Object.keys(COLUMN_GROUPS) as ColumnGroup[]).map((group) => ({ group, span: columns.filter((key) => groupOf(key) === group).length })).filter(({ span }) => span > 0);

  function sortBy(key: ColumnKey) {
    setSort((current) => (current.key === key ? { key, direction: current.direction === "desc" ? "asc" : "desc" } : { key, direction: "desc" }));
  }

  const stickyHead = "sticky start-0 z-20 bg-subtle";
  const stickyCell = "sticky start-0 z-10 bg-card group-hover/row:bg-subtle";

  return (
    <>
      <ul className="divide-y divide-border @3xl:hidden">
        {sorted.map((row) => (
          <li key={rowKey(row)}>
            <button type="button" disabled={!opens(row)} onClick={() => onOpen?.(row)} className="flex w-full items-start gap-3 px-4 py-3.5 text-start transition-colors enabled:active:bg-subtle">
              <span className="min-w-0 flex-1">
                {renderName(row, "card")}
                <MiniStats items={mobile.map((key) => ({ label: t(`table.col.${key}`), value: metricCell(key, row, t, locale) }))} />
              </span>
              {opens(row) && <ChevronRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground rtl:rotate-180" />}
            </button>
          </li>
        ))}
      </ul>
      <div className="relative hidden overflow-x-auto @3xl:block">
        <Table className="min-w-max">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${stickyHead} h-8`} colSpan={extra ? 2 : 1} />
              {groups.map(({ group, span }) => (
                <TableHead key={group} colSpan={span} className={`h-8 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground ${GROUP_EDGE}`}>
                  {t(`table.group.${group}`)}
                </TableHead>
              ))}
              {anyOpens && <TableHead className="h-8 w-px" />}
            </TableRow>
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${stickyHead} min-w-40 align-bottom!`}>
                <span className="inline-flex items-center gap-1">
                  {nameLabel}
                  {nameTip && <InfoTip label={nameLabel}>{nameTip}</InfoTip>}
                </span>
              </TableHead>
              {extra && (
                <TableHead numeric className="h-auto px-2.5! py-2 align-bottom!">
                  <span className="inline-flex items-end justify-end gap-1">
                    <span className="max-w-[4.25rem] whitespace-normal text-end leading-tight">{extra.label}</span>
                    <InfoTip label={extra.label}>{extra.tip}</InfoTip>
                  </span>
                </TableHead>
              )}
              {columns.map((key) => {
                const label = t(`table.col.${key}`);
                const active = sort.key === key;
                return (
                  <TableHead key={key} numeric className={`h-auto px-2.5! py-2 align-bottom! ${firstOf(key) ? GROUP_EDGE : ""}`} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                    <span className="inline-flex items-end justify-end gap-1">
                      <button type="button" onClick={() => sortBy(key)} className={`inline-flex items-end gap-1 rounded text-end hover:text-foreground ${active ? "text-foreground" : ""}`} aria-label={t("table.sort_by", { column: label })}>
                        {active && (sort.direction === "desc" ? <ArrowDown size={12} aria-hidden="true" className="mb-0.5 shrink-0" /> : <ArrowUp size={12} aria-hidden="true" className="mb-0.5 shrink-0" />)}
                        <span className="max-w-[4.25rem] whitespace-normal leading-tight">{label}</span>
                      </button>
                      <InfoTip label={label}>{t(`table.tip.${key}`)}</InfoTip>
                    </span>
                  </TableHead>
                );
              })}
              {anyOpens && (
                <TableHead className="w-px">
                  <span className="sr-only">{t("table.open")}</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((row) => (
              <TableRow key={rowKey(row)} onClick={opens(row) ? () => onOpen?.(row) : undefined} className={opens(row) ? "cursor-pointer" : undefined}>
                <TableCell className={`${stickyCell} max-w-80`}>{renderName(row, "table")}</TableCell>
                {extra && <TableCell numeric className="px-2.5!">{extra.cell(row)}</TableCell>}
                {columns.map((key) => (
                  <TableCell key={key} numeric className={`px-2.5! py-2.5 ${firstOf(key) ? GROUP_EDGE : ""}`}>
                    {metricCell(key, row, t, locale)}
                  </TableCell>
                ))}
                {anyOpens && <TableCell className="w-px">{opens(row) && <ChevronRight size={15} aria-hidden="true" className="text-muted-foreground rtl:rotate-180" />}</TableCell>}
              </TableRow>
            ))}
            {rows.length > 1 && (
              <TableRow className="bg-subtle/70 font-semibold hover:bg-subtle/70">
                <TableCell className="sticky start-0 z-10 bg-subtle">{t("table.total")}</TableCell>
                {extra && <TableCell />}
                {columns.map((key) => (
                  <TableCell key={key} numeric className={`px-2.5! py-2.5 ${firstOf(key) ? GROUP_EDGE : ""}`}>
                    {metricCell(key, total, t, locale)}
                  </TableCell>
                ))}
                {anyOpens && <TableCell className="w-px" />}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
