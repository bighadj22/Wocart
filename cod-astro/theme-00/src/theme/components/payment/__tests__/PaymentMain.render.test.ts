// @vitest-environment node
/// <reference types="vitest/globals" />
/**
 * The payment page: what a shopper is told when their order is not made yet,
 * and the ways on it gives them in each case.
 */
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { OrderPayment } from "@wocart/storefront";
import type { OrderPaymentPage } from "@wocart/storefront/astro";
import { describe, expect, it } from "vitest";
import PaymentMain from "@/theme/components/payment/PaymentMain.astro";
import { testLocals } from "@/theme/__tests__/support/locals";
import { en } from "@/theme/content/en";

const PAY_URL = "https://pay.example/checkouts/1/pay";
const payment: OrderPayment = { orderId: "o1", orderNumber: "ORD-20261223-0001", method: "chargily", price: 6000, deliveryFee: 600, couponDiscount: 0, total: 6600, state: "waiting", payUrl: PAY_URL, endsAt: "2026-12-23T10:30:00.000Z", test: false };

async function render(page: Exclude<OrderPaymentPage, { status: "placed" }>, refused = false, locals = testLocals()) {
  const container = await AstroContainer.create();
  return container.renderToString(PaymentMain, { props: { content: en, payment: page, refused }, locals, request: new Request("https://shop.example/payment?order=o1") });
}

const pays = (html: string) => [...html.matchAll(/<button[^>]*name="pay" value="(\w+)"/g)].map((m) => m[1]);

describe("the payment page", () => {
  it("offers a waiting order its pay page, cash, and to look again", async () => {
    const html = await render({ status: "waiting", payment, payUrl: PAY_URL });
    expect(html).toContain(`href="${PAY_URL}"`);
    expect(pays(html)).toEqual(["cash"]);
    expect(html).toContain("11:30");
    expect(html).toContain("ORD-20261223-0001");
    expect(html).toContain(en.payCheckAgain);
    expect(html).toMatch(/name="orderId" value="o1"/);
  });

  it("offers a failed payment another try, or cash", async () => {
    const html = await render({ status: "not-paid", payment: { ...payment, state: "failed", payUrl: null } });
    expect(pays(html)).toEqual(["online", "cash"]);
    expect(html).not.toContain("https://pay.example");
    expect(html).toContain(en.payFailedTitle);
  });

  it("asks for no money once the time is up, or for a payment nobody knows", async () => {
    for (const page of [{ status: "ended", payment: { ...payment, state: "ended", payUrl: null } }, { status: "not-found" }] as const) {
      const html = await render(page);
      expect(pays(html)).toEqual([]);
      expect(html).toContain(en.backToStore);
    }
  });

  it("tells a shopper who may have paid that nothing is lost when the store does not answer", async () => {
    const html = await render({ status: "unavailable" });
    expect(html).toContain(en.payUnknownText);
    expect(html).toContain(en.payCheckAgain);
    expect(pays(html)).toEqual([]);
  });

  it("stays in the shopper's language, on this order", async () => {
    const html = await render({ status: "not-paid", payment }, false, testLocals({ locale: "fr", routing: { primary: "ar", published: ["ar", "fr"] } }));
    expect(html).toMatch(/<form method="POST" action="\/fr\/payment\?order=o1&(amp;|#38;)?_action=continuePayment"/);
    expect(await render({ status: "unavailable" }, false, testLocals({ locale: "fr", routing: { primary: "ar", published: ["ar", "fr"] } }))).toContain('href="/fr/payment?order=o1"');
  });

  it("says a button did not work, and that a test takes no money", async () => {
    const html = await render({ status: "waiting", payment: { ...payment, test: true }, payUrl: PAY_URL }, true);
    expect(html).toContain(en.payRefused);
    expect(html).toContain(en.payTest);
  });
});
