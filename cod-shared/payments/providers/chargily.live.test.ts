/**
 * Chargily's own test mode, when `CHARGILY_TEST_SECRET` is given: that it
 * still answers as the fake does. It makes checkouts nobody pays and closes them.
 */
import { describe, expect, it } from "vitest";
import { chargily } from "./chargily";

const secretKey = process.env.CHARGILY_TEST_SECRET ?? "";

describe.skipIf(!secretKey.startsWith("test_sk_"))("Chargily's test mode", () => {
  const provider = chargily(secretKey);
  const request = {
    paymentId: "live-test",
    amountMinor: 5_000,
    currency: "DZD",
    locale: "ar",
    description: "Test",
    feePayer: "shared",
    customer: { name: "Test", phone: "0550000000", email: null },
    paidUrl: "https://example.com/payment?id=1",
    failedUrl: "https://example.com/payment?id=1",
    webhookUrl: null,
  } as const;

  it("takes the key, makes a payment, reads it back and closes it once", async () => {
    await provider.test();
    const { reference, payUrl } = await provider.create(request);
    expect(payUrl).toContain("/test/checkouts/");
    expect(await provider.read(reference)).toEqual({ reference, state: "waiting", paymentId: "live-test", amountMinor: 5_000, currency: "DZD", live: false, storeFeeMinor: 0, shopperFeeMinor: 0, payerId: null });
    await provider.close(reference);
    await provider.close(reference);
    expect((await provider.read(reference)).state).toBe("expired");
  }, 30_000);

  it("refuses less than its minimum, an unknown payment and a wrong key", async () => {
    await expect(provider.create({ ...request, amountMinor: provider.capabilities.minimumMinor - 100 })).rejects.toMatchObject({ problem: "refused" });
    await expect(provider.read("01xxxxxxxxxxxxxxxxxxxxxxxx")).rejects.toMatchObject({ problem: "not_found" });
    await expect(chargily("test_sk_wrongwrongwrong").test()).rejects.toMatchObject({ problem: "credentials" });
  }, 30_000);
});
