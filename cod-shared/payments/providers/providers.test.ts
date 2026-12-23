/** What every payment provider must do, run on Chargily's adapter and on the least capable provider there can be; then what is Chargily's own. */
import { describe, expect, it } from "vitest";
import type { PaymentProvider, PaymentRequest, ProviderPaymentState } from "../provider";
import { chargily, isChargilySecretKey } from "./chargily";
import { fakeChargily, signChargily } from "./testing/fake-chargily";
import { fakeProvider } from "./testing/fake-provider";

const request = (change: Partial<PaymentRequest> = {}): PaymentRequest => ({
  paymentId: "pay-1",
  amountMinor: 450_000,
  currency: "DZD",
  locale: "fr",
  description: "Commande A-1",
  feePayer: "store",
  customer: { name: "Amel Kaci", phone: "0551234567", email: null },
  paidUrl: "https://shop.dz/payment?id=pay-1",
  failedUrl: "https://shop.dz/payment?id=pay-1",
  webhookUrl: "https://api.shop.dz/webhooks/payments/x",
  ...change,
});

interface Bench {
  provider: PaymentProvider;
  settle(reference: string, state: Exclude<ProviderPaymentState, "waiting">): void;
  webhook(reference: string): Promise<{ body: string; headers: Headers }>;
  refuseKey(): void;
  goDown(): void;
}

const BENCHES: Record<string, () => Bench> = {
  chargily: () => {
    const server = fakeChargily();
    return { provider: chargily(server.secretKey, server.fetch), settle: server.settle, webhook: server.webhook, refuseKey: () => server.failNext(401), goDown: () => server.failNext("drop") };
  },
  "the least capable provider": () => {
    const provider = fakeProvider();
    return { provider, settle: provider.settle, webhook: async (reference) => ({ body: JSON.stringify({ reference }), headers: new Headers() }), refuseKey: () => provider.failNext("credentials"), goDown: () => provider.failNext("unavailable") };
  },
};

describe.each(Object.entries(BENCHES))("%s", (_name, bench) => {
  it("creates a payment with an address to pay at, and reads it back waiting for the amount asked", async () => {
    const { provider } = bench();
    const { reference, payUrl } = await provider.create(request());
    expect(new URL(payUrl).protocol).toBe("https:");
    const read = await provider.read(reference);
    expect(read).toMatchObject({ reference, state: "waiting", amountMinor: 450_000, currency: "DZD", live: provider.live });
    expect([null, "pay-1"]).toContain(read.paymentId);
  });

  it.each(["paid", "failed", "expired"] as const)("reads a payment %s, also after trying to close it", async (state) => {
    const { provider, settle } = bench();
    const { reference } = await provider.create(request());
    settle(reference, state);
    await provider.close(reference);
    expect((await provider.read(reference)).state).toBe(state);
  });

  it("closes an open payment for good when it says it can", async () => {
    const { provider } = bench();
    const { reference } = await provider.create(request());
    await provider.close(reference);
    expect((await provider.read(reference)).state).toBe(provider.capabilities.closes ? "expired" : "waiting");
  });

  it("knows which payment its webhook is about, and nothing from noise", async () => {
    const { provider, settle, webhook } = bench();
    const { reference } = await provider.create(request());
    settle(reference, "paid");
    const sent = await webhook(reference);
    expect(await provider.readWebhook(sent.body, sent.headers)).toEqual({ reference });
    expect(await provider.readWebhook("not json", sent.headers)).toBeNull();
  });

  it("names a payment it does not know, a refused key and an outage", async () => {
    const { provider, refuseKey, goDown } = bench();
    await expect(provider.read("nothing")).rejects.toMatchObject({ problem: "not_found" });
    refuseKey();
    await expect(provider.test()).rejects.toMatchObject({ problem: "credentials" });
    goDown();
    await expect(provider.create(request())).rejects.toMatchObject({ problem: "unavailable" });
    await expect(provider.test()).resolves.toBeUndefined();
  });
});

