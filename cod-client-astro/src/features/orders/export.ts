import type { Locale } from "@/i18n/config";
import type { Translate } from "@/i18n/core";
import { communeLabel, wilayaLabel } from "@/lib/places";
import { sheetOf, type Column, type Sheet } from "@/lib/xlsx";
import { parseCustomFieldAnswers } from "../../../../cod-shared/checkout-form/apply";
import { deliveredBy, orderTotal, sourceLabel, stageLabel } from "./model";
import { leftToCollect, paymentLabel } from "./payment";
import type { ExportedOrder, SoldLine } from "./types";

export interface OrderFileWords {
  locale: Locale;
  file: Translate;
  orders: Translate;
}

const joined = (parts: ReadonlyArray<string | null | undefined>, between: string) => parts.filter(Boolean).join(between) || null;
const productOf = ({ productName, variantLabel, quantity }: SoldLine) => `${productName}${variantLabel ? ` (${variantLabel})` : ""} × ${quantity}`;
const statusOf = (order: ExportedOrder, orders: Translate) => stageLabel(orders, order.stage, order.unansweredCalls);

/** The orders, a row each, then a row for each product they sold. */
export function orderSheets(rows: readonly ExportedOrder[], { locale, file, orders }: OrderFileWords): Sheet[] {
  const column = <Row>(key: string, value: Column<Row>["value"]): Column<Row> => ({ title: file(`columns.${key}`), value });
  const sold = rows.flatMap((order) => order.lines.map((line) => ({ order, line })));
  return [
    sheetOf<ExportedOrder>(
      file("sheets.orders"),
      [
        column("order", (order) => order.orderNumber),
        column("date", (order) => new Date(order.createdAt)),
        column("status", (order) => statusOf(order, orders)),
        column("customer", (order) => order.customerName),
        column("phone", (order) => order.phone),
        column("wilaya", (order) => wilayaLabel(order.wilayaId, order.wilaya, locale)),
        column("commune", (order) => communeLabel(order.communeId, order.commune, locale)),
        column("address", (order) => order.address),
        column("products", (order) => joined(order.lines.map(productOf), " + ")),
        column("units", (order) => order.lines.reduce((units, line) => units + line.quantity, 0)),
        column("products_total", (order) => order.price),
        column("delivery_fee", (order) => order.deliveryFee),
        column("total", (order) => orderTotal(order)),
        column("payment", (order) => paymentLabel(order.paymentMethod, orders)),
        column("paid_online", (order) => (order.paidOnline ?? 0) - (order.refundedOnline ?? 0)),
        column("to_collect", (order) => leftToCollect(order)),
        column("delivery_type", (order) => orders(`delivery_type.${order.deliveryType}`)),
        column("delivered_by", (order) => deliveredBy(order)?.name ?? null),
        column("tracking", (order) => order.trackingNumber),
        column("delivered_at", (order) => (order.deliveredAt ? new Date(order.deliveredAt) : null)),
        column("source", (order) => joined([sourceLabel(orders, order.source), order.source?.adName ?? order.source?.campaignName], " · ")),
        column("assignee", (order) => order.assigneeName ?? null),
        column("email", (order) => order.customerEmail ?? null),
        column("answers", (order) => joined(parseCustomFieldAnswers(order.customFieldsJson).map(({ label, value }) => `${label}: ${value}`), " · ")),
        column("notes", (order) => order.notes),
      ],
      rows,
    ),
    sheetOf<(typeof sold)[number]>(
      file("sheets.products"),
      [
        column("order", ({ order }) => order.orderNumber),
        column("date", ({ order }) => new Date(order.createdAt)),
        column("status", ({ order }) => statusOf(order, orders)),
        column("product", ({ line }) => line.productName),
        column("variant", ({ line }) => line.variantLabel),
        column("sku", ({ line }) => line.sku),
        column("quantity", ({ line }) => line.quantity),
        column("returned_units", ({ line }) => line.returnedQuantity),
        column("unit_price", ({ line }) => line.pricePerUnit),
        column("total", ({ line }) => line.lineTotal),
      ],
      sold,
    ),
  ];
}
