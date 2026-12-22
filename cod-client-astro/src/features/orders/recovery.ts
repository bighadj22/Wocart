/**
 * What the dashboard says about an abandoned checkout: its products in one
 * line, and what may still be done with it.
 */
import { abandonedMessage, whatsAppUrl } from "@/lib/whatsapp";
import type { StoreSummary } from "@/features/settings/store-summary";
import { abandonedBasketView } from "./model";
import type { AbandonedOrder, RecoveryView } from "./types";

export const RECOVERY_TABS: readonly RecoveryView[] = ["to_contact", "contacted", "recovered", "lost", "all"];

export function recoveryViewFrom(search: string): RecoveryView {
  const asked = new URLSearchParams(search).get("view");
  return RECOVERY_TABS.find((view) => view === asked) ?? "to_contact";
}

/** The products as a member says them to the shopper: "2 × Robe (Red / M)". */
export function basketWords(checkout: Pick<AbandonedOrder, "items" | "productName" | "variantLabel">): string[] {
  const basket = abandonedBasketView(checkout);
  if (basket.kind === "unknown") return [];
  const lines = basket.kind === "product" ? [{ ...basket, quantity: 1 }] : basket.lines;
  return lines.map((line) => `${line.quantity > 1 ? `${line.quantity} × ` : ""}${line.productName}${line.variantLabel ? ` (${line.variantLabel})` : ""}`);
}

/** The chat with the shopper, a first message ready in the store's language once the store is known. */
export function recoveryChat(checkout: Pick<AbandonedOrder, "phone" | "customerName" | "items" | "productName" | "variantLabel">, store: StoreSummary | null): string | null {
  return whatsAppUrl(checkout.phone, store ? abandonedMessage(store.lang, { customer: checkout.customerName, store: store.name, products: basketWords(checkout) }) : undefined);
}

/** Whether an order can still be made from it: it is not one already, or that order was deleted. */
export function canBecomeOrder(checkout: Pick<AbandonedOrder, "status" | "convertedOrderId">): boolean {
  return checkout.status !== "converted" || checkout.convertedOrderId === null;
}

export const orderFromCheckout = (id: string) => `/orders/new?checkout=${encodeURIComponent(id)}`;
