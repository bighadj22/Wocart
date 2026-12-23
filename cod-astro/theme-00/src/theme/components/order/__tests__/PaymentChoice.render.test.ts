// @vitest-environment node
/// <reference types="vitest/globals" />
/**
 * How the order is paid. A store that offers no way to pay online shows and
 * sends nothing about it; one that does starts on cash, and names the cards.
 */
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { OnlinePaymentMethod } from "@wocart/storefront";
import { describe, expect, it } from "vitest";
import PaymentChoice from "@/theme/components/order/PaymentChoice.astro";
import { TEST_CONFIG, testLocals } from "@/theme/__tests__/support/locals";
import { en } from "@/theme/content/en";

const chargily: OnlinePaymentMethod = { method: "chargily", name: "Chargily", accepts: ["Edahabia", "CIB"], feePayer: "store", minimum: 50, test: false };

async function render(payments: OnlinePaymentMethod[] | undefined, fieldErrors: Record<string, string[]> = {}) {
  const container = await AstroContainer.create();
  return container.renderToString(PaymentChoice, { props: { content: en, fieldErrors }, locals: testLocals({ config: { ...TEST_CONFIG, payments } }) });
}

describe("the way to pay", () => {
  it("is not asked by a store that offers only cash, or whose platform is older", async () => {
    for (const payments of [[], undefined]) expect(await render(payments)).not.toMatch(/<(input|fieldset|legend)/);
  });

  it("starts on cash on delivery, with each way to pay online beside it", async () => {
    const html = await render([chargily]);
    expect([...html.matchAll(/<input type="radio" name="paymentMethod" value="(\w+)"( checked)?/g)].map((m) => [m[1], Boolean(m[2])])).toEqual([["cod", true], ["chargily", false]]);
    expect(html).toContain("Edahabia");
    expect(html).toContain("CIB");
    expect(html).toContain("on Chargily’s secure page");
    expect(html).not.toContain(en.payTest);
  });

  it("says who pays the fee only when the shopper does", async () => {
    expect(await render([chargily])).not.toMatch(/adds (its|part of its) fee/);
    expect(await render([{ ...chargily, feePayer: "shopper" }])).toContain("Chargily adds its fee");
    expect(await render([{ ...chargily, feePayer: "shared" }])).toContain("Chargily adds part of its fee");
  });

  it("says a test key takes no money, and why a choice was refused", async () => {
    const html = await render([{ ...chargily, test: true }], { paymentMethod: ["Not this one"] });
    expect(html).toContain(en.payTest);
    expect(html).toMatch(/aria-describedby="f-payment-error"/);
    expect(html).toContain("Not this one");
  });
});
