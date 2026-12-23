import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { ExtensionPanels } from "@/extensions/panels";
import { useNavSections } from "@/components/layout/nav";
import { LoadedPart } from "@/components/LoadedPart";
import { DashboardPage } from "@/components/layout/page";
import { Alert, LinkButton, PageHeader, Tabs } from "@/components/ui";
import { useLoaded } from "@/hooks/use-loaded";
import { useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { getOrderActivity, getStoreMoney, getToDo } from "@/features/dashboard/api";
import { DaysCard } from "@/features/dashboard/components/DaysCard";
import { FigureTiles } from "@/features/dashboard/components/FigureTiles";
import { MoneyCard } from "@/features/dashboard/components/MoneyCard";
import { QueuesCard } from "@/features/dashboard/components/QueuesCard";
import { RecentOrdersCard } from "@/features/dashboard/components/RecentOrdersCard";
import { SuccessCard } from "@/features/dashboard/components/SuccessCard";
import { ToDoCard } from "@/features/dashboard/components/ToDoCard";
import { WeekCard } from "@/features/dashboard/components/WeekCard";
import { ACTIVITY_WINDOWS, tasksOf, type ActivityWindow } from "@/features/dashboard/model";
import { getOrderStageCounts, listOrders } from "@/features/orders/api";

const orderCounts = () => getOrderStageCounts();
/** A cell of the page: its card fills it, as tall as the one beside it. */
const CELL = "min-w-0 [&>div]:h-full";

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

      <LoadedPart of={tasks} height="h-36">
        {(waiting) => <ToDoCard tasks={waiting} />}
      </LoadedPart>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
        <Tabs label={t("performance.period")} value={String(range)} onChange={(days) => setRange(Number(days) as ActivityWindow)} items={ACTIVITY_WINDOWS.map((days) => ({ key: String(days), label: t("performance.days", { count: days }) }))} />
        {comparable && <span className="text-[13px] text-muted-foreground">{t("performance.compared", { count: range })}</span>}
      </div>

      <FigureTiles activity={activity} money={seesMoney ? money : null} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className={`${CELL} lg:col-span-4`}>
          <LoadedPart of={counts} height="h-[370px]">
            {(stages) => <SuccessCard counts={stages} href={canScope(identity, SCOPES.DELIVERY_READ) ? "/delivery/results" : undefined} />}
          </LoadedPart>
        </div>
        <div className={`${CELL} lg:col-span-8`}>
          <LoadedPart of={activity} height="h-[370px]">
            {(orders) => <DaysCard activity={orders} money={money.data} />}
          </LoadedPart>
        </div>
        <div className={`${CELL} ${seesMoney ? "lg:col-span-7" : "lg:col-span-6"}`}>
          <LoadedPart of={activity} height="h-80">
            {(orders) => <WeekCard byTime={orders.byTime} />}
          </LoadedPart>
        </div>
        {seesMoney && (
          <div className={`${CELL} lg:col-span-5`}>
            <LoadedPart of={money} height="h-80">
              {(sums) => <MoneyCard money={sums} />}
            </LoadedPart>
          </div>
        )}
        <div className={`${CELL} ${seesMoney ? "lg:col-span-5" : "lg:col-span-6"}`}>
          <LoadedPart of={counts} height="h-80">
            {(stages) => <QueuesCard counts={stages} />}
          </LoadedPart>
        </div>
        {seesOrders && (
          <div className={`${CELL} ${seesMoney ? "lg:col-span-7" : "lg:col-span-12"}`}>
            <LoadedPart of={recent} height="h-80">
              {(orders) => <RecentOrdersCard orders={orders} mayCreate={mayCreate} />}
            </LoadedPart>
          </div>
        )}
      </div>
      <ExtensionPanels place="home" />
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
      <DashboardPage wide>
        <HomeOrFirstPage />
      </DashboardPage>
    </RequireAuth>
  );
}
