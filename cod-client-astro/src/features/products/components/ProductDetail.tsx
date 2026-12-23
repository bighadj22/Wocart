import { useEffect, useState } from "react";
import {
  Copy,
  History,
  Layers,
  Package,
  Pencil,
  PiggyBank,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  canScope,
  useIdentity,
} from "@/features/auth/components/RequireAuth";
import { ExtensionPanels } from "@/extensions/panels";
import {
  Button,
  LinkButton,
  Alert,
  PageHeader,
  StatCard, StatGroup,
  Badge,
} from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { useRemoveProduct } from "@/features/products/components/useRemoveProduct";
import { DuplicateProductDialog } from "@/features/products/components/DuplicateProductDialog";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import {
  getProduct,
  listProductGroups,
} from "@/features/products/api";
import {
  formatMoneyValue,
  needsSku,
  productErrorMessage,
} from "@/features/products/model";
import type {
  Product,
  ProductCategory,
  ProductStatus,
} from "@/features/products/types";
import { StockHistoryDrawer } from "@/features/products/components/StockHistoryDrawer";
import { ProductVariantsTableCard } from "@/features/products/components/ProductVariantsTableCard";
import { ProductMobileActionBar } from "@/features/products/components/ProductMobileActionBar";
import { ProductImagesCard } from "@/features/products/components/ProductImagesCard";
import { TranslationsCard } from "@/features/translations/components/TranslationsCard";
import { ProductPicture } from "./ProductPicture";
import { ProductAboutCard, ProductDescriptionCard } from "./ProductAboutCard";
import { listCollections } from "@/features/collections/api";

function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <div className="h-20 shimmer rounded-xl" />
      <div className="h-64 shimmer rounded-xl" />
    </div>
  );
}

function ProductStatusBadge({ status }: { status: ProductStatus }) {
  const t = useT("products");
  if (status === "ACTIVE")
    return <Badge tone="success">{t("status_options.active")}</Badge>;
  if (status === "DRAFT")
    return <Badge tone="neutral">{t("status_options.draft")}</Badge>;
  return <Badge tone="critical">{t("status_options.archived")}</Badge>;
}

