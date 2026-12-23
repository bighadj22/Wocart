import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Loader2, Palette } from "lucide-react";
import { DashboardPage } from "@/components/layout/page";
import { LoadedPart } from "@/components/LoadedPart";
import { Alert, Badge, Button, Card, IconButton, LinkButton, PageHeader } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { ProductThumbnail } from "@/features/products/components/ProductThumbnail";
import { formatMoneyValue } from "@/features/products/model";
import { useLoaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { getLandingPage, getLandingPageTracking } from "../api";
import { useActiveExtensions } from "@/extensions/active";
import { designerFor, type Designer } from "../designer";
import { landingPageHref, landingPagePublicUrl, STATUS_TONE } from "../model";
import type { LandingPage, LandingPageStatus } from "../types";
import { useLandingPageActions } from "../useLandingPageActions";
import { LandingPageDetails } from "./LandingPageDetails";
import { LandingPageMenu } from "./LandingPageMenu";
import { LandingPagePixelCard } from "./LandingPagePixelCard";

/**
 * One landing page: what it sells, the way into Studio where it is designed,
 * whether shoppers can open it, its name and link, and its pixel.
 */
export default function LandingPageDetailApp({ landingPageId }: { landingPageId: string }) {
  return (
    <RequireAuth>
      <DashboardPage>
        <Gated landingPageId={landingPageId} />
      </DashboardPage>
    </RequireAuth>
  );
}

function Gated({ landingPageId }: { landingPageId: string }) {
  const t = useT("landing-pages");
  const auth = useT("auth");
  const canRead = canScope(useIdentity(), SCOPES.LANDING_PAGES_READ);
  const read = useCallback(() => getLandingPage(landingPageId), [landingPageId]);
  const page = useLoaded(canRead ? read : null);

  useEffect(() => {
    const own = landingPageHref(landingPageId);
    if (window.location.pathname !== own) window.history.replaceState(window.history.state, "", own);
  }, [landingPageId]);

  if (!canRead)
    return (
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    );
  if (page.data === null)
    return (
      <>
        <PageHeader title={t("page_title")} backHref="/landing-pages" backLabel={t("page_title")} />
        <LoadedPart of={page} height="h-64">
          {() => null}
        </LoadedPart>
      </>
    );
  return <Shown first={page.data} />;
}

function Shown({ first }: { first: LandingPage }) {
  const t = useT("landing-pages");
  const identity = useIdentity();
  const active = useActiveExtensions();
  const actions = useLandingPageActions();
  const [page, setPage] = useState(first);
  const canManage = canScope(identity, SCOPES.LANDING_PAGES_MANAGE);
  const designer = designerFor(identity, active);
  const readTracking = useCallback(() => getLandingPageTracking(first.id), [first.id]);
  const tracking = useLoaded(readTracking);

  const onStatus = (status: LandingPageStatus) => setPage((current) => ({ ...current, status }));

  return (
    <>
      <PageHeader
        title={page.name}
        backHref="/landing-pages"
        backLabel={t("page_title")}
        badges={<Badge tone={STATUS_TONE[page.status]}>{t(`status_${page.status}`)}</Badge>}
        actions={
          <LandingPageMenu
            page={page}
            actions={actions}
            canManage={canManage}
            designHref={null}
            onChanged={onStatus}
            onCopied={(copy) => window.location.assign(landingPageHref(copy.id))}
            onDeleted={() => window.location.assign("/landing-pages")}
          />
        }
      />
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="contents lg:block lg:min-w-0 lg:space-y-5">
          <div className="order-1">
            <DesignCard page={page} designer={designer} />
          </div>
          <div className="order-3">
            <LandingPageDetails page={page} canManage={canManage} onSaved={setPage} />
          </div>
        </div>
        <div className="contents lg:block lg:space-y-5">
          <div className="order-2">
            <StatusCard page={page} actions={actions} canManage={canManage} onChanged={onStatus} />
          </div>
          <div className="order-4">
            <LandingPagePixelCard landingPageId={page.id} tracking={tracking} canManage={canManage} />
          </div>
        </div>
      </div>
    </>
  );
}

/** What the page sells, and the way into Studio. */
function DesignCard({ page, designer }: { page: LandingPage; designer: Designer }) {
  const t = useT("landing-pages");
  const locale = useLocale();
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <ProductThumbnail image={page.product?.image} size="md" />
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-xs text-muted-foreground">{t("page.sells")}</p>
          {page.product ? (
            <>
              <a href={`/products/${encodeURIComponent(page.product.id)}`} className="block truncate font-semibold text-foreground underline-offset-2 hover:underline">
                <bdi>{page.product.name}</bdi>
              </a>
              <p className="text-sm tabular-nums text-muted-foreground">{formatMoneyValue(page.product.price, locale)}</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("error_product_not_found")}</p>
          )}
        </div>
        {designer.kind === "ready" && page.status !== "archived" && (
          <LinkButton href={designer.href(page.id)} className="w-full sm:w-auto">
            <Palette size={16} aria-hidden="true" />
            {t("actions.design")}
          </LinkButton>
        )}
      </div>
      {designer.kind === "ready" ? (
        page.status !== "archived" && <p className="mt-3 text-sm text-muted-foreground">{t("page.design_hint")}</p>
      ) : (
        <Alert tone="info" className="mt-4">
          {designer.kind === "forbidden" || designer.kind === "off" ? (
            t(`page.studio_${designer.kind}`)
          ) : (
            <span>
              {t("page.studio_missing")}{" "}
              <code dir="ltr" className="break-all rounded bg-foreground/[0.06] px-1 py-0.5 text-xs">
                npm run extensions -- add @wocart/studio
              </code>
            </span>
          )}
        </Alert>
      )}
    </Card>
  );
}

/** Whether shoppers can open the page, its link, and the button that changes it. */
function StatusCard({ page, actions, canManage, onChanged }: { page: LandingPage; actions: ReturnType<typeof useLandingPageActions>; canManage: boolean; onChanged: (status: LandingPageStatus) => void }) {
  const t = useT("landing-pages");
  const [busy, setBusy] = useState(false);
  const published = page.status === "published";
  const url = landingPagePublicUrl(page);

  async function change() {
    setBusy(true);
    try {
      const status = await (page.status === "draft" ? actions.publish(page) : actions.unpublish(page));
      if (status) onChanged(status);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t(`page.${page.status}_title`)}>
      <p className="text-sm text-muted-foreground">{t(`page.${page.status}_hint`)}</p>
      {page.status !== "archived" && (
        <div className="mt-3 flex items-center gap-1 rounded-lg bg-muted/60 ps-3">
          <span dir="ltr" className="min-w-0 flex-1 truncate py-2 text-sm text-foreground" title={url}>
            {url.replace(/^https?:\/\//, "")}
          </span>
          <IconButton type="button" size="sm" aria-label={t("list.copy_link")} title={t("list.copy_link")} onClick={() => void actions.copyLink(page)}>
            <Copy size={14} />
          </IconButton>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {canManage && (
          <Button type="button" variant={page.status === "draft" ? "primary" : "secondary"} className="flex-1" disabled={busy} onClick={() => void change()}>
            {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {t(page.status === "draft" ? "actions.publish" : published ? "actions.unpublish" : "actions.restore")}
          </Button>
        )}
        {published && (
          <LinkButton href={url} target="_blank" rel="noopener noreferrer" variant="secondary" className="flex-1">
            <ExternalLink size={15} aria-hidden="true" />
            {t("list.view")}
          </LinkButton>
        )}
      </div>
    </Card>
  );
}
