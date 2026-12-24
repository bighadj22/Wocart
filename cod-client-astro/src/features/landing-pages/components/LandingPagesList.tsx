import { useDeferredValue, useState } from "react";
import { Megaphone } from "lucide-react";
import { LoadedPart } from "@/components/LoadedPart";
import {
  Alert,
  Badge,
  Card,
  CellEmpty,
  EmptyState,
  FilterPill,
  LinkButton,
  ListToolbar,
  RowActions,
  RowTitle,
  SearchInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  openRowOnClick,
} from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { ProductThumbnail } from "@/features/products/components/ProductThumbnail";
import { useLoaded } from "@/hooks/use-loaded";
import { useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { listLandingPages } from "../api";
import { useActiveExtensions } from "@/extensions/active";
import { designerFor } from "../designer";
import { filterLandingPages, landingPageHref, STATUS_TONE, type LandingPageFilters } from "../model";
import type { LandingPageListItem } from "../types";
import { useLandingPageActions } from "../useLandingPageActions";
import { LandingPageMenu } from "./LandingPageMenu";
import { TrackingBadge } from "./TrackingBadge";

const readPages = () => listLandingPages();

export function LandingPagesList() {
  const auth = useT("auth");
  const canRead = canScope(useIdentity(), SCOPES.LANDING_PAGES_READ);
  const pages = useLoaded(canRead ? readPages : null);

  if (!canRead)
    return (
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    );
  if (pages.data === null && !pages.failed)
    return (
      <Card flush>
        <div className="h-[52px]" />
        <TableSkeleton rows={5} columns={5} />
      </Card>
    );
  return (
    <LoadedPart of={pages} height="h-64">
      {(rows) => <Pages rows={rows} onChanged={pages.reload} />}
    </LoadedPart>
  );
}

function Pages({ rows, onChanged }: { rows: LandingPageListItem[]; onChanged: () => void }) {
  const t = useT("landing-pages");
  const common = useT("common");
  const identity = useIdentity();
  const active = useActiveExtensions();
  const actions = useLandingPageActions();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<LandingPageFilters["status"]>("all");
  const deferredQuery = useDeferredValue(query);
  const canManage = canScope(identity, SCOPES.LANDING_PAGES_MANAGE);
  const designer = designerFor(identity, active);
  const filtered = filterLandingPages(rows, { query: deferredQuery, productId: "", status });
  const hasFilters = deferredQuery.trim() !== "" || status !== "all";

  const menu = (page: LandingPageListItem) => (
    <LandingPageMenu
      page={page}
      actions={actions}
      canManage={canManage}
      designHref={designer.kind === "ready" && page.status !== "archived" ? designer.href(page.id) : null}
      onChanged={onChanged}
      onCopied={onChanged}
      onDeleted={onChanged}
    />
  );
  const mark = (page: LandingPageListItem) => <Badge tone={STATUS_TONE[page.status]}>{t(`status_${page.status}`)}</Badge>;
  const pixel = (page: LandingPageListItem) => <TrackingBadge standing={page.trackingStanding} testMode={page.tracking?.testMode} />;

  return (
    <Card flush>
      <ListToolbar count={t("count", { count: filtered.length })}>
        <SearchInput value={query} onChange={setQuery} placeholder={t("search_placeholder")} className="basis-full sm:basis-72" />
        <FilterPill label={t("list.status")} value={status} onChange={(value) => setStatus(value as LandingPageFilters["status"])}>
          <option value="all">{t("list.status")}</option>
          <option value="draft">{t("status_draft")}</option>
          <option value="published">{t("status_published")}</option>
          <option value="archived">{t("status_archived")}</option>
        </FilterPill>
      </ListToolbar>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Megaphone size={28} />}
          title={hasFilters ? common("no_results_found") : t("list.empty")}
          description={hasFilters ? undefined : t("list.empty_hint")}
          action={!hasFilters && canManage ? <LinkButton href="/landing-pages/new">{t("create_landing_page")}</LinkButton> : undefined}
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("list.name")}</TableHead>
                  <TableHead>{t("list.status")}</TableHead>
                  <TableHead>{t("list.product")}</TableHead>
                  <TableHead>{t("tracking.card_pixel")}</TableHead>
                  <TableHead className="w-px">
                    <span className="sr-only">{common("table.actions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((page) => (
                  <TableRow key={page.id} onClick={openRowOnClick(landingPageHref(page.id))} className="cursor-pointer">
                    <TableCell className="max-w-80">
                      <RowTitle href={landingPageHref(page.id)} media={<ProductThumbnail image={page.productImage} size="sm" />}>
                        {page.name}
                      </RowTitle>
                    </TableCell>
                    <TableCell>{mark(page)}</TableCell>
                    <TableCell className="max-w-56 truncate text-muted-foreground">{page.productName ?? <CellEmpty />}</TableCell>
                    <TableCell>{pixel(page)}</TableCell>
                    <TableCell className="w-px">
                      <RowActions>{menu(page)}</RowActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="divide-y divide-border md:hidden">
            {filtered.map((page) => (
              <article key={page.id} onClick={openRowOnClick(landingPageHref(page.id))} className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors active:bg-subtle">
                <ProductThumbnail image={page.productImage} size="md" />
                <div className="min-w-0 flex-1">
                  <a href={landingPageHref(page.id)} className="block truncate text-sm font-medium text-foreground">
                    {page.name}
                  </a>
                  {page.productName !== page.name && <p className="truncate text-xs text-muted-foreground">{page.productName ?? "—"}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {mark(page)}
                    {pixel(page)}
                  </div>
                </div>
                {menu(page)}
              </article>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
