import type { Translate } from "@/i18n/core";
import { sheetOf, type Column, type Sheet } from "@/lib/xlsx";
import { stockAlertTone } from "./model";
import type { StockAlertItem } from "./types";

const STATUS = { out: "stock_overview.out_of_stock", low: "stock_overview.low_stock", ok: "stock.in_stock" } as const;

/** The stock, a row for each product or variant that is counted. */
export function stockSheets(rows: readonly StockAlertItem[], { file, products }: { file: Translate; products: Translate }): Sheet[] {
  const column = (key: string, value: Column<StockAlertItem>["value"]): Column<StockAlertItem> => ({ title: file(`columns.${key}`), value });
  return [
    sheetOf(
      file("sheets.stock"),
      [
        column("product", (item) => item.productName),
        column("variant", (item) => item.variantLabel),
        column("sku", (item) => item.sku),
        column("status", (item) => products(STATUS[stockAlertTone(item)])),
        column("stock", (item) => item.inventory),
        column("alert_at", (item) => item.lowStockThreshold),
        column("unit_price", (item) => item.price),
        column("stock_value", (item) => item.inventory * item.price),
        column("updated", (item) => (item.updatedAt ? new Date(item.updatedAt) : null)),
      ],
      rows,
    ),
  ];
}