describe("Chargily", () => {
  it("is asked for whole dinars, in the shopper's language, with who pays its fee", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    for (const [feePayer, allocation] of [["store", "merchant"], ["shopper", "customer"], ["shared", "split"]] as const) {
      const { reference } = await provider.create(request({ feePayer }));
      expect(server.checkouts.get(reference)).toMatchObject({ amount: 4500, currency: "dzd", locale: "fr", chargily_pay_fees_allocation: allocation, metadata: { payment_id: "pay-1" }, webhook_endpoint: "https://api.shop.dz/webhooks/payments/x" });
    }
    await expect(provider.create(request({ amountMinor: 450_050 }))).rejects.toMatchObject({ problem: "refused" });
    expect(server.checkouts.size).toBe(3);
  });

  it("is given no webhook address when the server has none", async () => {
    const server = fakeChargily();
    const { reference } = await chargily(server.secretKey, server.fetch).create(request({ webhookUrl: null }));
    expect(server.checkouts.get(reference)).not.toHaveProperty("webhook_endpoint");
  });

  it("keeps its seller's account to itself and says who paid the fee", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const { reference } = await provider.create(request());
    Object.assign(server.checkouts.get(reference)!, { fees_on_merchant: 67.5, fees_on_customer: 0 });
    const read = await provider.read(reference);
    expect(read).toEqual({ reference, state: "waiting", paymentId: "pay-1", amountMinor: 450_000, currency: "DZD", live: false, storeFeeMinor: 6750, shopperFeeMinor: 0, payerId: null });
  });

  it("is given the customer when their email is known, so its page asks nothing", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const known = await provider.create(request({ customer: { name: "Amel Kaci", phone: "0551234567", email: "amel@example.com" } }));
    const { payerId } = await provider.read(known.reference);
    expect(server.customers.get(payerId!)).toMatchObject({ name: "Amel Kaci", phone: "0551234567", email: "amel@example.com" });
    const unknown = await provider.create(request());
    expect((await provider.read(unknown.reference)).payerId).toBeNull();
    expect(server.customers.size).toBe(1);
  });

  it("opens the payment all the same when it cannot keep the customer", async () => {
    for (const how of [500, 422, "drop", "html"] as const) {
      const server = fakeChargily();
      server.failNext(how, "/customers");
      const { reference } = await chargily(server.secretKey, server.fetch).create(request({ customer: { name: "Amel", phone: "0551234567", email: "amel@example.com" } }));
      expect(server.checkouts.get(reference)).toMatchObject({ customer_id: null, amount: 4500 });
    }
  });

  it("says who paid, as they typed it on its page", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const { reference } = await provider.create(request());
    server.types(reference, { name: "Karim", email: "Karim@Example.com", phone: "0661 00 00 00" });
    const { payerId } = await provider.read(reference);
    expect(await provider.payer(payerId!)).toEqual({ name: "Karim", email: "karim@example.com", phone: "0661000000" });
    await expect(provider.payer("nobody")).rejects.toMatchObject({ problem: "not_found" });
  });

  it("uses the live address for a live key only", async () => {
    const live = fakeChargily("live_sk_fakefakefakefake");
    expect(chargily(live.secretKey, live.fetch).live).toBe(true);
    await expect(chargily(live.secretKey, live.fetch).test()).resolves.toBeUndefined();
    await expect(chargily("test_sk_otherother", live.fetch).test()).rejects.toMatchObject({ problem: "credentials" });
  });

  it("reads a checkout being processed as still waiting, and a cancelled one as failed", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const { reference } = await provider.create(request());
    server.settle(reference, "processing");
    expect((await provider.read(reference)).state).toBe("waiting");
    server.settle(reference, "canceled");
    expect((await provider.read(reference)).state).toBe("failed");
  });

  it("never takes a state it does not know, or a page that is not JSON, for an answer", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const { reference } = await provider.create(request());
    server.checkouts.get(reference)!.status = "constructor";
    await expect(provider.read(reference)).rejects.toMatchObject({ problem: "unavailable" });
    server.failNext("html");
    await expect(provider.read(reference)).rejects.toMatchObject({ problem: "unavailable" });
    server.failNext(500);
    await expect(provider.read(reference)).rejects.toMatchObject({ problem: "unavailable" });
    server.failNext(422);
    await expect(provider.read(reference)).rejects.toMatchObject({ problem: "refused" });
  });

  it("refuses a webhook with no signature, another key's, or a changed body", async () => {
    const server = fakeChargily();
    const provider = chargily(server.secretKey, server.fetch);
    const { reference } = await provider.create(request());
    const { body, headers } = await server.webhook(reference);
    expect(await provider.readWebhook(body, new Headers())).toBeNull();
    expect(await provider.readWebhook(body, new Headers({ signature: "zz" }))).toBeNull();
    expect(await provider.readWebhook(body, new Headers({ signature: await signChargily(body, "test_sk_someone_else") }))).toBeNull();
    expect(await provider.readWebhook(body.replace("pending", "paid"), headers)).toBeNull();
    expect(await provider.readWebhook(body, headers)).toEqual({ reference });
  });

  it("tells a secret key from a public one", () => {
    expect(isChargilySecretKey("test_sk_abcdefgh1234")).toBe(true);
    expect(isChargilySecretKey("live_sk_abcdefgh1234")).toBe(true);
    for (const key of ["test_pk_abcdefgh1234", "abcdefgh1234", "", "test_sk_", " test_sk_abcdefgh1234"]) expect(isChargilySecretKey(key)).toBe(false);
  });
});
