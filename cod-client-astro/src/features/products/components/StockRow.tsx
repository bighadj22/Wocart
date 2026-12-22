import { memo, type KeyboardEvent } from "react";
import { ArrowRight, History, PackagePlus } from "lucide-react";
import { Badge, CellEmpty, IconButton, RowActions, RowTitle, TableCell, TableRow, inputClass, openRowOnClick } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { ProductThumbnail } from "@/features/products/components/ProductThumbnail";
import { formatStockDate, stockAlertTone } from "@/features/products/model";
import { stockName, type StockDraft } from "@/features/products/stock-drafts";
import type { StockAlertItem, StockListItem } from "@/features/products/types";

export interface StockRowProps {
  item: StockListItem;
  /** What was typed over its stock, not saved yet. */
  draft: StockDraft | undefined;
  /** Whether the member may change the stock; without it the row only shows. */
  manage: boolean;
  saving: boolean;
  onType: (item: StockListItem, text: string) => void;
  onLeave: (item: StockListItem) => void;
  onUndo: (item: StockListItem) => void;
  onAdjust: (item: StockListItem) => void;
  onHistory: (item: StockListItem) => void;
}

const productHref = (item: StockAlertItem) => `/products/${encodeURIComponent(item.productId)}`;

function StockStatus({ item }: { item: StockAlertItem }) {
  const t = useT("products");
  const tone = stockAlertTone(item);
  if (tone === "out") return <Badge tone="critical">{t("stock_overview.out_of_stock")}</Badge>;
  if (tone === "low") return <Badge tone="warning">{t("stock_overview.low_stock")}</Badge>;
  return <Badge tone="success">{t("stock.in_stock")}</Badge>;
}

/** Goes to the quantity of the row above or below, as in a spreadsheet. */
function goTo(from: HTMLInputElement, step: 1 | -1) {
  const quantities = [...(from.closest("[data-stock-rows]")?.querySelectorAll<HTMLInputElement>("[data-quantity]") ?? [])];
  quantities[quantities.indexOf(from) + step]?.focus();
}

/** The stock of a row, typed over in place: Enter goes on to the next row, Escape takes the number back. */
function StockQuantity({ item, draft, saving, onType, onLeave, onUndo }: StockRowProps) {
  const t = useT("products");

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") onUndo(item);
    else if (event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey)) goTo(event.currentTarget, -1);
    else if (event.key === "ArrowDown" || event.key === "Enter") goTo(event.currentTarget, 1);
    else return;
    event.preventDefault();
  }

  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {draft && (
        <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
          <span className="sr-only">{t("stock_overview.before")}</span>
          {draft.seen}
          <ArrowRight size={12} aria-hidden="true" className="rtl:rotate-180" />
        </span>
      )}
      <input
        data-quantity
        type="text"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="next"
        aria-label={t("stock_overview.quantity_of", { name: stockName(item) })}
        value={draft ? draft.typed : String(item.inventory)}
        disabled={saving}
        onChange={(event) => onType(item, event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => onLeave(item)}
        onKeyDown={onKeyDown}
        className={`${inputClass} !w-20 px-2 text-center font-medium tabular-nums ${draft ? "!border-ring bg-primary/[0.06]" : ""}`}
      />
    </span>
  );
}

function StockActions({ item, manage, onAdjust, onHistory }: StockRowProps) {
  const t = useT("products");
  return (
    <RowActions>
      <IconButton type="button" aria-label={t("actions.stock_history")} title={t("actions.stock_history")} onClick={() => onHistory(item)}>
        <History size={15} aria-hidden="true" />
      </IconButton>
      {manage && (
        <IconButton type="button" aria-label={t("actions.adjust_stock")} title={t("actions.adjust_stock")} onClick={() => onAdjust(item)}>
          <PackagePlus size={15} aria-hidden="true" />
        </IconButton>
      )}
    </RowActions>
  );
}

/** A row is drawn again only when it changes: typing in one leaves the others alone. */
export const StockDesktopRow = memo(function StockDesktopRow(props: StockRowProps) {
  const { item, manage } = props;
  const updated = formatStockDate(item.updatedAt, useLocale());
  return (
    <TableRow onClick={openRowOnClick(productHref(item))} className="cursor-pointer">
      <TableCell className="max-w-80">
        <span className="flex min-w-0 items-center gap-3">
          <ProductThumbnail image={item.image} size="sm" />
          <span className="min-w-0">
            <RowTitle href={productHref(item)}>{item.productName}</RowTitle>
            {item.variantLabel && <span className="block truncate text-xs text-muted-foreground">{item.variantLabel}</span>}
          </span>
        </span>
      </TableCell>
      <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
        {item.sku ?? <CellEmpty />}
      </TableCell>
      <TableCell>
        <StockStatus item={item} />
      </TableCell>
      <TableCell numeric>{item.lowStockThreshold}</TableCell>
      <TableCell numeric className="font-medium">
        {manage ? <StockQuantity {...props} /> : item.inventory}
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">{updated ?? <CellEmpty />}</TableCell>
      <TableCell className="w-px">
        <StockActions {...props} />
      </TableCell>
    </TableRow>
  );
});

export const StockMobileRow = memo(function StockMobileRow(props: StockRowProps) {
  const { item, manage } = props;
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-3">
        <ProductThumbnail image={item.image} size="md" />
        <a href={productHref(item)} className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{item.productName}</span>
          {item.variantLabel && <span className="block truncate text-xs text-muted-foreground">{item.variantLabel}</span>}
          {item.sku && (
            <bdi dir="ltr" className="block truncate font-mono text-xs text-muted-foreground">
              {item.sku}
            </bdi>
          )}
        </a>
        <StockActions {...props} />
      </div>
      <div className="flex min-h-10 items-center justify-between gap-3">
        <StockStatus item={item} />
        {manage ? <StockQuantity {...props} /> : <span className="text-lg font-semibold tabular-nums text-foreground">{item.inventory}</span>}
      </div>
    </div>
  );
});
