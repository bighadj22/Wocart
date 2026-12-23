/** Writing to an order's customer on WhatsApp. */
import { orderMessage, productWords, whatsAppUrl } from "@/lib/whatsapp";
import type { StoreSummary } from "@/features/settings/store-summary";
import { formatMoney } from "./model";
import { leftToCollect } from "./payment";
import type { OrderDetail } from "./types";

export type ChatOrder = Pick<OrderDetail, "phone" | "customerName" | "orderNumber" | "price" | "deliveryFee" | "codAmount" | "stage" | "needsAttention"> & {
  locale?: OrderDetail["locale"];
  products: ReadonlyArray<Pick<OrderDetail["products"][number], "quantity" | "productName" | "variantLabel">>;
  shipment: Pick<NonNullable<OrderDetail["shipment"]>, "codAmount"> | null;
};

/**
 * The chat with the customer, a first message ready about where their order
 * stands, once the store is known. It is in the language they ordered in,
 * else the store's. The amount is what the courier collects once the parcel
 * is given to one.
 */
export function orderChat(order: ChatOrder, store: StoreSummary | null): string | null {
  if (!store) return whatsAppUrl(order.phone);
  const lang = order.locale ?? store.lang;
  const due = order.shipment?.codAmount ?? leftToCollect(order);
  return whatsAppUrl(
    order.phone,
    orderMessage(lang, {
      customer: order.customerName,
      store: store.name,
      order: order.orderNumber,
      products: productWords(order.products),
      total: due > 0 ? formatMoney(due, lang) : null,
      stage: order.stage,
      needsAttention: order.needsAttention,
    }),
  );
}
