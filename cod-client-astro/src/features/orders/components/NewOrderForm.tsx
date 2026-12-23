import { useEffect, useRef, useState } from "react";
import {
  canScope,
  useIdentity,
} from "@/features/auth/components/RequireAuth";
import { useLocale, useT } from "@/i18n/react";
import { listOf } from "@/features/apps/order-protection/words";
import { notify } from "@/lib/notify";
import {
  createOrder,
  getAbandonedOrder,
  productsByIds,
  quoteDelivery,
  type DeliveryQuote,
  type LinesStockChange,
  listCustomers,
} from "@/features/orders/api";
import { listWilayas, listCommunes } from "@/features/geography/api";
import { checkoutProductIds, draftFromCheckout, withStock, type CheckoutDraft, type LineItem } from "@/features/orders/order-lines";
import type {
  AbandonedOrder,
  Commune,
  Customer,
  Wilaya,
} from "@/features/orders/types";
import { Alert, FormPage } from "@/components/ui";
import { NewOrderCustomerCard } from "@/features/orders/components/NewOrderCustomerCard";
import { NewOrderDeliveryCard } from "@/features/orders/components/NewOrderDeliveryCard";
import { NewOrderProductsCard } from "@/features/orders/components/NewOrderProductsCard";
import { NewOrderSummaryCard } from "@/features/orders/components/NewOrderSummaryCard";

/** An abandoned checkout this order is made from (`/orders/new?checkout=<id>`), and what of it could be filled in. */
interface FromCheckout extends CheckoutDraft {
  checkout: AbandonedOrder;
}

async function readCheckout(): Promise<FromCheckout | null> {
  const id = new URLSearchParams(window.location.search).get("checkout");
  if (!id) return null;
  const checkout = await getAbandonedOrder(id);
  return { checkout, ...draftFromCheckout(checkout, await productsByIds(checkoutProductIds(checkout))) };
}

/** The order an abandoned checkout already became, when that is why it was refused. */
const orderedAs = (cause: unknown) => {
  const { code, context } = (cause ?? {}) as { code?: string; context?: { orderId?: string; orderNumber?: string } };
  return code === "CHECKOUT_ALREADY_ORDERED" ? { id: context?.orderId ?? null, orderNumber: context?.orderNumber ?? null } : null;
};

/** What the stock could not cover, when that is why the order was refused. */
const shortfallsOf = (cause: unknown) => {
  const { code, context } = (cause ?? {}) as { code?: string; context?: { shortfalls?: LinesStockChange[] } };
  return code === "INSUFFICIENT_STOCK" ? (context?.shortfalls ?? []) : null;
};

