import { useState, type Dispatch, type SetStateAction } from "react";
import { Package, Plus, Trash2 } from "lucide-react";
import { Button, Card, Field, Input, RecordPicker, Select } from "@/components/ui";
import { searchProducts } from "@/features/orders/api";
import { formatMoney } from "@/features/orders/model";
import { activeVariants, addLine, isShort, lineOf, stockOf, variantName, withQuantity, type LineItem } from "@/features/orders/order-lines";
import { LineQuantity } from "@/features/orders/components/LineQuantity";
import type { Product } from "@/features/orders/types";
import { useT } from "@/i18n/react";
import type { Locale } from "@/i18n/config";

/** What is ordered: any active product found by its name or SKU, its variant and how many; each line's quantity can change until the order is made. */
export function NewOrderProductsCard({ lines, setLines, error, locale }: { lines: LineItem[]; setLines: Dispatch<SetStateAction<LineItem[]>>; error?: string; locale: Locale }) {
  const t = useT("orders");
  const [product, setProduct] = useState<Product | null>(null);
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const money = (amount: number) => formatMoney(amount, locale);
  const variants = product ? activeVariants(product) : [];
  const variant = variants.find((one) => one.id === variantId) ?? null;
  const ready = product !== null && (variants.length === 0 || variant !== null);

  function choose(next: Product | null) {
    setProduct(next);
    setVariantId("");
  }

  function add() {
    if (!product || !ready) return;
    setLines((current) => addLine(current, lineOf(product, variant, quantity)));
    choose(null);
    setQuantity(1);
  }

  const stock = ready ? stockOf(product, variant) : null;
  const taken = lines.find((line) => line.productId === product?.id && line.variantId === variant?.id)?.quantity ?? 0;
  const remaining = stock === null ? 0 : stock - taken - quantity;

  return (
    <Card title={t("form.products_section")}>
      <div className="space-y-4">
        <Field label={t("form.select_product")} as="div">
          <RecordPicker
            value={product}
            onChange={choose}
            search={searchProducts}
            option={({ id, name, price }) => ({ id, label: name, detail: money(price) })}
            placeholder={t("lines_edit.search_product")}
            emptyLabel={t("lines_edit.no_product_found")}
            aria-label={t("form.select_product")}
          />
        </Field>
        {variants.length > 0 && (
          <Field label={t("form.select_variation")}>
            <Select value={variantId} onChange={(event) => setVariantId(event.currentTarget.value)}>
              <option value="">{t("form.select_variation")}</option>
              {variants.map((one) => (
                <option key={one.id} value={one.id}>
                  {variantName(one)} · {money(one.price)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex items-end gap-3">
          <Field label={t("form.quantity_label")} className="max-w-32">
            <Input type="number" min="1" value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.floor(Number(event.currentTarget.value)) || 1))} />
          </Field>
          <Button type="button" variant="secondary" className="shrink-0 whitespace-nowrap" onClick={add} disabled={!ready}>
            <Plus size={16} aria-hidden="true" />
            {t("form.add_product")}
          </Button>
        </div>
        {stock !== null && (
          <div
            className={`flex flex-wrap gap-x-3 rounded-md border p-3 text-xs font-medium ${
              remaining < 0 ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-border bg-muted/40 text-muted-foreground"
            }`}
          >
            <span>
              {t("form.current_stock")}: {stock}
            </span>
            <span>
              {t("form.remaining_stock")}: <bdi dir="ltr">{remaining}</bdi>
            </span>
            {remaining < 0 && <span className="font-semibold">{t("form.insufficient_stock")}</span>}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}
        {lines.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {lines.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                <Package size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-semibold">{line.productName}</p>
                  <p className="text-xs text-muted-foreground">{[line.variantLabel, money(line.pricePerUnit)].filter(Boolean).join(" · ")}</p>
                  {isShort(line) && <p className="mt-0.5 text-xs font-medium text-destructive">{t("lines_edit.short", { available: line.stock ?? 0 })}</p>}
                </div>
                <LineQuantity quantity={line.quantity} product={line.productName} onChange={(next) => setLines((current) => current.map((one) => (one.id === line.id ? withQuantity(one, next) : one)))} />
                <span className="ms-auto min-w-20 text-end text-sm font-semibold tabular-nums">{money(line.lineTotal)}</span>
                <button
                  type="button"
                  aria-label={t("lines_edit.remove", { product: line.productName })}
                  onClick={() => setLines((current) => current.filter((one) => one.id !== line.id))}
                  className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
