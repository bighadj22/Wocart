import { useEffect, useMemo, useRef, useState } from "react";
import { Gift, Package, Plus, Trash2 } from "lucide-react";
import { Alert, Button, Dialog, Field, Input, SearchPicker, Select, type PickerOption } from "@/components/ui";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { editOrderLines, productsByIds, quoteOrderLines, searchProducts, type LineEditRequest, type LinesQuote } from "@/features/orders/api";
import { formatMoney } from "@/features/orders/model";
import { addToDraft, draftOf, linesEditError, linesRequest, removeFromDraft, setQuantity, swapVariant, type DraftLine } from "@/features/orders/line-draft";
import { LineQuantity } from "@/features/orders/components/LineQuantity";
import type { OrderDetail, Product } from "@/features/orders/types";
import type { Locale } from "@/i18n/config";

const variantName = (variations: Record<string, string>) => Object.values(variations).join(" / ");

/**
 * Change what the customer ordered before the order is handed off: swap a
 * size or colour, change a quantity, remove a product, add one. Every price,
 * total and stock check is the server's quote of exactly these lines; saving
 * applies only while the order is as shown and still costs the total shown.
 */
export function EditOrderLinesDialog({
  order,
  locale,
  onClose,
  onChanged,
}: {
  order: OrderDetail;
  locale: Locale;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const t = useT("orders");
  const common = useT("common");
  const [draft, setDraft] = useState<DraftLine[]>(() => draftOf(order.products));
  const [fee, setFee] = useState(String(order.deliveryFee));
  const [catalog, setCatalog] = useState<ReadonlyMap<string, Product>>(new Map());
  const [quoted, setQuoted] = useState<{ quote: LinesQuote; request: LineEditRequest[]; fee: number } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ product: PickerOption | null; variantId: string; quantity: number }>({ product: null, variantId: "", quantity: 1 });
  const ticket = useRef(0);
  const nextKey = useRef(0);

  const remember = (found: readonly Product[]) =>
    setCatalog((current) => {
      const next = new Map(current);
      for (const product of found) next.set(product.id, product);
      return next;
    });

  useEffect(() => {
    const ids = order.products.flatMap((line) => (line.productId && !line.reward ? [line.productId] : []));
    if (ids.length > 0) void productsByIds(ids).then(remember);
  }, [order.id]);

  async function findProducts(query: string): Promise<PickerOption[]> {
    const found = await searchProducts(query);
    remember(found);
    return found.map((product) => ({ id: product.id, label: product.name, detail: money(product.price) }));
  }

  const feeValue = fee.trim() === "" ? NaN : Number(fee);
  const feeValid = Number.isInteger(feeValue) && feeValue >= 0;
  const feeChanged = feeValid && feeValue !== order.deliveryFee;
  const request = useMemo(() => linesRequest(draft), [draft]);

  useEffect(() => {
    const mine = ++ticket.current;
    if (draft.length === 0 || !feeValid) {
      setQuoted(null);
      setQuoting(false);
      setQuoteError(draft.length === 0 ? t("lines_edit.error_no_lines") : null);
      return;
    }
    setQuoting(true);
    const timer = setTimeout(() => {
      quoteOrderLines(order.id, { lines: request, deliveryFee: feeValue })
        .then((next) => {
          if (mine !== ticket.current) return;
          setQuoted({ quote: next, request, fee: feeValue });
          setQuoteError(null);
        })
        .catch((cause) => {
          if (mine !== ticket.current) return;
          setQuoted(null);
          setQuoteError(linesEditError(cause, t));
        })
        .finally(() => mine === ticket.current && setQuoting(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [request, feeValue, feeValid]);

  const quote = quoted && quoted.request === request && quoted.fee === feeValue ? quoted.quote : null;
  const lastQuote = quoted?.quote ?? null;
  const productOf = (id: string | null) => (id ? catalog.get(id) : undefined);
  const addingProduct = productOf(adding.product?.id ?? null);
  const addingVariants = addingProduct?.variants.filter((variant) => variant.active) ?? [];
  const canAdd = !!addingProduct && (addingVariants.length === 0 || addingVariants.some((variant) => variant.id === adding.variantId)) && adding.quantity >= 1;
  const storeFee = quote?.deliveryQuote?.available ? quote.deliveryQuote.fee : null;
  const shortOf = (line: DraftLine) => quote?.shortfalls.find((short) => short.productId === line.productId && short.variantId === line.variantId);
  const canSave = !!quote && !quoting && !busy && (quote.changed || feeChanged) && quote.shortfalls.length === 0;

  function add() {
    if (!addingProduct) return;
    const variant = addingVariants.find((entry) => entry.id === adding.variantId) ?? null;
    setDraft((current) =>
      addToDraft(
        current,
        { productId: addingProduct.id, variantId: variant?.id ?? null, quantity: adding.quantity, productName: addingProduct.name, variantLabel: variant ? variantName(variant.variations) : null },
        `new-${nextKey.current++}`,
      ),
    );
    setAdding({ product: null, variantId: "", quantity: 1 });
  }

  async function save() {
    if (!quote) return;
    setBusy(true);
    try {
      await editOrderLines(order.id, { lines: request, ...(feeChanged ? { deliveryFee: feeValue } : {}), seen: { updatedAt: order.updatedAt, total: quote.total } });
    } catch (cause) {
      setQuoteError(linesEditError(cause, t));
      notify.error(t("lines_edit.error"));
      setBusy(false);
      return;
    }
    notify.success(t("lines_edit.saved"));
    try {
      await onChanged();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const money = (amount: number) => formatMoney(amount, locale);

  return (
    <Dialog
      title={t("lines_edit.title")}
      description={t("lines_edit.description")}
      onClose={onClose}
      placement="end"
      footer={
        <div className="flex gap-3">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
            {common("cancel")}
          </Button>
          <Button type="button" className="flex-1" onClick={() => void save()} disabled={!canSave}>
            {busy ? t("form.saving") : t("lines_edit.save")}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <ul className="divide-y divide-border rounded-md border border-border">
          {draft.map((line, index) => {
            const product = productOf(line.productId);
            const variants = product?.variants.filter((variant) => variant.active || variant.id === line.variantId) ?? [];
            const priced = quote?.lines[index];
            const sold = order.products.find((entry) => entry.id === line.lineId);
            const short = shortOf(line);
            return (
              <li key={line.key} className="space-y-2 p-3">
                <div className="flex items-start gap-3">
                  {line.reward ? <Gift size={16} className="mt-0.5 text-success" aria-hidden="true" /> : <Package size={16} className="mt-0.5 text-muted-foreground" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{line.productName}</p>
                    {line.reward && <p className="text-xs font-medium text-success">{t("lines_edit.gift")}</p>}
                    {line.lineId === null && <p className="text-xs font-medium text-link">{t("lines_edit.added")}</p>}
                    {(line.locked || variants.length === 0) && line.variantLabel && <p className="text-xs text-muted-foreground">{line.variantLabel}</p>}
                  </div>
                  <div className="text-end text-sm tabular-nums">
                    {priced ? (
                      <>
                        <span className={priced.reward ? "text-success" : "font-semibold"}>{priced.reward ? t("form.free") : money(priced.lineTotal)}</span>
                        {sold && priced.change === "changed" && sold.lineTotal !== priced.lineTotal && <bdi className="block text-xs text-muted-foreground line-through">{money(sold.lineTotal)}</bdi>}
                        {priced.offerName && !priced.reward && <span className="block text-xs text-success">{priced.offerName}</span>}
                      </>
                    ) : (
                      <span className="text-muted-foreground">…</span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={t("lines_edit.remove", { product: line.productName })}
                    onClick={() => setDraft((current) => removeFromDraft(current, line.key))}
                    className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {!line.locked && (
                  <div className="flex items-center gap-2 ps-7">
                    {variants.length > 0 && (
                      <Select
                        aria-label={t("lines_edit.variant")}
                        value={line.variantId ?? ""}
                        className="h-8 min-w-0 flex-1"
                        onChange={(event) => {
                          const variant = variants.find((entry) => entry.id === event.currentTarget.value);
                          if (variant) setDraft((current) => swapVariant(current, line.key, variant.id, variantName(variant.variations)));
                        }}
                      >
                        {line.variantId === null && <option value="">{t("form.select_variation")}</option>}
                        {variants.map((variant) => (
                          <option key={variant.id} value={variant.id} disabled={!variant.active}>
                            {variantName(variant.variations)} · {money(variant.price)}
                          </option>
                        ))}
                      </Select>
                    )}
                    <LineQuantity className="ms-auto" quantity={line.quantity} product={line.productName} onChange={(quantity) => setDraft((current) => setQuantity(current, line.key, quantity))} />
                  </div>
                )}
                {line.locked && !line.reward && <p className="ps-7 text-xs text-muted-foreground">{t("lines_edit.removed_product")}</p>}
                {short && <p className="ps-7 text-xs font-semibold text-destructive">{t("lines_edit.short", { available: short.available })}</p>}
              </li>
            );
          })}
        </ul>

        {lastQuote && lastQuote.removed.length > 0 && (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-semibold">{t("lines_edit.removed_title")}</p>
            {lastQuote.removed.map((line) => (
              <p key={line.id} className="line-through">
                {line.quantity} × {line.productName}
                {line.variantLabel ? ` · ${line.variantLabel}` : ""}
              </p>
            ))}
          </div>
        )}

        <section className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-sm font-semibold">{t("lines_edit.add_title")}</h3>
          <Field label={t("form.select_product")} as="div">
            <SearchPicker
              key={nextKey.current}
              value={adding.product}
              onChange={(product) => setAdding({ product, variantId: "", quantity: adding.quantity })}
              search={findProducts}
              placeholder={t("lines_edit.search_product")}
              emptyLabel={t("lines_edit.no_product_found")}
              aria-label={t("form.select_product")}
            />
          </Field>
          {addingVariants.length > 0 && (
            <Field label={t("form.select_variation")}>
              <Select value={adding.variantId} onChange={(event) => setAdding({ ...adding, variantId: event.currentTarget.value })}>
                <option value="">{t("form.select_variation")}</option>
                {addingVariants.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variantName(variant.variations)} · {money(variant.price)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex items-end gap-3">
            <Field label={t("form.quantity_label")} className="max-w-28">
              <Input type="number" min="1" value={adding.quantity} onChange={(event) => setAdding({ ...adding, quantity: Math.max(1, Math.floor(Number(event.currentTarget.value)) || 1) })} />
            </Field>
            <Button type="button" variant="secondary" className="shrink-0" onClick={add} disabled={!canAdd}>
              <Plus size={16} aria-hidden="true" />
              {t("form.add_product")}
            </Button>
          </div>
        </section>

        <section className="space-y-2">
          <Field label={t("lines_edit.delivery_fee")} error={feeValid ? undefined : t("lines_edit.error_fee")}>
            <Input type="number" min="0" inputMode="numeric" value={fee} onChange={(event) => setFee(event.currentTarget.value)} />
          </Field>
          {storeFee !== null && storeFee !== feeValue && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{t("lines_edit.store_fee", { amount: money(storeFee) })}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setFee(String(storeFee))}>
                {t("lines_edit.use_store_fee")}
              </Button>
            </p>
          )}
        </section>

        {quoteError && (
          <Alert role="alert" tone="critical">
            {quoteError}
          </Alert>
        )}

        {lastQuote && (
          <dl className={`space-y-2 border-t border-border pt-4 text-sm transition-opacity ${quote ? "" : "opacity-50"}`} aria-busy={!quote}>
            <Total label={t("detail.subtotal")} before={lastQuote.before.price + lastQuote.before.couponDiscount} after={lastQuote.price + lastQuote.couponDiscount} money={money} />
            {(lastQuote.couponDiscount > 0 || lastQuote.before.couponDiscount > 0) && (
              <Total label={t("lines_edit.coupon")} before={-lastQuote.before.couponDiscount} after={-lastQuote.couponDiscount} money={money} />
            )}
            <Total label={t("detail.delivery_fee")} before={lastQuote.before.deliveryFee} after={lastQuote.deliveryFee} money={money} />
            <Total label={t("detail.total_price")} before={lastQuote.before.total} after={lastQuote.total} money={money} strong />
          </dl>
        )}
      </div>
    </Dialog>
  );
}

function Total({ label, before, after, money, strong = false }: { label: string; before: number; after: number; money: (amount: number) => string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "border-t border-border pt-3 font-semibold" : "text-muted-foreground"}`}>
      <dt>{label}</dt>
      <dd className="flex items-baseline gap-2 tabular-nums">
        {before !== after && (
          <bdi className="text-xs font-normal text-muted-foreground line-through">{money(before)}</bdi>
        )}
        <bdi className={before !== after ? "text-foreground" : ""}>{money(after)}</bdi>
      </dd>
    </div>
  );
}
