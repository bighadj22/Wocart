/** An order as a line of the sheet. */
import type { OrderSnapshot, ShipmentSnapshot } from "@wocart/extension";
import type { Cell } from "./google";
import type { SheetLanguage } from "./passport";

type State = OrderSnapshot["status"] | "shipped" | "out" | "delivered" | "returning" | "returned";

const STATES: Record<SheetLanguage, Record<State, string>> = {
  ar: { new: "جديد", confirmed: "مؤكَّد", unreachable: "لا يرد", preparing: "قيد التحضير", ready: "جاهز", cancelled: "ملغى", shipped: "أُرسل", out: "خرج للتوصيل", delivered: "وصل", returning: "في طريق العودة", returned: "عاد" },
  fr: { new: "Nouvelle", confirmed: "Confirmée", unreachable: "Injoignable", preparing: "En préparation", ready: "Prête", cancelled: "Annulée", shipped: "Expédiée", out: "En livraison", delivered: "Livrée", returning: "Retour en cours", returned: "Retournée" },
  en: { new: "New", confirmed: "Confirmed", unreachable: "No answer", preparing: "Being prepared", ready: "Ready", cancelled: "Cancelled", shipped: "Shipped", out: "Out for delivery", delivered: "Delivered", returning: "Coming back", returned: "Returned" },
};

/** The number first: a line is found again by it, wherever the merchant sorted it. */
export const HEADERS: Record<SheetLanguage, readonly string[]> = {
  ar: ["رقم الطلب", "التاريخ", "الحالة", "الزبون", "الهاتف", "الولاية", "البلدية", "العنوان", "المنتجات", "ثمن المنتجات", "التوصيل", "المبلغ عند الاستلام", "رقم التتبّع"],
  fr: ["Commande", "Date", "État", "Client", "Téléphone", "Wilaya", "Commune", "Adresse", "Produits", "Prix des produits", "Livraison", "À encaisser", "Suivi"],
  en: ["Order", "Date", "Status", "Customer", "Phone", "Wilaya", "Commune", "Address", "Products", "Goods", "Delivery", "To collect", "Tracking"],
};

export function stateOf(order: Pick<OrderSnapshot, "status">, shipment: ShipmentSnapshot | null): State {
  if (!shipment || shipment.cancelledAt) return order.status;
  if (shipment.deliveredAt) return "delivered";
  if (shipment.returnedAt) return "returned";
  if (shipment.returnStartedAt) return "returning";
  return shipment.outForDeliveryAt ? "out" : "shipped";
}

const DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Algiers", dateStyle: "short", timeStyle: "short" });
const place = (at: { name: string; nameAr: string } | null, language: SheetLanguage): string => (at === null ? "" : language === "ar" ? at.nameAr : at.name);

export function lineOf(order: OrderSnapshot, shipment: ShipmentSnapshot | null, language: SheetLanguage): Cell[] {
  const { customer, destination } = order;
  return [
    order.number,
    DATE.format(new Date(order.placedAt)),
    STATES[language][stateOf(order, shipment)],
    customer.name,
    customer.phone,
    place(destination.wilaya, language),
    place(destination.commune, language) || (destination.city ?? ""),
    destination.address ?? "",
    order.lines.map((line) => `${line.quantity} × ${line.name}${line.variantLabel ? ` (${line.variantLabel})` : ""}`).join(", "),
    Number(order.subtotal.amount),
    Number(order.deliveryFee.amount),
    Number(order.total.amount),
    shipment?.trackingNumber ?? "",
  ];
}
