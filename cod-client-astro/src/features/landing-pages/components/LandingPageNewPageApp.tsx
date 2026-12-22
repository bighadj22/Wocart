import { useState } from "react";
import { Loader2 } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Button, PageHeader, SearchInput, Skeleton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { listProducts } from "@/features/products/api";
import { formatMoneyValue } from "@/features/products/model";
import type { Product } from "@/features/products/types";
import { createLandingPage } from "@/features/landing-pages/api";
import { landingPageErrorMessage } from "@/features/landing-pages/model";
import { notify } from "@/lib/notify";
import { usePagedSearch } from "@/lib/use-paged-search";

const PAGE_SIZE = 24;

async function readProducts(search: string, from: number | null) {
  const offset = from ?? 0;
  const { data } = await listProducts({ search, limit: PAGE_SIZE, offset });
  return { rows: data, next: data.length < PAGE_SIZE ? null : offset + PAGE_SIZE };
}

function Gated() {
  const t = useT("landing-pages");
  const common = useT("common");
  const locale = useLocale();
  const auth = useT("auth");
  const identity = useIdentity();
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canManage = canScope(identity, SCOPES.LANDING_PAGES_MANAGE);

  const products = usePagedSearch(readProducts, canScope(identity, SCOPES.LANDING_PAGES_READ));

  if (!canManage)
    return (
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    );

  async function onPick(product: Product) {
    if (creatingId) return;
    setCreatingId(product.id);
    setActionError(null);
    try {
      const created = await createLandingPage({
        name: product.name,
        productId: product.id,
      });
      window.location.assign(
        `/landing-pages/${encodeURIComponent(created.data.id)}/studio`,
      );
    } catch (cause) {
      const message = landingPageErrorMessage(cause, t);
      setActionError(message);
      notify.error(message);
      setCreatingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {actionError && (
        <Alert role="alert" tone="critical">
          <span className="flex-1">{actionError}</span>
        </Alert>
      )}
      <SearchInput value={products.query} onChange={products.setQuery} placeholder={t("new.search_placeholder")} />
      {products.error !== null && (
        <Alert role="alert" tone="critical">
          <span className="flex-1">{t("error_generic")}</span>
          <button type="button" onClick={products.retry} className="text-xs font-semibold underline underline-offset-4">
            {common("retry")}
          </button>
        </Alert>
      )}
      {products.rows === null ? products.error === null && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : products.rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("new.empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {products.rows.map((product) => (
            <button
              key={product.id}
              type="button"
              disabled={creatingId !== null}
              onClick={() => void onPick(product)}
              className="flex items-center gap-3 rounded-xl bg-card p-3 text-start transition hover:border-brand/40 disabled:opacity-60 shadow-card"
            >
              {product.images?.[0]?.url ? (
                <img
                  src={product.images[0].url}
                  alt={product.name}
                  className="size-14 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
                  —
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{product.name}</span>
                <span className="mt-0.5 block text-sm tabular-nums text-muted-foreground">
                  {formatMoneyValue(product.price, locale)}
                </span>
              </span>
              {creatingId === product.id ? (
                <Loader2 size={18} className="me-2 animate-spin text-brand" />
              ) : (
                <span className="me-2 text-xs font-semibold text-brand">{t("new.pick")}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {products.more && (
        <div className="flex justify-center">
          <Button type="button" variant="secondary" onClick={products.more} disabled={products.loading}>
            {t("new.more")}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function LandingPageNewPageApp() {
  const t = useT("landing-pages");
  return (
    <RequireAuth>
      <DashboardPage>
        <PageHeader
          title={t("new.title")}
          subtitle={t("new.subtitle")}
          backHref="/landing-pages"
          backLabel={t("page_title")}
        />
        <Gated />
      </DashboardPage>
    </RequireAuth>
  );
}