export function NewOrderForm() {
  const t = useT("orders");
  const common = useT("common");
  const auth = useT("auth");
  const locale = useLocale();
  const identity = useIdentity();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [communes, setCommunes] = useState<Commune[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [wilayaId, setWilayaId] = useState("");
  const [communeId, setCommuneId] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryType, setDeliveryType] = useState<"home" | "stop_desk">("home");
  const [deliveryFee, setDeliveryFee] = useState(0);
  /** The store's fee for these lines there; null until there is something to quote. */
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  /** The merchant typed a fee: the order charges it as typed. */
  const [feeTyped, setFeeTyped] = useState(false);
  const quoteRequest = useRef(0);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineItem[]>([]);
  const [from, setFrom] = useState<FromCheckout | null>(null);
  const [already, setAlready] = useState<{ id: string | null; orderNumber: string | null } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pendingCommuneId = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      listCustomers(),
      readCheckout(),
      listWilayas(),
    ])
      .then(([customerRows, checkoutRead, wilayaRows]) => {
        if (!alive) return;
        setCustomers(
          customerRows.status === "fulfilled" ? customerRows.value : [],
        );
        if (checkoutRead.status === "fulfilled" && checkoutRead.value) fillFrom(checkoutRead.value);
        setWilayas(wilayaRows.status === "fulfilled" ? wilayaRows.value : []);
        const failure = [customerRows, checkoutRead, wilayaRows].find(
          (result) => result.status === "rejected",
        );
        if (failure?.status === "rejected") {
          setMessage(
            failure.reason instanceof Error
              ? failure.reason.message
              : String(failure.reason),
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!customerSearch.trim()) return;
    const timer = window.setTimeout(() => {
      void listCustomers(customerSearch.trim())
        .then(setCustomers)
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [customerSearch]);

  useEffect(() => {
    if (!wilayaId) {
      setCommunes([]);
      setCommuneId("");
      return;
    }
    setCommuneId("");
    void listCommunes(Number(wilayaId))
      .then((rows) => {
        setCommunes(rows);
        if (
          pendingCommuneId.current &&
          rows.some((commune) => commune.id === pendingCommuneId.current)
        ) {
          setCommuneId(pendingCommuneId.current);
        }
        pendingCommuneId.current = null;
      })
      .catch(() => setCommunes([]));
  }, [wilayaId]);

  const subtotal = lines.reduce((total, line) => total + line.lineTotal, 0);

  // The store's fee for these lines there, decided on the server as its
  // checkout decides it; a fee the merchant typed is never overwritten.
  useEffect(() => {
    const ticket = ++quoteRequest.current;
    if (!wilayaId || lines.length === 0) {
      setQuote(null);
      return;
    }
    const timer = window.setTimeout(() => {
      quoteDelivery({
        lines: lines.map((line) => ({ productId: line.productId, variantId: line.variantId ?? null, quantity: line.quantity })),
        subtotal,
        wilayaId: Number(wilayaId),
        communeId: communeId || null,
        deliveryType,
      })
        .then((next) => {
          if (ticket !== quoteRequest.current) return;
          setQuote(next);
          if (!feeTyped) setDeliveryFee(next.available ? next.fee : 0);
        })
        .catch(() => ticket === quoteRequest.current && setQuote(null));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [lines, wilayaId, communeId, deliveryType]);

  function typeFee(fee: number) {
    setFeeTyped(true);
    setDeliveryFee(fee);
  }

  function restoreStoreFee() {
    setFeeTyped(false);
    setDeliveryFee(quote?.available ? quote.fee : 0);
  }

  const total = subtotal + deliveryFee;

  /** Fills the form from the checkout the order is made from: the shopper, the place, and what is still sold. */
  function fillFrom(read: FromCheckout) {
    const { checkout } = read;
    if (checkout.convertedOrderId) return setAlready({ id: checkout.convertedOrderId, orderNumber: checkout.convertedOrderNumber });
    setFrom(read);
    setCustomerName(checkout.customerName);
    setPhone(checkout.phone);
    setLines(read.lines);
    if (checkout.deliveryType) setDeliveryType(checkout.deliveryType);
    pendingCommuneId.current = checkout.communeId;
    setWilayaId(checkout.wilayaId ? String(checkout.wilayaId) : "");
  }

  function selectCustomer(customer: Customer) {
    setCustomerId(customer.id);
    setCustomerName(customer.name);
    setPhone(customer.phone);
    setAddress(customer.address ?? "");
    setCommuneId(customer.communeId ?? "");
    pendingCommuneId.current = customer.communeId ?? null;
    setWilayaId(customer.wilayaId ? String(customer.wilayaId) : "");
    setCustomerSearch(customer.name);
    if (
      customer.wilayaId &&
      String(customer.wilayaId) === wilayaId &&
      customer.communeId
    ) {
      void listCommunes(customer.wilayaId)
        .then((rows) => {
          setCommunes(rows);
          if (rows.some((commune) => commune.id === customer.communeId)) {
            setCommuneId(customer.communeId ?? "");
          }
        })
        .catch(() => setCommunes([]));
    }
  }

  function clearCustomer() {
    setCustomerId("");
    setCustomerSearch("");
    setCustomerName("");
    setPhone("");
    setCustomerEmail("");
    setWilayaId("");
    setCommuneId("");
    setCommunes([]);
    setAddress("");
    pendingCommuneId.current = null;
  }

  async function save() {
    const nextErrors: Record<string, string> = {};
    if (!customerName.trim())
      nextErrors.customerName = t("form.error_customer_name");
    if (!/^0[5-7]\d{8}$/.test(phone.trim()))
      nextErrors.phone = t("form.error_invalid_phone");
    if (!wilayaId) nextErrors.wilayaId = t("form.error_wilaya");
    if (!communeId) nextErrors.communeId = t("form.error_commune");
    if (deliveryType === "home" && !address.trim())
      nextErrors.address = t("form.error_address");
    if (lines.length === 0) nextErrors.products = t("form.error_no_products");
    if (quote && !quote.available && !feeTyped)
      nextErrors.deliveryFee = t("form.error_delivery_unserved");
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    setMessage(null);
    let created: { id: string };
    try {
      created = await createOrder({
        customerId: customerId || crypto.randomUUID(),
        customerName: customerName.trim(),
        phone: phone.trim(),
        // Empty box means "no email", never an empty string in the column.
        customerEmail: customerEmail.trim() || undefined,
        wilayaId: Number(wilayaId),
        communeId,
        address: address.trim() || undefined,
        price: subtotal,
        notes: notes.trim() || undefined,
        // Entered by the merchant: an offline order. Without a typed fee the
        // server charges the store's, as quoted, and records its offer.
        orderType: "offline",
        deliveryType,
        ...(feeTyped ? { deliveryFee } : {}),
        products: lines.map(({ id: _id, stock: _stock, ...line }) => line),
        ...(from ? { abandonedOrderId: from.checkout.id } : {}),
      });
    } catch (cause) {
      const order = orderedAs(cause);
      if (order) return setAlready(order);
      const shortfalls = shortfallsOf(cause);
      if (shortfalls) {
        setLines((current) => withStock(current, shortfalls));
        setErrors({ products: t("form.error_not_enough_stock") });
      } else setMessage(cause instanceof Error ? cause.message : String(cause));
      notify.error(shortfalls ? t("form.error_not_enough_stock") : common("feedback.action_failed"));
      setBusy(false);
      return;
    }
    notify.flashSuccess(t("form.success_add"));
    window.location.assign(from ? `/orders/${created.id}` : "/orders");
  }

  if (!canScope(identity, "orders:create")) {
    return (
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    );
  }

  if (already)
    return (
      <Alert role="alert" tone="info">
        <div>
          <p className="font-semibold">{t("abandoned.already_ordered")}</p>
          <p className="mt-1 text-sm">
            {already.id && already.orderNumber ? (
              <a href={`/orders/${already.id}`} className="font-medium underline underline-offset-4">
                {t("abandoned.recovered_order", { number: already.orderNumber })}
              </a>
            ) : (
              <a href="/orders/abandoned?view=recovered" className="font-medium underline underline-offset-4">
                {t("abandoned.view.recovered")}
              </a>
            )}
          </p>
        </div>
      </Alert>
    );

  if (loading)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <div className="h-24 shimmer rounded-xl" />
        <div className="h-72 shimmer rounded-xl" />
      </div>
    );

  return (
    <FormPage
      title={t("form.title_add")}
      backHref={from ? "/orders/abandoned" : "/orders"}
      error={message}
      onSave={() => void save()}
      saving={busy}
      saveLabel={t("form.form_save_create")}
      aside={
        <div className="space-y-4 lg:sticky lg:top-5">
          <NewOrderSummaryCard subtotal={subtotal} deliveryFee={deliveryFee} total={total} locale={locale} />
        </div>
      }
    >
          {from && (
            <Alert tone={from.unavailable.length > 0 ? "warning" : "info"}>
              <div className="space-y-1">
                <p className="font-semibold">{t("abandoned.from_checkout", { name: from.checkout.customerName })}</p>
                {from.unavailable.length > 0 && <p>{t("abandoned.unavailable", { products: listOf(from.unavailable, locale) })}</p>}
                {from.quantityUnknown && <p>{t("abandoned.check_quantity")}</p>}
                {from.checkout.note && <p className="whitespace-pre-wrap">{t("abandoned.note_was", { note: from.checkout.note })}</p>}
              </div>
            </Alert>
          )}
          <NewOrderProductsCard lines={lines} setLines={setLines} error={errors.products} locale={locale} />
          <NewOrderCustomerCard
            customerSearch={customerSearch}
            setCustomerSearch={setCustomerSearch}
            customerId={customerId}
            setCustomerId={setCustomerId}
            customerName={customerName}
            setCustomerName={setCustomerName}
            phone={phone}
            setPhone={setPhone}
            customerEmail={customerEmail}
            setCustomerEmail={setCustomerEmail}
            wilayaId={wilayaId}
            setWilayaId={setWilayaId}
            communeId={communeId}
            setCommuneId={setCommuneId}
            address={address}
            setAddress={setAddress}
            customers={customers}
            wilayas={wilayas}
            communes={communes}
            errors={errors}
            locale={locale}
            onSelectCustomer={selectCustomer}
            onClearCustomer={clearCustomer}
            pendingCommuneIdRef={pendingCommuneId}
          />
          <NewOrderDeliveryCard
            deliveryType={deliveryType}
            setDeliveryType={setDeliveryType}
            deliveryFee={deliveryFee}
            onFeeTyped={typeFee}
            onUseStoreFee={restoreStoreFee}
            feeTyped={feeTyped}
            quote={quote}
            notes={notes}
            setNotes={setNotes}
            errors={errors}
          />
    </FormPage>
  );
}
