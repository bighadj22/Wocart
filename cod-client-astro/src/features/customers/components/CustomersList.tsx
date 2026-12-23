import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Users } from "lucide-react";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { placeLabel } from "@/lib/places";
import { useOffsetPage } from "@/hooks/use-offset-page";
import { useSettled } from "@/hooks/use-settled";
import { listAllCustomerGroups } from "@/features/customer-groups/api";
import { listAllCustomerTags } from "@/features/customer-tags/api";
import { listWilayas } from "@/features/geography/api";
import { deleteCustomer, exportCustomers, listCustomers } from "@/features/customers/api";
import { ExportButton } from "@/components/ExportButton";
import { customerSheets } from "@/features/customers/export";
import { CustomerDesktopRow, CustomerMobileCard } from "@/features/customers/components/CustomerRow";
import {
  CUSTOMER_ORDERS,
  customerErrorMessage,
  customerViewFrom,
  customerViewSearch,
  EVERY_CUSTOMER,
  isNarrowed,
  orderOf,
  pressColumn,
  withOrder,
  type CustomerView,
} from "@/features/customers/model";
import type { Customer } from "@/features/customers/types";
import type { CustomerSort } from "../../../../../cod-shared/customers/sorts";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  FilterPill,
  LinkButton,
  ListToolbar,
  Pagination,
  SearchInput,
  SortHeader,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  useConfirmDialog,
} from "@/components/ui";

const PAGE_SIZE = 25;

type Choice = { value: string; label: string };
type ViewFilter = "wilaya" | "group" | "tag" | "risky";

const named = (rows: Array<{ id: string; name: string }>): Choice[] => rows.map(({ id, name }) => ({ value: id, label: name }));

/** What the list can be narrowed to: every wilaya, and the store's own groups and tags when the member may read them. */
function useChoices() {
  const identity = useIdentity();
  const locale = useLocale();
  const readGroups = canScope(identity, SCOPES.CUSTOMER_GROUPS_READ);
  const readTags = canScope(identity, SCOPES.CUSTOMER_TAGS_READ);
  const [wilayas, setWilayas] = useState<Choice[]>([]);
  const [groups, setGroups] = useState<Choice[]>([]);
  const [tags, setTags] = useState<Choice[]>([]);

  useEffect(() => {
    listWilayas()
      .then((rows) => setWilayas(rows.map((wilaya) => ({ value: String(wilaya.id), label: `${wilaya.id} · ${placeLabel(wilaya, locale)}` }))))
      .catch(() => setWilayas([]));
  }, [locale]);
  useEffect(() => {
    if (readGroups) listAllCustomerGroups().then((rows) => setGroups(named(rows))).catch(() => setGroups([]));
    if (readTags) listAllCustomerTags().then((rows) => setTags(named(rows))).catch(() => setTags([]));
  }, [readGroups, readTags]);

  return { wilayas, groups, tags };
}

/**
 * The store's customers, newest first: what each ordered and spent, and how
 * often their parcels come back. The server searches, filters, orders and
 * pages, so the dashboard never reads more than the page it shows.
 */
