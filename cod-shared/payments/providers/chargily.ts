/**
 * Chargily Pay V2 (https://dev.chargily.com/pay-v2): Edahabia and CIB cards.
 * A payment is a Chargily checkout, in whole dinars, that closes by itself
 * after 30 minutes. A checkout read back carries the seller's whole account;
 * only what is named here leaves this file.
 */
import type { FeePayer } from "../model";
import { payerFrom } from "../payer";
import { PaymentProviderError, type PaymentProvider, type PaymentRequest, type ProviderPayment, type ProviderPaymentState } from "../provider";

const HOST = "https://pay.chargily.net";
const TIMEOUT_MS = 15_000;
/** For what a payment does without. */
const SHORT_TIMEOUT_MS = 4_000;

const FEES: Record<FeePayer, string> = { store: "merchant", shopper: "customer", shared: "split" };

const STATES: ReadonlyMap<unknown, ProviderPaymentState> = new Map([
  ["pending", "waiting"],
  ["processing", "waiting"],
  ["paid", "paid"],
  ["failed", "failed"],
  ["canceled", "failed"],
  ["expired", "expired"],
]);

interface Checkout {
  id?: unknown;
  status?: unknown;
  amount?: unknown;
  currency?: unknown;
  livemode?: unknown;
  metadata?: { payment_id?: unknown } | null;
  fees_on_merchant?: unknown;
  fees_on_customer?: unknown;
  checkout_url?: unknown;
  customer_id?: unknown;
}

interface Customer {
  id?: unknown;
  name?: unknown;
  email?: unknown;
  phone?: unknown;
}

/** A secret key as Chargily shows it; a public key is refused by its API. */
export const isChargilySecretKey = (key: string): boolean => /^(test|live)_sk_[A-Za-z0-9]{8,}$/.test(key);
export const isLiveChargilyKey = (key: string): boolean => key.startsWith("live_");

const toMinor = (dinars: unknown): number | null => (typeof dinars === "number" && Number.isFinite(dinars) ? Math.round(dinars * 100) : null);

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g)!, (byte) => Number.parseInt(byte, 16));
}

export function chargily(secretKey: string, send: typeof fetch = (input, init) => fetch(input, init)): PaymentProvider {
  const live = isLiveChargilyKey(secretKey);
  const base = `${HOST}${live ? "" : "/test"}/api/v2`;
  const fail = (problem: PaymentProviderError["problem"], message: string) => new PaymentProviderError("chargily", problem, message);

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown, { settled = [], timeoutMs = TIMEOUT_MS }: { settled?: readonly number[]; timeoutMs?: number } = {}): Promise<T | null> {
    let response: Response;
    let text: string;
    try {
      response = await send(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${secretKey}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (cause) {
      throw fail("unavailable", `Chargily did not answer ${method} ${path}: ${(cause as Error)?.message ?? cause}`);
    }
    if (settled.includes(response.status)) return null;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw fail(response.status === 401 ? "credentials" : "unavailable", `Chargily answered ${response.status} without JSON`);
    }
    if (response.ok) return json as T;
    const said = (json as { message?: unknown })?.message;
    const message = `Chargily answered ${response.status}${typeof said === "string" ? `: ${said}` : ""}`;
    if (response.status === 401) throw fail("credentials", message);
    if (response.status === 404) throw fail("not_found", message);
    throw fail(response.status >= 500 || response.status === 429 ? "unavailable" : "refused", message);
  }

  function readCheckout(checkout: Checkout | null): ProviderPayment {
    const state = STATES.get(checkout?.status);
    const amountMinor = toMinor(checkout?.amount);
    if (!checkout || typeof checkout.id !== "string" || !state || amountMinor === null || typeof checkout.currency !== "string") {
      throw fail("unavailable", `Chargily answered a checkout that cannot be read (status ${String(checkout?.status)})`);
    }
    const paymentId = checkout.metadata?.payment_id;
    return {
      reference: checkout.id,
      state,
      paymentId: typeof paymentId === "string" ? paymentId : null,
      amountMinor,
      currency: checkout.currency.toUpperCase(),
      live: checkout.livemode === true,
      storeFeeMinor: toMinor(checkout.fees_on_merchant),
      shopperFeeMinor: toMinor(checkout.fees_on_customer),
      payerId: typeof checkout.customer_id === "string" ? checkout.customer_id : null,
    };
  }

  /**
   * Its page asks nothing of a customer it is given, and shows no way to add
   * what is missing: one is given only with an email, so that one is always
   * known. Without it, the page asks the shopper.
   */
  async function customerOf({ name, phone, email }: PaymentRequest["customer"]): Promise<string | null> {
    if (!email) return null;
    try {
      const customer = await call<Customer>("POST", "/customers", { name, phone, email }, { timeoutMs: SHORT_TIMEOUT_MS });
      return typeof customer?.id === "string" ? customer.id : null;
    } catch (error) {
      if (error instanceof PaymentProviderError && error.problem === "credentials") throw error;
      return null;
    }
  }

  return {
    key: "chargily",
    live,
    capabilities: { currencies: ["DZD"], accepts: ["Edahabia", "CIB"], minimumMinor: 50_00, feeChoice: true, closes: true },

    async create(request: PaymentRequest) {
      if (request.amountMinor % 100 !== 0) throw fail("refused", "Chargily takes whole dinars");
      const customerId = await customerOf(request.customer);
      const checkout = await call<Checkout>("POST", "/checkouts", {
        amount: request.amountMinor / 100,
        currency: request.currency.toLowerCase(),
        success_url: request.paidUrl,
        failure_url: request.failedUrl,
        ...(request.webhookUrl ? { webhook_endpoint: request.webhookUrl } : {}),
        locale: request.locale,
        description: request.description,
        chargily_pay_fees_allocation: FEES[request.feePayer],
        metadata: { payment_id: request.paymentId },
        ...(customerId ? { customer_id: customerId } : {}),
      });
      const { reference } = readCheckout(checkout);
      if (typeof checkout?.checkout_url !== "string" || !checkout.checkout_url.startsWith("https://")) throw fail("unavailable", "Chargily gave no address to pay at");
      return { reference, payUrl: checkout.checkout_url };
    },

    async read(reference) {
      return readCheckout(await call<Checkout>("GET", `/checkouts/${encodeURIComponent(reference)}`));
    },

    async payer(payerId) {
      return payerFrom((await call<Customer>("GET", `/customers/${encodeURIComponent(payerId)}`, undefined, { timeoutMs: SHORT_TIMEOUT_MS })) ?? {});
    },

    async close(reference) {
      await call("POST", `/checkouts/${encodeURIComponent(reference)}/expire`, undefined, { settled: [400, 403] });
    },

    async readWebhook(rawBody, headers) {
      const signature = fromHex(headers.get("signature")?.trim() ?? "");
      if (!signature) return null;
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      if (!(await crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(rawBody)))) return null;
      try {
        const id = (JSON.parse(rawBody) as { data?: { id?: unknown } } | null)?.data?.id;
        return typeof id === "string" ? { reference: id } : null;
      } catch {
        return null;
      }
    },

    async test() {
      await call("GET", "/balance");
    },
  };
}
