import { describe, expect, it } from "vitest";
import { makeT } from "@/i18n/core";
import { getDict } from "@/i18n/dictionaries";
import { leftToCollect, paymentLabel, paymentStanding, refundable, refundError } from "./payment";
import type { OrderPayment } from "./types";

const t = makeT(getDict("en", "orders"), getDict("en", "orders"), "en");
const online = { paymentMethod: "chargily", paidOnline: 5000, refundedOnline: 0, paymentTest: false };

describe("how an order is paid", () => {
  it("is said for both ways, and not guessed when the server does not say", () => {
    expect(paymentLabel("cod", t)).toBe("Cash on delivery");
    expect(paymentLabel("chargily", t)).toBe("Chargily");
    expect(paymentLabel("a-later-provider", t)).toBe("a-later-provider");
    expect(paymentLabel(undefined, t)).toBeNull();
  });

  it("tells money received from a test, and from money given back", () => {
    expect(paymentStanding({ paymentMethod: "cod" })).toBe("cash");
    expect(paymentStanding({})).toBe("cash");
    expect(paymentStanding(online)).toBe("paid");
    expect(paymentStanding({ ...online, refundedOnline: 1 })).toBe("partly_refunded");
    expect(paymentStanding({ ...online, refundedOnline: 5000 })).toBe("refunded");
    expect(paymentStanding({ ...online, paidOnline: 0, paymentTest: true })).toBe("test");
  });
});

describe("what is left to collect", () => {
  it("is the server's figure, zero included", () => {
    expect(leftToCollect({ price: 4600, deliveryFee: 400, codAmount: 0 })).toBe(0);
    expect(leftToCollect({ price: 4600, deliveryFee: 400, codAmount: 300 })).toBe(300);
    expect(leftToCollect({ price: 4600, deliveryFee: 400, codAmount: null })).toBe(5000);
  });
});

describe("a refund", () => {
  const payment = { state: "paid", live: true, amount: 5000, refunded: 1200 } as OrderPayment;

  it("is only of real money received, less what was given back", () => {
    expect(refundable(payment)).toBe(3800);
    expect(refundable({ ...payment, live: false })).toBe(0);
    expect(refundable({ ...payment, state: "expired" })).toBe(0);
  });

  it("says why it was refused", () => {
    expect(refundError({ code: "ORDER_CHANGED" }, t)).toContain("Another refund was recorded meanwhile");
    expect(refundError({ code: "REFUND_TOO_MUCH" }, t)).toContain("more than what is left");
    expect(refundError(new Error("x"), t)).toBe("The refund could not be recorded. Try again.");
  });
});