function CustomersTable() {
  const t = useT("customers");
  const common = useT("common");
  const file = useT("export");
  const locale = useLocale();
  const identity = useIdentity();
  const confirm = useConfirmDialog();
  const choices = useChoices();
  const [view, setView] = useState<CustomerView>(() => customerViewFrom(window.location.search));
  const search = useSettled(view.search);
  const { wilaya, group, tag, risky, sort, direction } = view;

  const filters = useMemo(() => ({ search: search.trim(), wilayaId: wilaya ? Number(wilaya) : undefined, groupId: group, tagId: tag, risky: risky === "true" }), [search, wilaya, group, tag, risky]);
  const fetchPage = useCallback((page: { limit: number; offset: number }) => listCustomers({ ...page, ...filters, sort, direction }), [filters, sort, direction]);
  const { rows, total, failed, page, setPage, pageCount, reload } = useOffsetPage(fetchPage, PAGE_SIZE);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${customerViewSearch(view)}`);
  }, [view]);

  const canEdit = canScope(identity, SCOPES.CUSTOMERS_UPDATE);
  const canDelete = canScope(identity, SCOPES.CUSTOMERS_DELETE);
  const narrowed = isNarrowed(view);
  const change = (next: Partial<CustomerView>) => setView((current) => ({ ...current, ...next }));
  const sortBy = { activeKey: sort, direction, onSort: (key: string) => setView((current) => pressColumn(current, key as CustomerSort)) };

  async function onDelete(customer: Customer) {
    const accepted = await confirm({
      title: common("confirm_delete_title", { name: customer.name }),
      description: common("delete_description"),
      confirmLabel: common("delete"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      await deleteCustomer(customer.id);
      notify.success(t("success_deleted"));
    } catch (cause) {
      notify.error(customerErrorMessage(cause, t));
    }
    await reload();
  }

  const pill = (key: ViewFilter, label: string, any: string, options: Choice[]) =>
    options.length > 0 && (
      <FilterPill label={label} value={view[key]} onChange={(value) => change({ [key]: value })}>
        <option value="">{any}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </FilterPill>
    );

  return (
    <div className="space-y-3">
      {failed && (
        <Alert role="alert" tone="critical">
          <div className="flex-1">
            <p className="font-semibold">{t("error_load")}</p>
            <button type="button" onClick={() => void reload()} className="mt-3 text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </div>
        </Alert>
      )}
      <Card flush>
        <ListToolbar count={rows && t("count", { count: total })}>
          <SearchInput value={view.search} onChange={(value) => change({ search: value })} placeholder={t("search_placeholder")} className="basis-full sm:basis-72" />
          {pill("wilaya", t("filters.wilaya"), t("filters.all_wilayas"), choices.wilayas)}
          {pill("group", t("filters.group"), t("filters.all_groups"), choices.groups)}
          {pill("tag", t("filters.tag"), t("filters.all_tags"), choices.tags)}
          {pill("risky", t("filters.returns"), t("filters.any_returns"), [{ value: "true", label: t("returns.often") }])}
          <div className="md:hidden">
            <FilterPill label={t("order.label")} value={orderOf(view)} active={orderOf(view) !== orderOf(EVERY_CUSTOMER)} onChange={(order) => setView((current) => withOrder(current, order))}>
              {CUSTOMER_ORDERS.map((order) => (
                <option key={order} value={order}>
                  {t(`order.${order}`)}
                </option>
              ))}
            </FilterPill>
          </div>
          {narrowed && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setView({ ...EVERY_CUSTOMER, sort, direction })}>
              {common("clear_filters")}
            </Button>
          )}
          <ExportButton source={{ of: "customers", read: (from) => exportCustomers(filters, from), sheets: (all) => customerSheets(all, { locale, file }) }} narrowed={narrowed} disabled={!rows?.length} />
        </ListToolbar>
        {rows === null ? (
          !failed && <TableSkeleton columns={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={narrowed ? common("no_results_found") : t("empty_state.title")}
            description={narrowed ? undefined : t("empty_state.description")}
            action={
              !narrowed && canScope(identity, SCOPES.CUSTOMERS_CREATE) ? (
                <LinkButton href="/customers/new">
                  <Plus size={16} />
                  {t("empty_state.action")}
                </LinkButton>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="divide-y divide-border border-t border-border md:hidden">
              {rows.map((customer) => (
                <CustomerMobileCard key={customer.id} customer={customer} />
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <SortHeader label={t("table.customer")} sortKey="name" {...sortBy} />
                    <TableHead>{t("table.phone")}</TableHead>
                    <TableHead>{t("table.wilaya")}</TableHead>
                    <SortHeader label={t("table.orders")} sortKey="orders" align="end" {...sortBy} />
                    <SortHeader label={t("table.total_spent")} sortKey="spent" align="end" {...sortBy} />
                    <TableHead numeric>{t("table.return_rate")}</TableHead>
                    <TableHead className="w-20">
                      <span className="sr-only">{common("table.actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((customer) => (
                    <CustomerDesktopRow key={customer.id} customer={customer} canEdit={canEdit} canDelete={canDelete} onDelete={onDelete} />
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={page} totalPages={pageCount} total={total} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

export function CustomersList() {
  const auth = useT("auth");
  if (canScope(useIdentity(), SCOPES.CUSTOMERS_READ)) return <CustomersTable />;
  return (
    <Alert role="alert" tone="critical">
      {auth("no_access")}
    </Alert>
  );
}
