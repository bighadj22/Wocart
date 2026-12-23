/** Chargily Pay V2 as its test mode answered on 2026-12-23, for tests: a `fetch` over checkouts kept in memory. */
export interface FakeChargily {
  fetch: typeof fetch;
  secretKey: string;
  /** Every checkout made, by id. */
  checkouts: Map<string, Record<string, unknown>>;
  /** The customers it knows, by id. */
  customers: Map<string, Record<string, unknown>>;
  /** What the shopper types on its page, when it asks. */
  types(reference: string, typed: { name?: string | null; email?: string | null; phone?: string | null }): void;
  /** The shopper pays, is refused, or walks away until it expires. */
  settle(reference: string, status: "paid" | "failed" | "canceled" | "expired" | "processing"): void;
  /** The webhook Chargily sends about a checkout. */
  webhook(reference: string): Promise<{ body: string; headers: Headers }>;
  /** The next request fails: with a status, or `drop` for no answer at all. With `path`, the next one to it. */
  failNext(how: number | "drop" | "html", path?: string): void;
}

export async function signChargily(body: string, secretKey: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function fakeChargily(secretKey = "test_sk_fakefakefakefake"): FakeChargily {
  const checkouts = new Map<string, Record<string, unknown>>();
  const customers = new Map<string, Record<string, unknown>>();
  const live = secretKey.startsWith("live_");
  const base = `https://pay.chargily.net${live ? "" : "/test"}/api/v2`;
  let failure: { how: number | "drop" | "html"; path: string } | null = null;
  const addCustomer = ({ name = null, email = null, phone = null }: Record<string, unknown>) => {
    const id = `02${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    customers.set(id, { livemode: live, id, entity: "customer", name, email, phone, address: { country: "dz" }, metadata: [] });
    return customers.get(id)!;
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const invalid = (field: string, message: string) => json(422, { message, errors: { [field]: [message] } });

  const answer = (request: Request, body: Record<string, unknown> | null): Response => {
    if (request.headers.get("Authorization") !== `Bearer ${secretKey}` || !request.url.startsWith(`${base}/`)) return json(401, { message: "Unauthenticated." });
    const path = request.url.slice(base.length);
    if (request.method === "GET" && path === "/balance") return json(200, { entity: "balance", livemode: live, wallets: [{ currency: "dzd", balance: 4000 }] });
    if (request.method === "POST" && path === "/customers") {
      if (typeof body?.name !== "string" || !body.name) return invalid("name", "The name field is required.");
      return json(200, addCustomer(body));
    }
    if (path.startsWith("/customers/")) {
      const customer = customers.get(path.slice("/customers/".length));
      return customer ? json(200, customer) : json(404, { message: "Customer not found." });
    }
    if (request.method === "POST" && path === "/checkouts") {
      if (!body?.success_url) return invalid("success_url", "The success url field is required.");
      if (typeof body.amount !== "number" || body.amount < 50) return invalid("amount", "The amount must be greater than or equal to 50.");
      if (body.currency !== "dzd") return invalid("currency", "Invalid currency, it must be: dzd.");
      if (!["ar", "en", "fr"].includes(String(body.locale ?? "ar"))) return invalid("locale", "Invalid locale, it must be: ar, en or fr.");
      if (!["merchant", "customer", "split"].includes(String(body.chargily_pay_fees_allocation ?? "merchant"))) return invalid("chargily_pay_fees_allocation", "Invalid value, it must be: 'customer', 'merchant' or 'split'.");
      const id = `01${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
      const checkout = { livemode: live, id, entity: "checkout", fees: 0, fees_on_merchant: 0, fees_on_customer: 0, status: "pending", customer_id: null, ...body, account: { name: "Seller", support_phone: "0550000000" }, checkout_url: `https://pay.chargily.dz${live ? "" : "/test"}/checkouts/${id}/pay` };
      checkouts.set(id, checkout);
      return json(200, checkout);
    }
    const [, id, expire] = /^\/checkouts\/([^/]+)(\/expire)?$/.exec(path) ?? [];
    const checkout = id ? checkouts.get(id) : undefined;
    if (!checkout) return json(404, { message: "Checkout not found.", errors: { Checkout: [`No Checkout can be found with the ID: ${id}`] } });
    if (!expire) return json(200, checkout);
    if (checkout.status === "expired") return json(400, { error: "Checkout's status is already 'expired'." });
    if (checkout.status !== "pending") return json(403, { error: "Checkout's status is not 'pending'." });
    checkout.status = "expired";
    return json(200, checkout);
  };

  return {
    secretKey,
    checkouts,
    customers,
    types(reference, typed) {
      const checkout = checkouts.get(reference)!;
      if (checkout.customer_id === null) checkout.customer_id = addCustomer(typed).id;
    },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const how = failure && request.url.slice(base.length).startsWith(failure.path) ? failure.how : null;
      if (how !== null) failure = null;
      if (how === "drop") throw new TypeError("fetch failed");
      if (how === "html") return new Response("<html>busy</html>", { status: 200 });
      if (how !== null) return json(how, { message: "Server Error" });
      const text = await request.text();
      return answer(request, text ? (JSON.parse(text) as Record<string, unknown>) : null);
    }) as typeof fetch,
    settle(reference, status) {
      checkouts.get(reference)!.status = status;
    },
    async webhook(reference) {
      const data = checkouts.get(reference)!;
      const body = JSON.stringify({ id: crypto.randomUUID(), entity: "event", livemode: live, type: `checkout.${String(data.status)}`, data });
      return { body, headers: new Headers({ signature: await signChargily(body, secretKey) }) };
    },
    failNext(how, path = "") {
      failure = { how, path };
    },
  };
}
