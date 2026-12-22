import { useState } from "react";
import { Badge, Card, CellEmpty, Pagination, Select, showRowOnClick, SortHeader, Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui";
import { pageOf } from "@/features/confirmation/views";
import { useLocale, useT } from "@/i18n/react";
import { COMPARED_FROM_PARCELS, orderedBy, pressResultColumn, RESULT_SORTS, sortRows, type ResultOrder, type ResultRow, type ResultSort } from "@/features/delivery/results";

const PAGE_SIZE = 10;

function useNumber() {
  const locale = useLocale();
  const tag = locale === "ar" ? "ar-DZ" : `${locale}-DZ`;
  return (value: number, digits = 0) => value.toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Of the parcels that ended, those delivered beside those returned. */
function Meter({ delivered, returned, className }: Pick<ResultRow, "delivered" | "returned"> & { className: string }) {
  return (
    <span aria-hidden="true" className={`flex h-1.5 gap-0.5 overflow-hidden rounded-full ${className}`}>
      {delivered > 0 && <span className="h-full rounded-full" style={{ flexGrow: delivered, backgroundColor: "var(--chart-delivered)" }} />}
      {returned > 0 && <span className="h-full rounded-full" style={{ flexGrow: returned, backgroundColor: "var(--chart-returns)" }} />}
    </span>
  );
}

/** What became of the row's parcels, without what did not happen to any. */
function Parts({ row: { delivered, returned, onTheWay }, days }: { row: ResultRow; days?: string }) {
  const t = useT("delivery_results");
  const number = useNumber();
  const parts: string[] = [
    delivered > 0 && t("table.delivered", { parcels: number(delivered) }),
    returned > 0 && t("table.returned", { parcels: number(returned) }),
    onTheWay > 0 && t("table.on_the_way", { parcels: number(onTheWay) }),
    days,
  ].filter((part) => typeof part === "string");
  return <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{parts.map((part) => part.replaceAll(" ", "\u00a0")).join(" · ")}</span>;
}

interface ResultsTableProps {
  title: string;
  rows: readonly ResultRow[];
  /** The key of the row the page is narrowed to; empty for none. */
  chosen: string;
  onChoose: (key: string) => void;
  isDriver?: (key: string) => boolean;
}

/**
 * Carriers or wilayas side by side; pressing one keeps only its parcels,
 * pressing it again brings the others back. A table where there is room, and
 * a list with its own sort where there is not.
 */
export function ResultsTable({ title, rows, chosen, onChoose, isDriver }: ResultsTableProps) {
  const t = useT("delivery_results");
  const locale = useLocale();
  const number = useNumber();
  const [order, setOrder] = useState<ResultOrder>(orderedBy("sent"));
  const [page, setPage] = useState(1);
  const shown = pageOf(sortRows(rows, order, locale), page, PAGE_SIZE);

  const sortWith = (next: ResultOrder) => {
    setOrder(next);
    setPage(1);
  };
  const head = (sort: ResultSort, label: string, help?: string) => (
    <SortHeader label={label} sortKey={sort} activeKey={order.sort} direction={order.direction} align={sort === "name" ? "start" : "end"} help={help} onSort={() => sortWith(pressResultColumn(order, sort))} />
  );
  const toggle = ({ key }: ResultRow) => onChoose(key === chosen ? "" : key);
  const mark = ({ key }: ResultRow) => isDriver?.(key) && <Badge size="sm">{t("driver")}</Badge>;

  return (
    <div className="@container">
      <Card
        title={title}
        flush
        className="overflow-hidden"
        action={
          <Select aria-label={`${t("table.sort_by")}: ${title}`} variant="pill" wrapperClassName="inline-flex @md:hidden" value={order.sort} onChange={(event) => sortWith(orderedBy(event.currentTarget.value as ResultSort))}>
            {RESULT_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {t(`table.sorts.${sort}`)}
              </option>
            ))}
          </Select>
        }
      >
        <ul className="divide-y divide-border border-t border-border @md:hidden">
          {shown.rows.map((row) => (
            <li key={row.key}>
              <button type="button" aria-pressed={row.key === chosen} onClick={() => toggle(row)} className={`block w-full px-4 py-3 text-start transition-colors active:bg-subtle ${row.key === chosen ? "bg-subtle" : ""}`}>
                <span className="flex items-center gap-2 text-sm text-foreground">
                  <span className={`min-w-0 truncate ${row.key === chosen ? "font-semibold" : "font-medium"}`}>{row.name}</span>
                  {mark(row)}
                  <span className="ms-auto shrink-0 font-semibold tabular-nums">{row.rate === null ? <CellEmpty /> : `${number(row.rate)}%`}</span>
                </span>
                {row.rate !== null && <Meter delivered={row.delivered} returned={row.returned} className="mt-2 w-full" />}
                <Parts row={row} days={row.averageDays === null ? undefined : t("table.average_days", { days: number(row.averageDays, 1) })} />
              </button>
            </li>
          ))}
        </ul>
        <div className="hidden @md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {head("name", t("table.name"))}
                {head("sent", t("table.sent"))}
                {head("rate", t("table.success"), t("table.success_help", { count: COMPARED_FROM_PARCELS }))}
                {head("averageDays", t("table.days"), t("table.days_help"))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.rows.map((row) => (
                <TableRow key={row.key} onClick={showRowOnClick(() => toggle(row))} className={`cursor-pointer ${row.key === chosen ? "bg-subtle" : ""}`}>
                  <TableCell className="w-full">
                    <span className="flex items-center gap-2">
                      <button type="button" aria-pressed={row.key === chosen} onClick={() => toggle(row)} className={`text-start underline-offset-2 hover:underline ${row.key === chosen ? "font-semibold" : "font-medium"}`}>
                        {row.name}
                      </button>
                      {mark(row)}
                    </span>
                    <Parts row={row} />
                  </TableCell>
                  <TableCell numeric>{number(row.sent)}</TableCell>
                  <TableCell numeric className="font-semibold">
                    {row.rate === null ? (
                      <CellEmpty />
                    ) : (
                      <>
                        {number(row.rate)}%
                        <Meter delivered={row.delivered} returned={row.returned} className="ms-auto mt-1.5 w-16" />
                      </>
                    )}
                  </TableCell>
                  <TableCell numeric>{row.averageDays === null ? <CellEmpty /> : number(row.averageDays, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {shown.totalPages > 1 && <Pagination page={shown.page} totalPages={shown.totalPages} total={shown.total} pageSize={PAGE_SIZE} onPageChange={setPage} />}
      </Card>
    </div>
  );
}