export function ProductDetail({ productId }: { productId: string }) {
  const t = useT("products");
  const common = useT("common");
  const auth = useT("auth");
  const locale = useLocale();
  const identity = useIdentity();
  const remove = useRemoveProduct((message) => {
    setError(message);
    notify.error(message);
  });
  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [collections, setCollections] = useState<{ id: string; title: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    open: boolean;
    variantId?: string;
    variantLabel?: string | null;
  }>({ open: false });
  const [duplicating, setDuplicating] = useState(false);

  const canManage = canScope(identity, SCOPES.PRODUCTS_MANAGE);

  async function load() {
    setError(null);
    try {
      const [nextProduct, nextCategories, nextCollections] = await Promise.all([
        getProduct(productId),
        listProductGroups().catch(() => []),
        listCollections().catch(() => []),
      ]);
      setProduct(nextProduct);
      setCategories(nextCategories);
      setCollections(nextCollections.map((collection) => ({ id: collection.id, title: collection.title })));
    } catch (cause) {
      setError(productErrorMessage(cause, t));
    }
  }
  useEffect(() => {
    if (canScope(identity, SCOPES.PRODUCTS_READ)) void load();
  }, [productId, identity?.role, identity?.scopes.join(",")]);

  if (!canScope(identity, SCOPES.PRODUCTS_READ))
    return (
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    );
  if (error && !product)
    return (
      <Alert role="alert" tone="critical">
        <span className="flex-1">{error}</span>
        <Button type="button" variant="ghost" onClick={() => void load()}>
          {common("retry")}
        </Button>
      </Alert>
    );
  if (!product) return <Loading />;

  const category = categories.find((item) => item.id === product.categoryId);
  const totalInventory = product.totalInventory ?? product.inventory ?? 0;
  const cover = product.primaryImage?.url ?? product.images?.[0]?.url ?? null;
  const margin = product.costPrice == null ? null : product.price - product.costPrice;
  const lowStock = product.trackInventory && totalInventory > 0 && totalInventory <= (product.lowStockThreshold ?? 0);

  async function removeProduct(productToDelete: Product) {
    if (!(await remove(productToDelete))) return;
    notify.flashSuccess(t("success_deleted"));
    window.location.assign("/products");
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-0">
      <PageHeader
        title={product.name}
        subtitle={[product.sku, category?.name].filter(Boolean).join(" · ") || product.handle}
        media={
          <span className="grid size-12 place-items-center overflow-hidden rounded-lg bg-muted shadow-card">
            {cover ? (
              <ProductPicture src={cover} />
            ) : (
              <Package size={20} aria-hidden="true" className="text-muted-foreground" />
            )}
          </span>
        }
        badges={
          <>
            <ProductStatusBadge status={product.status} />
            {product.showInStore === false && <Badge tone="neutral">{t("status.hidden_from_store")}</Badge>}
          </>
        }
        backHref="/products"
        backLabel={t("page_title")}
        actions={
          <div className="hidden gap-2 lg:flex">
            <Button type="button" variant="ghost" onClick={() => setHistory({ open: true })}>
              <History size={16} />
              {t("actions.stock_history")}
            </Button>
            {canManage && (
              <>
                <LinkButton href={`/products/${encodeURIComponent(product.id)}/edit`} variant="secondary">
                  <Pencil size={16} />
                  {t("actions.edit")}
                </LinkButton>
                <Button type="button" variant="secondary" onClick={() => setDuplicating(true)}>
                  <Copy size={16} />
                  {t("actions.duplicate")}
                </Button>
                <Button type="button" variant="dangerOutline" onClick={() => void removeProduct(product)}>
                  <Trash2 size={16} />
                  {t("actions.delete")}
                </Button>
              </>
            )}
          </div>
        }
      />
      {error && (
        <Alert role="alert" tone="critical">
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={common("cancel")}
          >
            <X size={16} />
          </button>
        </Alert>
      )}
      {needsSku(product) && <Alert tone="warning">{t("detail_no_sku")}</Alert>}
      <StatGroup columns={4}>
        <StatCard
          label={t("table.price")}
          value={formatMoneyValue(product.price, locale)}
          icon={<TrendingUp size={20} />}
          hint={
            product.compareAtPrice && product.compareAtPrice > product.price ? (
              <span>
                {t("detail.was")} <s>{formatMoneyValue(product.compareAtPrice, locale)}</s>
              </span>
            ) : undefined
          }
        />
        <StatCard
          label={t("form.margin_label")}
          value={margin === null ? "—" : formatMoneyValue(margin, locale)}
          icon={<PiggyBank size={20} />}
          tone={margin !== null && margin < 0 ? "critical" : "neutral"}
          hint={
            product.costPrice == null
              ? t("detail.no_cost")
              : t("detail.cost", { amount: formatMoneyValue(product.costPrice, locale), rate: product.price > 0 ? Math.round((margin! / product.price) * 100) : 0 })
          }
        />
        <StatCard
          label={t("stock.in_stock")}
          value={product.trackInventory ? totalInventory : "—"}
          icon={<Package size={20} />}
          tone={!product.trackInventory ? "neutral" : totalInventory === 0 ? "critical" : lowStock ? "warning" : "neutral"}
          hint={
            !product.trackInventory
              ? t("detail.not_tracked")
              : totalInventory === 0
                ? t("detail.out_of_stock")
                : lowStock
                  ? t("status.low_stock")
                  : t("detail.low_alert", { count: product.lowStockThreshold ?? 0 })
          }
        />
        <StatCard
          label={t("table.variants")}
          value={product.variantsCount ?? product.variants?.length ?? 0}
          icon={<Layers size={20} />}
          hint={(product.variantOptions ?? []).map((option) => option.name).join(" · ") || t("detail.no_options")}
        />
      </StatGroup>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        {(product.images?.length ?? 0) > 0 && (
          <div className="min-w-0 lg:col-start-2 lg:row-start-1">
            <ProductImagesCard productName={product.name} images={product.images ?? []} />
          </div>
        )}
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <ProductDescriptionCard product={product} />
          <ProductVariantsTableCard
            productId={product.id}
            variants={product.variants ?? []}
            onOpenHistory={(variantId, label) =>
              setHistory({
                open: true,
                variantId,
                variantLabel: label,
              })
            }
          />
          <TranslationsCard
            resource="product"
            id={product.id}
            canEdit={canScope(identity, SCOPES.PRODUCTS_UPDATE)}
          />
        </div>
        <div className={`min-w-0 lg:col-start-2 lg:self-start ${(product.images?.length ?? 0) > 0 ? "lg:row-start-2" : "lg:row-start-1"}`}>
          <ProductAboutCard product={product} category={category?.name ?? null} collections={collections.filter((collection) => product.collectionIds?.includes(collection.id))} />
          <ExtensionPanels place="product" id={product.id} />
        </div>
      </div>

      <ProductMobileActionBar
        editHref={`/products/${encodeURIComponent(product.id)}/edit`}
        canManage={canManage}
        onHistory={() => setHistory({ open: true })}
        onDelete={() => void removeProduct(product)}
        onDuplicate={() => setDuplicating(true)}
      />
      {duplicating && <DuplicateProductDialog product={product} onClose={() => setDuplicating(false)} />}

      <StockHistoryDrawer
        productId={product.id}
        variantId={history.variantId}
        productName={product.name}
        variantLabel={history.variantLabel}
        open={history.open}
        onClose={() => setHistory({ open: false })}
      />
    </div>
  );
}
