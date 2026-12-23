import { useEffect, useRef, useState } from "react";
import { Banknote, Hourglass, Inbox, MessageCircle, Percent, Phone, PhoneCall, RefreshCw, ShoppingBag, StickyNote } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { DashboardPage } from "@/components/layout/page";
import {
  deleteAbandonedOrder,
  getAbandonedStats,
  listAbandonedOrders,
  listFollowUpMembers,
  recordAbandonedContact,
  updateAbandonedOrder,
} from "@/features/orders/api";
import { abandonedBasketView, formatMoney } from "@/features/orders/model";
import { canBecomeOrder, orderFromCheckout, RECOVERY_TABS, recoveryChat, recoveryViewFrom } from "@/features/orders/recovery";
import type { AbandonedOrder, AbandonedStats, ContactChannel, FollowUpMember, RecoveryView } from "@/features/orders/types";
import {
  Alert,
  Button,
  Card,
  CellEmpty,
  EmptyState,
  FilterPill,
  IconLink,
  ListToolbar,
  PageHeader,
  Pagination,
  SearchInput,
  showRowOnClick,
  StatStrip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  Tabs,
  useConfirmDialog,
} from "@/components/ui";
import { CheckoutPanel } from "@/features/orders/components/CheckoutPanel";
import { CheckoutState } from "@/features/orders/components/CheckoutState";
import { MemberAvatar } from "@/features/team/components/MemberAvatar";
import { useStoreSummary } from "@/features/settings/useStoreSummary";
import type { StoreSummary } from "@/features/settings/store-summary";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { relativeTime } from "@/lib/relative-time";

const PAGE_SIZE = 25;
const TYPING_PAUSE_MS = 250;

