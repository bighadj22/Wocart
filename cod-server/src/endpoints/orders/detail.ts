/**
 * An order as the API and the AI tools show it: the order, its delivery (the
 * shipment, with its history and actions), where it stands overall, each
 * line's picture, the customer's and the commune's delivery records, and —
 * for a member who may see finance — what the order earns.
 */

import type { AppDb } from "@/db";
import * as queries from "./queries";
import { loadShipmentView } from "../shipments/view";
import { getOrderShipment } from "../../../../cod-shared/shipments/queries";
import { orderNeedsAttention, orderStage } from "../../../../cod-shared/orders/stage";
import { orderMarginOf } from "../../../../cod-shared/orders/margin";
import { orderPayments } from "../../../../cod-shared/payments/order-payments";
import { getOrderInsights } from "../../../../cod-shared/queries/order-insights";
import type { MediaDelivery } from "../../../../cod-shared/media/delivery";

export async function loadOrderDetail(db: AppDb, orderId: string, options: { withCosts?: boolean; delivery: MediaDelivery }) {
  const order = await queries.getOrderById(db, orderId, options);
  if (!order) return null;
  const [shipment, insights] = await Promise.all([getOrderShipment(db, orderId), getOrderInsights(db, order, options.delivery)]);
  const cameToNothing = order.status === "cancelled" || Boolean(shipment?.returnedAt ?? shipment?.cancelledAt);
  const money = await orderPayments(db, order, shipment?.codAmount ?? null, cameToNothing);
  const margin = options.withCosts
    ? orderMarginOf({
        status: order.status,
        deliveryFee: order.deliveryFee,
        owed: order.codAmount,
        shipmentKind: shipment?.kind ?? null,
        handoffState: shipment?.handoffState ?? null,
        deliveredAt: shipment?.deliveredAt ?? null,
        returnedAt: shipment?.returnedAt ?? null,
        cancelledAt: shipment?.cancelledAt ?? null,
        codAmount: shipment?.codAmount ?? null,
        online: money.online,
        shippingCost: shipment?.shippingCost ?? null,
        returnFee: shipment?.returnFee ?? null,
        driverFee: shipment?.driverFee ?? null,
        lines: order.products.map((line) => ({ quantity: line.quantity, returnedQuantity: line.returnedQuantity, unitCost: "unitCost" in line ? line.unitCost : null })),
      })
    : undefined;
  return {
    ...order,
    products: order.products.map((line) => ({ ...line, image: insights.linePictures.get(line.id) ?? null })),
    customerRecord: insights.customer,
    communeRecord: insights.commune,
    ...(margin === undefined ? {} : { margin }),
    payments: money.payments.map(({ storeFee, ...payment }) => (options.withCosts ? { ...payment, storeFee } : payment)),
    toRefund: money.toRefund,
    shipment: shipment ? await loadShipmentView(db, shipment.id, { events: true }) : null,
    stage: orderStage(order.status, shipment ?? null),
    needsAttention: orderNeedsAttention(shipment ?? null),
  };
}
