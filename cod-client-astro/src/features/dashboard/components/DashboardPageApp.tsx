import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { useNavSections } from "@/components/layout/nav";
import { DashboardPage } from "@/components/layout/page";
import { Alert, LinkButton, PageHeader, Select } from "@/components/ui";
import { useLoaded, type Loaded } from "@/hooks/use-loaded";
import { useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { getOrderActivity, getStoreMoney, getToDo } from "@/features/dashboard/api";
import { MoneyCard } from "@/features/dashboard/components/MoneyCard";
import { Performance } from "@/features/dashboard/components/Performance";
import { QueuesCard } from "@/features/dashboard/components/QueuesCard";
import { RecentOrdersCard } from "@/features/dashboard/components/RecentOrdersCard";
import { ToDoCard } from "@/features/dashboard/components/ToDoCard";
import { ACTIVITY_WINDOWS, tasksOf, type ActivityWindow } from "@/features/dashboard/model";
import { getOrderStageCounts, listOrders } from "@/features/orders/api";

/** One part of the page: its place while it loads, what it says, or why it cannot with a way to ask again. */
function Part<T>({ of: { data, loading, failed, reload }, height, children }: { of: Loaded<T>; height: string; children: (data: T) => ReactNode }) {
  const common = useT("common");
  if (failed) {
    return (
      <Alert role="alert" tone="critical">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span>{common("error_occurred")}</span>
          <button type="button" onClick={reload} className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4">
            <RefreshCw size={12} aria-hidden="true" />
            {common("retry")}
          </button>
        </div>
      </Alert>
    );
  }
  if (data === null) {
    return (
      <div role="status" aria-busy="true" className={`space-y-4 rounded-xl bg-card p-5 shadow-card ${height}`}>
        <div className="h-4 w-32 shimmer rounded" />
        <div className="h-7 w-48 shimmer rounded" />
      </div>
    );
  }
  return (
    <div aria-busy={loading} className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
      {children(data)}
    </div>
  );
}

const orderCounts = () => getOrderStageCounts();
const lastOrders = async () => (await listOrders({ limit: 5 })).orders;

function Home() {
  const t = useT("dashboard");
  const identity = useIdentity();
  const seesOrders = canScope(identity, SCOPES.ORDERS_READ) || canScope(identity, SCOPES.ORDERS_READ_ASSIGNED);
  const seesMoney = canScope(identity, SCOPES.FINANCE_READ);
  const mayCreate = canScope(identity, SCOPES.ORDERS_CREATE);
  const [range, setRange] = useState<ActivityWindow>(30);

  const tasks = useLoaded(useMemo(() => async () => tasksOf(...(await Promise.all([seesOrders ? getOrderStageCounts({ working: true }) : null, getToDo()]))), [seesOrders]));
  const activity = useLoaded(useMemo(() => () => getOrderActivity(range), [range]));
  const money = useLoaded(useMemo(() => (seesMoney ? () => getStoreMoney(range) : null), [seesMoney, range]));
  const counts = useLoaded(orderCounts);
  const recent = useLoaded(seesOrders ? lastOrders : null);

  const comparable = [activity.data?.previous.orders, money.data?.previous.delivered, money.data?.previous.returned].some(Boolean);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("header.title")}
        actions={
          mayCreate ? (
            <LinkButton href="/orders/new">
              <Plus size={15} aria-hidden="true" />
              {t("recent_orders.new_order")}
            </LinkButton>
          ) : undefined
        }
      />

      <Part of={tasks} height="h-36">
        {(waiting) => <ToDoCard tasks={waiting} />}
      </Part>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Select aria-label={t("performance.period")} value={String(range)} onChange={(event) => setRange(Number(event.currentTarget.value) as ActivityWindow)} variant="pill" wrapperClassName="inline-flex">
          {ACTIVITY_WINDOWS.map((days) => (
            <option key={days} value={days}>
              {t("performance.range", { count: days })}
            </option>
          ))}
        </Select>
        {comparable && <span className="text-xs text-muted-foreground">{t("performance.compared", { count: range })}</span>}
      </div>

      <Part of={activity} height="h-[370px]">
        {(orders) => <Performance activity={orders} />}
      </Part>

      {seesMoney && (
        <Part of={money} height="h-72">
          {(sums) => <MoneyCard money={sums} />}
        </Part>
      )}

      <div className={`grid grid-cols-1 items-start gap-4 ${seesOrders ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : ""}`}>
        <Part of={counts} height="h-80">
          {(stages) => <QueuesCard counts={stages} />}
        </Part>
        {seesOrders && (
          <Part of={recent} height="h-80">
            {(orders) => <RecentOrdersCard orders={orders} mayCreate={mayCreate} />}
          </Part>
        )}
      </div>
    </div>
  );
}

/** Home is for who may see it; anyone else goes to the first page they may open. */
function HomeOrFirstPage() {
  const t = useT("dashboard");
  const auth = useT("auth");
  const identity = useIdentity();
  const viewsHome = canScope(identity, SCOPES.DASHBOARD_VIEW);
  const firstPage = useNavSections()
    .flatMap((section) => section.items)
    .map((item) => item.href)
    .find((href): href is string => Boolean(href) && href !== "/dashboard");

  useEffect(() => {
    if (identity && !viewsHome && firstPage) window.location.replace(firstPage);
  }, [identity, viewsHome, firstPage]);

  if (viewsHome) return <Home />;
  if (firstPage) return null;
  return (
    <div>
      <PageHeader title={t("header.title")} />
      <Alert role="alert" tone="critical">
        {auth("no_access")}
      </Alert>
    </div>
  );
}

export default function DashboardPageApp() {
  return (
    <RequireAuth>
      <DashboardPage>
        <HomeOrFirstPage />
      </DashboardPage>
    </RequireAuth>
  );
}