/** What the shopper was buying: every line, so a member can pick up the phone and say it. */
function Basket({ checkout }: { checkout: AbandonedOrder }) {
  const basket = abandonedBasketView(checkout);
  if (basket.kind === "unknown") return <CellEmpty />;
  const lines = basket.kind === "product" ? [{ key: "product", quantity: null, productName: basket.productName, variantLabel: basket.variantLabel }] : basket.lines;
  return (
    <ul className="min-w-0 space-y-0.5">
      {lines.map((line) => (
        <li key={line.key} className="flex min-w-0 items-baseline gap-1.5 text-sm">
          {line.quantity !== null && <span className="shrink-0 tabular-nums text-muted-foreground">{line.quantity}×</span>}
          <bdi className="truncate text-foreground">{line.productName}</bdi>
          {line.variantLabel && (
            <span className="shrink-0 text-muted-foreground">
              · <bdi>{line.variantLabel}</bdi>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

interface RowProps {
  checkout: AbandonedOrder;
  store: StoreSummary | null;
  canManage: boolean;
  canOrder: boolean;
  showAssignee: boolean;
  onOpen: () => void;
  onContact: (channel: ContactChannel) => void;
}

/** Call, write, or make the order: one press each. */
function QuickActions({ checkout, store, canManage, canOrder, onContact }: Omit<RowProps, "onOpen" | "showAssignee">) {
  const t = useT("orders");
  const chat = recoveryChat(checkout, store);
  if (!canBecomeOrder(checkout)) return null;
  const name = checkout.customerName;
  return (
    <div className="flex items-center justify-end gap-1">
      <IconLink href={`tel:${checkout.phone}`} onClick={() => canManage && onContact("call")} aria-label={t("abandoned.call_name", { name })} title={t("abandoned.call")}>
        <Phone size={16} aria-hidden="true" />
      </IconLink>
      {chat && (
        <IconLink href={chat} target="_blank" rel="noopener noreferrer" onClick={() => canManage && onContact("whatsapp")} aria-label={t("abandoned.write_name", { name })} title={t("abandoned.contact.whatsapp")}>
          <MessageCircle size={16} aria-hidden="true" />
        </IconLink>
      )}
      {canManage && canOrder && (
        <IconLink href={orderFromCheckout(checkout.id)} aria-label={t("abandoned.create_order_name", { name })} title={t("abandoned.create_order")}>
          <ShoppingBag size={16} aria-hidden="true" />
        </IconLink>
      )}
    </div>
  );
}

function Name({ checkout, onOpen }: Pick<RowProps, "checkout" | "onOpen">) {
  const t = useT("orders");
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <button type="button" dir="auto" onClick={onOpen} className="truncate font-medium text-foreground underline-offset-2 hover:underline">
        {checkout.customerName}
      </button>
      {checkout.note && <StickyNote size={13} role="img" aria-label={t("abandoned.has_note")} className="shrink-0 text-muted-foreground" />}
    </span>
  );
}

function Assignee({ checkout }: { checkout: AbandonedOrder }) {
  if (!checkout.assigneeName) return <CellEmpty />;
  return (
    <span className="flex min-w-0 items-center gap-2" title={checkout.assigneeName}>
      <MemberAvatar userId={checkout.assigneeId} name={checkout.assigneeName} className="size-6 text-[11px]" />
      <span className="truncate text-sm">{checkout.assigneeName}</span>
    </span>
  );
}

function Left({ checkout }: { checkout: AbandonedOrder }) {
  const locale = useLocale();
  const at = checkout.abandonedAt ?? checkout.createdAt;
  return (
    <time dateTime={at} title={new Date(at).toLocaleString(locale)}>
      {relativeTime(at, locale)}
    </time>
  );
}

function DesktopRow(props: RowProps) {
  const { checkout, showAssignee, onOpen } = props;
  const locale = useLocale();
  return (
    <TableRow onClick={showRowOnClick(onOpen)} className="cursor-pointer">
      <TableCell className="max-w-52">
        <Name checkout={checkout} onOpen={onOpen} />
        <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
          <span dir="ltr">{checkout.phone}</span>
        </span>
      </TableCell>
      <TableCell className="max-w-72">
        <Basket checkout={checkout} />
      </TableCell>
      <TableCell numeric>{checkout.price === null ? <CellEmpty /> : formatMoney(checkout.price, locale)}</TableCell>
      <TableCell className="max-w-56">
        <CheckoutState checkout={checkout} />
      </TableCell>
      {showAssignee && (
        <TableCell className="max-w-40">
          <Assignee checkout={checkout} />
        </TableCell>
      )}
      <TableCell className="whitespace-nowrap text-muted-foreground">
        <Left checkout={checkout} />
      </TableCell>
      <TableCell className="w-px">
        <QuickActions {...props} />
      </TableCell>
    </TableRow>
  );
}

function MobileCard(props: RowProps) {
  const { checkout, showAssignee, onOpen } = props;
  const locale = useLocale();
  return (
    <article onClick={showRowOnClick(onOpen)} className="cursor-pointer px-4 py-3 transition-colors active:bg-subtle">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <Name checkout={checkout} onOpen={onOpen} />
        {checkout.price !== null && <span className="shrink-0 font-semibold tabular-nums">{formatMoney(checkout.price, locale)}</span>}
      </div>
      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <span dir="ltr" className="tabular-nums">
          {checkout.phone}
        </span>
        <Left checkout={checkout} />
      </div>
      <div className="mt-2">
        <Basket checkout={checkout} />
      </div>
      <div className="mt-2 flex min-w-0 items-end justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <CheckoutState checkout={checkout} />
          {showAssignee && checkout.assigneeName && <Assignee checkout={checkout} />}
        </div>
        <QuickActions {...props} />
      </div>
    </article>
  );
}

function AbandonedOrdersView() {
  const identity = useIdentity();
  const t = useT("orders");
  const common = useT("common");
  const auth = useT("auth");
  const locale = useLocale();
  const confirm = useConfirmDialog();
  const store = useStoreSummary();
  const [view, setView] = useState<RecoveryView>(() => recoveryViewFrom(window.location.search));
  const [search, setSearch] = useState("");
  const [assignee, setAssignee] = useState("");
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<AbandonedStats | null>(null);
  const [list, setList] = useState<{ rows: AbandonedOrder[]; total: number } | null>(null);
  const [members, setMembers] = useState<FollowUpMember[]>([]);
  const [open, setOpen] = useState<AbandonedOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const typed = useRef(search);

  const canRead = canScope(identity, "abandoned_orders:read");
  const canManage = canScope(identity, "abandoned_orders:manage");
  const canOrder = canScope(identity, "orders:create");
  const showAssignee = members.length > 1;

  async function load() {
    const ticket = ++request.current;
    setError(null);
    try {
      const [nextStats, nextList] = await Promise.all([
        getAbandonedStats(),
        listAbandonedOrders({ view, search: search.trim(), assignee, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
      ]);
      if (ticket !== request.current) return;
      const lastPage = Math.max(1, Math.ceil(nextList.total / PAGE_SIZE));
      if (page > lastPage) return setPage(lastPage);
      setStats(nextStats);
      setList(nextList);
    } catch (cause) {
      if (ticket === request.current) setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  useEffect(() => {
    if (!canRead) return;
    const typing = typed.current !== search;
    typed.current = search;
    const timer = window.setTimeout(() => void load(), typing ? TYPING_PAUSE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [view, search, assignee, page, canRead]);

  useEffect(() => {
    if (canRead) listFollowUpMembers().then(setMembers).catch(() => setMembers([]));
  }, [canRead]);

  function choose(next: RecoveryView) {
    setView(next);
    setPage(1);
    setList(null);
    const url = new URL(window.location.href);
    if (next === "to_contact") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    window.history.replaceState(null, "", url);
  }

  /** Runs one change, shows it in the open panel, then in the list. */
  async function act(work: () => Promise<AbandonedOrder | null>, done: string) {
    setBusy(true);
    try {
      const changed = await work();
      setOpen((current) => (changed && current?.id === changed.id ? changed : changed ? current : null));
      notify.success(done);
      await load();
    } catch {
      notify.error(common("feedback.action_failed"));
    } finally {
      setBusy(false);
    }
  }

  const contact = (checkout: AbandonedOrder, channel: ContactChannel) =>
    void act(() => recordAbandonedContact(checkout.id, channel), t(checkout.status === "abandoned" ? "abandoned.contact_moved" : "abandoned.contact_saved"));

  async function remove(checkout: AbandonedOrder) {
    const accepted = await confirm({
      title: common("confirm_delete_title"),
      description: common("delete_description"),
      confirmLabel: common("delete"),
      tone: "danger",
    });
    if (accepted) await act(() => deleteAbandonedOrder(checkout.id).then(() => null), common("feedback.deleted"));
  }

  const header = <PageHeader title={t("abandoned.title")} subtitle={t("abandoned.subtitle")} />;

  if (!canRead) {
    return (
      <div>
        {header}
        <Alert role="alert" tone="critical">
          {auth("no_access")}
        </Alert>
      </div>
    );
  }

  const narrowed = search.trim() !== "" || assignee !== "";
  const rowProps = (checkout: AbandonedOrder): RowProps => ({
    checkout,
    store,
    canManage,
    canOrder,
    showAssignee,
    onOpen: () => setOpen(checkout),
    onContact: (channel) => contact(checkout, channel),
  });
  const lately = stats?.recoveredLately;
  const rate = stats && stats.views.all > 0 ? Math.round((stats.views.recovered / stats.views.all) * 100) : null;

  return (
    <div className="space-y-5">
      {header}

      {error && (
        <Alert role="alert" tone="critical">
          <div>
            <p className="font-semibold">{t("abandoned.load_error")}</p>
            <p className="mt-1 text-xs opacity-80">{error}</p>
            <button type="button" onClick={() => void load()} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-4">
              <RefreshCw size={13} aria-hidden="true" />
              {common("retry")}
            </button>
          </div>
        </Alert>
      )}

      <StatStrip
        items={[
          { label: t("abandoned.stats.to_contact"), value: stats ? stats.views.to_contact.toLocaleString(locale) : "–", icon: PhoneCall, tone: stats && stats.views.to_contact > 0 ? "warning" : "neutral" },
          { label: t("abandoned.stats.value"), value: lately ? formatMoney(lately.value, locale) : "–", hint: lately && t("abandoned.stats.value_hint", { count: lately.orders, days: lately.days }), icon: Banknote, tone: "success" },
          { label: t("abandoned.stats.rate"), value: rate === null ? "–" : `${rate}%`, hint: stats && stats.views.all > 0 && t("abandoned.stats.rate_hint", { recovered: stats.views.recovered, count: stats.views.all }), icon: Percent },
        ]}
      />

      <Tabs label={t("abandoned.views_label")} value={view} onChange={choose} items={RECOVERY_TABS.map((key) => ({ key, label: t(`abandoned.view.${key}`), count: stats?.views[key] }))} />

      {(view === "to_contact" || view === "all") && stats && stats.stillOrdering > 0 && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Hourglass size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{t("abandoned.still_ordering", { count: stats.stillOrdering })}</span>
        </p>
      )}

      <Card flush>
        <ListToolbar count={list && t("abandoned.count_label", { count: list.total })}>
          <SearchInput
            value={search}
            onChange={(next) => {
              setSearch(next);
              setPage(1);
            }}
            placeholder={t("abandoned.search_placeholder")}
            className="basis-full sm:basis-72"
          />
          {showAssignee && (
            <FilterPill
              label={t("abandoned.assignee")}
              value={assignee}
              onChange={(next) => {
                setAssignee(next);
                setPage(1);
              }}
              mark={(userId) => {
                const member = members.find((one) => one.userId === userId);
                return member && <MemberAvatar userId={userId} name={member.name} className="size-5 text-[10px]" />;
              }}
            >
              <option value="">{t("abandoned.anyone")}</option>
              <option value="none">{t("abandoned.nobody")}</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.userId === identity?.user?.id ? t("abandoned.me", { name: member.name }) : member.name}
                </option>
              ))}
            </FilterPill>
          )}
          {narrowed && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setAssignee("");
                setPage(1);
              }}
            >
              {common("clear_filters")}
            </Button>
          )}
        </ListToolbar>

        {list === null ? (
          !error && <TableSkeleton rows={6} columns={showAssignee ? 6 : 5} />
        ) : list.rows.length === 0 ? (
          <EmptyState icon={<Inbox size={22} />} title={narrowed ? common("no_results_found") : t(`abandoned.empty.${view}`)} description={narrowed ? undefined : t(`abandoned.empty_help.${view}`)} />
        ) : (
          <>
            <div className="divide-y divide-border md:hidden">
              {list.rows.map((checkout) => (
                <MobileCard key={checkout.id} {...rowProps(checkout)} />
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("table.customer")}</TableHead>
                    <TableHead>{t("abandoned.table.product")}</TableHead>
                    <TableHead numeric>{t("abandoned.table.basket")}</TableHead>
                    <TableHead>{t("table.status")}</TableHead>
                    {showAssignee && <TableHead>{t("abandoned.assignee")}</TableHead>}
                    <TableHead>{t("abandoned.left")}</TableHead>
                    <TableHead className="w-px">
                      <span className="sr-only">{common("table.actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.rows.map((checkout) => (
                    <DesktopRow key={checkout.id} {...rowProps(checkout)} />
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={page} totalPages={Math.max(1, Math.ceil(list.total / PAGE_SIZE))} total={list.total} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </>
        )}
      </Card>

      {open && (
        <CheckoutPanel
          key={open.id}
          checkout={open}
          members={members}
          canManage={canManage}
          canOrder={canOrder}
          busy={busy}
          onContact={(channel) => contact(open, channel)}
          onChange={(changes) => void act(() => updateAbandonedOrder(open.id, changes), common("feedback.updated"))}
          onDelete={() => void remove(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

export default function AbandonedOrdersPageApp() {
  return (
    <RequireAuth>
      <DashboardPage>
        <AbandonedOrdersView />
      </DashboardPage>
    </RequireAuth>
  );
}
