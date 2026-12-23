import { useEffect, useMemo, useState } from "react";
import { Truck } from "lucide-react";
import { LoadedPart } from "@/components/LoadedPart";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Card, EmptyState, FilterPill, PageHeader, Tabs } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { getDeliveryDays, getDeliveryResults } from "@/features/delivery/api";
import { ResultDays } from "@/features/delivery/components/ResultDays";
import { ResultFigures, ResultGauge } from "@/features/delivery/components/ResultFigures";
import { ResultsTable } from "@/features/delivery/components/ResultsTable";
import {
  carrierKey,
  ofCarrier,
  ofWilaya,
  RESULT_WINDOWS,
  resultsViewFrom,
  resultsViewSearch,
  rowsOf,
  sumsOf,
  viewWithin,
  wilayaKey,
  type DeliveryResult,
  type ResultsView,
  type ResultWindow,
} from "@/features/delivery/results";
import { useLoaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { wilayaLabel } from "@/lib/places";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";

interface PartProps {
  results: DeliveryResult[];
  view: ResultsView;
  onChange: (next: Partial<ResultsView>) => void;
}

/** The carriers and the wilayas parcels were sent with in these days, each one press from its own numbers. */
function Filters({ results, view, onChange }: PartProps) {
  const t = useT("delivery_results");
  const locale = useLocale();
  const carriers = rowsOf(results, carrierKey, (result) => result.carrierName).sort((a, b) => a.name.localeCompare(b.name, locale));
  const places = [...new Set(results.map((result) => result.wilayaId))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  return (
    <>
      <FilterPill label={t("carrier")} value={view.carrier} onChange={(carrier) => onChange({ carrier })}>
        <option value="">{t("all_carriers")}</option>
        {carriers.map(({ key, name }) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </FilterPill>
      <FilterPill label={t("wilaya")} value={view.wilaya} onChange={(wilaya) => onChange({ wilaya })}>
        <option value="">{t("all_wilayas")}</option>
        {places.map((wilayaId) => (
          <option key={wilayaKey({ wilayaId })} value={wilayaKey({ wilayaId })}>
            {wilayaId === null ? t("no_wilaya") : `${wilayaId} · ${wilayaLabel(wilayaId, null, locale)}`}
          </option>
        ))}
      </FilterPill>
    </>
  );
}

/** The numbers of what is chosen, each carrier in the chosen wilaya, and each wilaya of the chosen carrier. */
function Results({ results, view: { days, carrier, wilaya }, onChange }: PartProps) {
  const t = useT("delivery_results");
  const locale = useLocale();
  const any = results.length > 0;
  const sent = useLoaded(useMemo(() => (any ? () => getDeliveryDays({ days, carrier, wilaya }) : null), [any, days, carrier, wilaya]));
  if (!any) {
    return (
      <Card>
        <EmptyState icon={<Truck />} title={t("empty_title")} description={t("empty_description")} />
      </Card>
    );
  }
  const sums = sumsOf(ofWilaya(ofCarrier(results, carrier), wilaya));
  const carriers = rowsOf(ofWilaya(results, wilaya), carrierKey, (result) => result.carrierName);
  const wilayas = rowsOf(ofCarrier(results, carrier), wilayaKey, ({ wilayaId }) => wilayaLabel(wilayaId, null, locale) ?? t("no_wilaya"));
  return (
    <div className="space-y-4">
      <ResultFigures sums={sums} sent={sent} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-4">
          <ResultGauge sums={sums} sent={sent} />
        </div>
        <div className="min-w-0 lg:col-span-8 [&>div]:h-full">
          <LoadedPart of={sent} height="h-[370px]">
            {(parcels) => <ResultDays sent={parcels} />}
          </LoadedPart>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ResultsTable title={t("table.carriers")} rows={carriers} chosen={carrier} onChoose={(key) => onChange({ carrier: key })} isDriver={(key) => key.startsWith("driver:")} />
        <ResultsTable title={t("table.wilayas")} rows={wilayas} chosen={wilaya} onChoose={(key) => onChange({ wilaya: key })} />
      </div>
    </div>
  );
}

function DeliveryResultsScreen() {
  const t = useT("delivery_results");
  const [view, setView] = useState<ResultsView>(() => resultsViewFrom(window.location.search));
  const { days } = view;
  const loaded = useLoaded(useMemo(() => () => getDeliveryResults(days), [days]));
  const change = (next: Partial<ResultsView>) => setView((current) => ({ ...current, ...next }));
  const partOf = (results: DeliveryResult[]) => ({ results, view: viewWithin(view, results), onChange: change });

  useEffect(() => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${resultsViewSearch(view)}`);
  }, [view]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs label={t("period")} value={String(days)} onChange={(window) => change({ days: Number(window) as ResultWindow })} items={RESULT_WINDOWS.map((window) => ({ key: String(window), label: t("days", { count: window }) }))} />
        {!loaded.failed && loaded.data && loaded.data.results.length > 0 && (
          <>
            <Filters {...partOf(loaded.data.results)} />
            <span className="ms-1 text-[13px] text-muted-foreground">{t("compared", { count: days })}</span>
          </>
        )}
      </div>
      <LoadedPart of={loaded} height="h-96">
        {({ results }) => <Results {...partOf(results)} />}
      </LoadedPart>
    </div>
  );
}

function Gated() {
  const t = useT("delivery_results");
  const auth = useT("auth");
  const reads = canScope(useIdentity(), SCOPES.DELIVERY_READ);
  return (
    <DashboardPage wide>
      <PageHeader title={t("page_title")} subtitle={t("page_subtitle")} />
      {reads ? (
        <DeliveryResultsScreen />
      ) : (
        <Alert role="alert" tone="critical">
          {auth("no_access")}
        </Alert>
      )}
    </DashboardPage>
  );
}

export default function DeliveryResultsPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
