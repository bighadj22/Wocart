// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbandonedOrder, OrderDetail, OrderPayment } from "@/features/orders/types";

const api = vi.hoisted(() => ({ recordRefund: vi.fn(), setLineReturn: vi.fn() }));
vi.mock("@/features/orders/api", () => api);
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import { CheckoutState } from "./CheckoutState";
import { OrderPaymentCard } from "./OrderPaymentCard";
import { OrderProductsCard } from "./OrderProductsCard";
import { PaymentMark } from "./PaymentMark";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  api.recordRefund.mockReset().mockResolvedValue(undefined);
  notifications.success.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const render = (node: ReactNode) => {
  act(() => root.render(node));
  return document.body.textContent ?? "";
};
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((one) => one.textContent?.trim() === label);
const press = (label: string) => act(async () => button(label)!.click());
const type = (value: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>('input[type="number"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

const PAID: OrderPayment = {
  id: "pay-1", provider: "chargily", live: true, state: "paid", amount: 5000, reference: "01abc", storeFee: 75, problem: null, payer: null,
  createdAt: "2026-12-23T10:00:00.000Z", paidAt: "2026-12-23T10:04:00.000Z", refunded: 0, refundedAt: null, refundedByName: null,
};
const card = (payment: Partial<OrderPayment> = {}, { toRefund = 0, canRefund = true, onChanged = vi.fn() } = {}) =>
  render(<OrderPaymentCard order={{ id: "o1", payments: [{ ...PAID, ...payment }], toRefund }} canRefund={canRefund} onChanged={onChanged} />);

describe("the mark of how an order is paid", () => {
  it("names cash on delivery and Chargily, and says when it was a test or was given back", () => {
    expect(render(<PaymentMark order={{ paymentMethod: "cod" }} />)).toBe("Cash on delivery");
    expect(render(<PaymentMark order={{ paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 0 }} />)).toBe("Chargily");
    expect(render(<PaymentMark order={{ paymentMethod: "chargily", paidOnline: 0, paymentTest: true }} />)).toBe("Chargily · Test");
    expect(render(<PaymentMark order={{ paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 5000 }} />)).toBe("Chargily · Refunded");
  });
});

describe("an abandoned checkout", () => {
  const checkout = (more: Partial<AbandonedOrder>) => ({ status: "abandoned", convertedOrderId: null, convertedOrderNumber: null, orderedSince: null, lastRecoveryAt: null, ...more }) as AbandonedOrder;

  it("says the shopper chose Chargily and did not pay, until it has its order", () => {
    expect(render(<CheckoutState checkout={checkout({ paymentMethod: "chargily" })} />)).toContain("Chargily, not paid");
    expect(render(<CheckoutState checkout={checkout({ paymentMethod: null })} />)).not.toContain("not paid");
    expect(render(<CheckoutState checkout={checkout({ paymentMethod: "chargily", status: "converted", convertedOrderId: "o1", convertedOrderNumber: "ORD-1" })} />)).not.toContain("not paid");
  });
});

describe("the order's totals", () => {
  const totals = (more: Partial<OrderDetail>) =>
    render(
      <OrderProductsCard
        order={{ id: "o1", stage: "confirmed", products: [], price: 4600, deliveryFee: 400, couponCode: null, couponDiscount: 0, deliveryOfferId: null, deliveryOfferName: null, codAmount: 0, ...more } as unknown as OrderDetail}
        locale="en"
        canRecordRefused={false}
        canOpenProducts={false}
        onChanged={() => {}}
      />,
    );

  it("take off what was paid online, and show what the courier still collects", () => {
    expect(totals({ paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 0 })).toMatch(/Total price5,000 DAPaid with Chargily.*-5,000.? DALeft to collect0 DA/);
    expect(totals({ paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 700, codAmount: 700 })).toContain("Given back700 DALeft to collect700 DA");
  });

  it("follow the parcel once there is one", () => {
    expect(totals({ paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 0, shipment: { codAmount: 250 } as OrderDetail["shipment"] })).toContain("Left to collect250 DA");
  });

  it("say nothing more of an order paid in cash, or with a test key", () => {
    expect(totals({ paymentMethod: "cod", paidOnline: 0, codAmount: 5000 })).not.toContain("Left to collect");
    expect(totals({ paymentMethod: "chargily", paidOnline: 0, paymentTest: true, codAmount: 5000 })).not.toContain("Left to collect");
  });
});

describe("the payment card", () => {
  it("is not there for an order never paid online", () => {
    expect(render(<OrderPaymentCard order={{ id: "o1", payments: [], toRefund: 0 }} canRefund onChanged={() => {}} />)).toBe("");
  });

  it("shows the payment, its number and the fee, and the fee to no one who may not see it", () => {
    const text = card();
    for (const said of ["Chargily", "Paid", "5,000 DA", "01abc", "Fee paid by the store75 DA"]) expect(text).toContain(said);
    expect(card({ storeFee: null })).not.toContain("Fee paid by the store");
  });

  it("says who paid, with what they told the provider and nothing more", () => {
    const said = card({ payer: { name: "Amine Test", email: "amine@example.com", phone: "0550000000" } });
    expect(said).toContain("Paid by");
    for (const detail of ["Amine Test", "amine@example.com", "0550000000"]) expect(said).toContain(detail);
    expect(card({ payer: { name: null, email: "amine@example.com", phone: null } })).toContain("Paid byamine@example.com");
    expect(card({ payer: null })).not.toContain("Paid by");
  });

  it("says a test moved no money, and offers no refund of it", () => {
    expect(card({ live: false })).toContain("The courier collects the full amount.");
    expect(button("Record a refund")).toBeUndefined();
  });

  it("warns of a payment that came after its stock was sold", () => {
    expect(card({ problem: "no_stock" })).toContain("Paid after its stock had been sold");
  });

  it("offers no refund to a member who may not record one, nor once all is given back", () => {
    card({}, { canRefund: false });
    expect(button("Record a refund")).toBeUndefined();
    card({ refunded: 5000 });
    expect(button("Record a refund")).toBeUndefined();
  });

  it("asks for what the customer is owed, and sends it with what was shown as given back", async () => {
    const onChanged = vi.fn();
    expect(card({ refunded: 1000 }, { toRefund: 700, onChanged })).toContain("700 DA to give back to the customer");
    await press("Record a refund");
    expect(document.querySelector<HTMLInputElement>('input[type="number"]')!.value).toBe("700");
    expect(document.body.textContent).toContain("This only writes it down");
    await press("Record");
    expect(api.recordRefund).toHaveBeenCalledWith("o1", "pay-1", { amount: 700, refunded: 1000 });
    expect(notifications.success).toHaveBeenCalledWith("Refund recorded");
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it.each(["0", "4001", "1.5", ""])("does not take %j of the 4,000 left", async (value) => {
    card({ refunded: 1000 });
    await press("Record a refund");
    await type(value);
    expect(button("Record")!.disabled).toBe(true);
  });

  it("keeps the window open and says why when another refund came first", async () => {
    api.recordRefund.mockRejectedValue({ code: "ORDER_CHANGED" });
    const onChanged = vi.fn();
    card({}, { onChanged });
    await press("Record a refund");
    await press("Record");
    expect(document.body.textContent).toContain("Another refund was recorded meanwhile");
    expect(onChanged).toHaveBeenCalledOnce();
    expect(button("Record")!.disabled).toBe(false);
  });
});
