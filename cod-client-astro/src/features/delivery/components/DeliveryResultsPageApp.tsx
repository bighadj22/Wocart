import { useEffect, useMemo, useState } from "react";
import { Clock, PackageCheck, Send, Truck, Undo2 } from "lucide-react";
import { LoadedPart } from "@/components/LoadedPart";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Card, EmptyState, FilterPill, PageHeader, Select, StatStrip } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { getDeliveryResults } from "@/features/delivery/api";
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
  type ResultSums,
  type ResultsView,
  type ResultWindow,
} from "@/features/delivery/results";
import { useLoaded } from "@/hooks/use-loaded";
import { useLocale, useT } from "@/i18n/react";
import { wilayaLabel } from "@/lib/places";
import { deliveredRateOf, returnedRateOf } from "../../../../../cod-shared/orders/delivery-record";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";

interface PartProps {
  results: DeliveryResult[];
  view: ResultsView;
  onChange: (next: Partial<ResultsView>) => void;
}

function Totals({ sums }: { sums: ResultSums }) {
  const t = useT("delivery_results");
  const locale = useLocale();
  const tag = locale === "ar" ? "ar-DZ" : `${locale}-DZ`;
  const ended = sums.delivered + sums.returned;
  const success = deliveredRateOf(sums);
  const returned = returnedRateOf(sums);
  return (
    <StatStrip
      items={[
        { label: t("stats.sent"), value: sums.sent.toLocaleString(tag), hint: t("stats.on_the_way", { count: sums.onTheWay }), icon: Send },
        { label: t("stats.success"), value: success === null ? "—" : `${success}%`, hint: ended === 0 ? t("stats.none_ended") : t("stats.of_ended", { count: ended }), icon: PackageCheck },
        { label: t("stats.returned"), value: sums.returned.toLocaleString(tag), hint: returned === null ? t("stats.none_ended") : t("stats.returned_share", { rate: returned }), icon: Undo2 },
        { label: t("stats.days"), value: sums.averageDays === null ? "—" : sums.averageDays.toLocaleString(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), hint: t("stats.days_hint"), icon: Clock },
      ]}
    />
  );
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
function Results({ results, view: { carrier, wilaya }, onChange }: PartProps) {
  const t = useT("delivery_results");
  const locale = useLocale();
  if (results.length === 0) {
    return (
      <Card>
        <EmptyState icon={<Truck />} title={t("empty_title")} description={t("empty_description")} />
      </Card>
    );
  }
  const carriers = rowsOf(ofWilaya(results, wilaya), carrierKey, (result) => result.carrierName);
  const wilayas = rowsOf(ofCarrier(results, carrier), wilayaKey, ({ wilayaId }) => wilayaLabel(wilayaId, null, locale) ?? t("no_wilaya"));
  return (
    <div className="@container space-y-4">
      <Totals sums={sumsOf(ofWilaya(ofCarrier(results, carrier), wilaya))} />
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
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
        <Select aria-label={t("period")} value={String(days)} onChange={(event) => change({ days: Number(event.currentTarget.value) as ResultWindow })} variant="pill" wrapperClassName="inline-flex">
          {RESULT_WINDOWS.map((window) => (
            <option key={window} value={window}>
              {t("range", { count: window })}
            </option>
          ))}
        </Select>
        {!loaded.failed && loaded.data && loaded.data.results.length > 0 && <Filters {...partOf(loaded.data.results)} />}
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
    <DashboardPage>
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
