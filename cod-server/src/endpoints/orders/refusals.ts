/**
 * Why an order write was refused, as API errors — shared by the routes and
 * the AI tools so both say the same thing.
 */

import { BusinessLogicError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors/classes";
import type { LineReturn } from "../../../../cod-shared/queries/orders";
import type { LinesEdit, LinesQuoting } from "../../../../cod-shared/queries/order-lines";
import type { OrderStockError } from "../../../../cod-shared/queries/order-stock";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";

/** The order has a shipment: its delivery is the shipment's, and its processing is finished. */
export function orderHasShipment(orderId: string, what: string): ConflictError {
  return new ConflictError(
    `This order has a shipment, so ${what}. Change the parcel through its shipment, or void the shipment first.`,
    ERROR_CODES.ORDER_HAS_SHIPMENT,
    { orderId },
  );
}

/** Someone changed the order between reading it and writing it. */
export function orderChanged(orderId: string): ConflictError {
  return new ConflictError("The order changed meanwhile; reload it and try again", ERROR_CODES.ORDER_CHANGED, { orderId });
}

/** Archiving waits for the order to finish: cancelled, or its delivery ended. */
export function orderNotFinished(orderId: string): ConflictError {
  return new ConflictError(
    "Only a finished order can be archived: cancel it, or wait until its shipment is delivered, returned or cancelled",
    ERROR_CODES.ORDER_NOT_FINISHED,
    { orderId },
  );
}

export function refusalFor(
  outcome: { ok: false; reason: "not_found" | "has_shipment" | "changed" | "not_finished" },
  orderId: string,
  what: string,
) {
  switch (outcome.reason) {
    case "not_found":
      return new NotFoundError("Order", orderId);
    case "has_shipment":
      return orderHasShipment(orderId, what);
    case "changed":
      return orderChanged(orderId);
    case "not_finished":
      return orderNotFinished(orderId);
  }
}

/** Why a line return was not recorded. */
export function lineReturnRefusal(outcome: Extract<LineReturn, { ok: false }>, orderId: string, productLineId: string) {
  const context = { orderId, productLineId };
  switch (outcome.reason) {
    case "line_not_found":
      return new NotFoundError("Order line", productLineId);
    case "out_of_range":
      return new ValidationError(`returnedQuantity must be between 0 and ${outcome.quantity}`, ERROR_CODES.VALUE_OUT_OF_RANGE, context);
    case "order_closed":
      return new BusinessLogicError(
        "The order is cancelled or its parcel came back — every remaining unit is already back in stock",
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        context,
      );
    case "not_delivered":
      return new BusinessLogicError(
        "Units refused at the door are recorded once the order is delivered; before that, nothing has been refused",
        ERROR_CODES.ORDER_NOT_DELIVERED,
        context,
      );
    case "changed":
      return new ConflictError("The line changed meanwhile; reload the order and try again", ERROR_CODES.ORDER_CHANGED, context);
  }
}

/** A new order asks for more than the stock holds. */
export const stockRefusal = (error: OrderStockError) => new BusinessLogicError(error.message, ERROR_CODES.INSUFFICIENT_STOCK, { shortfalls: error.shortfalls });

/** Why an order's lines could not be edited (or quoted). */
export function linesEditRefusal(outcome: Extract<LinesEdit | LinesQuoting, { ok: false }>, orderId: string) {
  switch (outcome.reason) {
    case "not_found":
      return new NotFoundError("Order", orderId);
    case "cancelled":
      return new BusinessLogicError("Cannot edit a cancelled order — it was already reconciled.", ERROR_CODES.INVALID_STATUS_TRANSITION, { orderId });
    case "has_shipment":
      return orderHasShipment(orderId, "its products are the parcel's");
    case "changed":
      return orderChanged(orderId);
    case "insufficient_stock":
      return new BusinessLogicError("The stock cannot cover what the edit adds", ERROR_CODES.INSUFFICIENT_STOCK, { orderId, shortfalls: outcome.shortfalls });
    case "refused": {
      const refusal = outcome.refusal;
      const context = { orderId, ...refusal };
      switch (refusal.reason) {
        case "no_lines":
          return new ValidationError("An order keeps at least one paid line", ERROR_CODES.REQUIRED_FIELD_MISSING, context);
        case "too_many_lines":
          return new ValidationError(`An order has at most ${refusal.max} lines`, ERROR_CODES.VALUE_OUT_OF_RANGE, context);
        case "line_not_found":
          return new NotFoundError("Order line", refusal.lineId);
        case "locked_line":
          return new BusinessLogicError("A gift, or a line whose product was removed, can be kept or removed, not changed", ERROR_CODES.ORDER_LINE_LOCKED, context);
        case "duplicate_line":
          return new ValidationError("A product and variant appear on one line: change that line's quantity instead", ERROR_CODES.DUPLICATE_ENTITY, context);
        case "product_not_found":
          return new NotFoundError("Product", refusal.productId);
        case "variant_required":
          return new ValidationError("This product is sold by variant: choose one", ERROR_CODES.VARIANT_REQUIRED, context);
        case "variant_not_found":
          return new BusinessLogicError(`Variant ${refusal.variantId} is not an active variant of this product`, ERROR_CODES.VARIANT_NOT_FOUND, context);
      }
    }
  }
}
