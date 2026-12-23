/**
 * A provider that can do as little as one may: its webhook is not signed,
 * its payments cannot be closed, it offers no fee choice and does not hand
 * our id back. What works with it and with Chargily works with the next one.
 */
import { PaymentProviderError, type PaymentProvider, type ProviderPayment, type ProviderPaymentState } from "../../provider";

export interface FakeProvider extends PaymentProvider {
  payments: Map<string, ProviderPayment>;
  settle(reference: string, state: ProviderPaymentState, change?: Partial<ProviderPayment>): void;
  failNext(problem: PaymentProviderError["problem"]): void;
}

export function fakeProvider(options: { live?: boolean } = {}): FakeProvider {
  const live = options.live ?? false;
  const payments = new Map<string, ProviderPayment>();
  let failure: PaymentProviderError["problem"] | null = null;
  const reached = () => {
    const problem = failure;
    failure = null;
    if (problem) throw new PaymentProviderError("fake", problem, `The fake provider answers ${problem}`);
  };
  const found = (reference: string) => {
    const payment = payments.get(reference);
    if (!payment) throw new PaymentProviderError("fake", "not_found", "No such payment");
    return payment;
  };
  return {
    key: "fake",
    live,
    capabilities: { currencies: ["DZD"], accepts: ["Edahabia", "CIB"], minimumMinor: 100, feeChoice: false, closes: false },
    payments,
    async create(request) {
      reached();
      const reference = crypto.randomUUID();
      payments.set(reference, { reference, state: "waiting", paymentId: null, amountMinor: request.amountMinor, currency: request.currency, live, storeFeeMinor: null, shopperFeeMinor: null, payerId: null });
      return { reference, payUrl: `https://fake.example/pay/${reference}` };
    },
    async read(reference) {
      reached();
      return { ...found(reference) };
    },
    async payer() {
      throw new PaymentProviderError("fake", "not_found", "It knows nobody");
    },
    async close(reference) {
      found(reference);
    },
    async readWebhook(rawBody) {
      try {
        const { reference } = JSON.parse(rawBody) as { reference?: unknown };
        return typeof reference === "string" ? { reference } : null;
      } catch {
        return null;
      }
    },
    async test() {
      reached();
    },
    settle(reference, state, change = {}) {
      payments.set(reference, { ...found(reference), state, ...change });
    },
    failNext(problem) {
      failure = problem;
    },
  };
}
