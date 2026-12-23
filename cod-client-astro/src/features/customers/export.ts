import type { Locale } from "@/i18n/config";
import type { Translate } from "@/i18n/core";
import { communeLabel, wilayaLabel } from "@/lib/places";
import { sheetOf, type Column, type Sheet } from "@/lib/xlsx";
import { returnedRateOf } from "../../../../cod-shared/orders/delivery-record";
import type { Customer } from "./types";

/** The customers, a row each: how to reach them, what they ordered and how their deliveries went. */
export function customerSheets(rows: readonly Customer[], { locale, file }: { locale: Locale; file: Translate }): Sheet[] {
  const column = (key: string, value: Column<Customer>["value"]): Column<Customer> => ({ title: file(`columns.${key}`), value });
  return [
    sheetOf(
      file("sheets.customers"),
      [
        column("customer", (customer) => customer.name),
        column("phone", (customer) => customer.phone),
        column("phone2", (customer) => customer.phone2),
        column("email", (customer) => customer.email),
        column("wilaya", (customer) => wilayaLabel(customer.wilayaId, customer.wilaya, locale)),
        column("commune", (customer) => communeLabel(customer.communeId, customer.commune, locale)),
        column("address", (customer) => customer.address),
        column("orders", (customer) => customer.totalOrders),
        column("delivered", (customer) => customer.deliveryRecord?.delivered ?? null),
        column("returned", (customer) => customer.deliveryRecord?.returned ?? null),
        column("return_rate", (customer) => customer.deliveryRecord ? returnedRateOf(customer.deliveryRecord) : null),
        column("spent", (customer) => customer.totalSpent),
        column("last_order", (customer) => (customer.lastOrderAt ? new Date(customer.lastOrderAt) : null)),
        column("joined", (customer) => new Date(customer.createdAt)),
      ],
      rows,
    ),
  ];
}
