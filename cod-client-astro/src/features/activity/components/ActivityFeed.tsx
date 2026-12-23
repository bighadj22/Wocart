import { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import { Alert, Button, Card, EmptyState, FilterPill, ListToolbar, SearchInput, TableSkeleton } from "@/components/ui";
import { MemberAvatar } from "@/features/team/components/MemberAvatar";
import { listAllTeamMembers } from "@/features/team/api";
import { useCursorPage } from "@/hooks/use-cursor-page";
import { useSettled } from "@/hooks/use-settled";
import { useLocale, useT } from "@/i18n/react";
import { formatStoreDay, storeDay } from "@/lib/store-time";
import { ACTIVITY_AREAS, type ActivityArea } from "../../../../../cod-shared/activity/actions";
import { listActivity } from "../api";
import type { Words } from "../detail";
import { activityDays, activityViewFrom, activityViewSearch, isNarrowed, nearDay, PERIODS, periodOf, WHOLE_LOG, type ActivityView, type Period } from "../model";
import { ActivityEntryRow } from "./ActivityEntryRow";

function useWords(): Words {
  return {
    locale: useLocale(),
    activity: useT("activity"),
    apps: useT("apps"),
    common: useT("common"),
    confirmation: useT("confirmation"),
    delivery: useT("delivery"),
    orders: useT("orders"),
    products: useT("products"),
    team: useT("team"),
  };
}

/** The members the log can be narrowed to; none until they are read. */
function useMembers(wanted: boolean) {
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (wanted) listAllTeamMembers().then(setMembers, () => setMembers([]));
  }, [wanted]);
  return members;
}

/**
 * What the team did in the store, newest first, by day. The whole store's
 * keeps what it is narrowed to in the page's address; with `memberId` it is
 * one member's, as part of their page.
 */
export function ActivityFeed({ memberId }: { memberId?: string }) {
  const words = useWords();
  const { activity: t, common, locale } = words;
  const alone = memberId !== undefined;
  const members = useMembers(!alone);
  const [view, setView] = useState<ActivityView>(() => (alone ? WHOLE_LOG : activityViewFrom(window.location.search)));
  const search = useSettled(view.search).trim();
  const { area, when } = view;
  const actorId = memberId ?? view.who;

  const fetchPage = useCallback(
    (before: string | null) => listActivity({ actorId, area: area || undefined, search, ...periodOf(when, storeDay()) }, before),
    [actorId, area, search, when],
  );
  const { rows, loading, error, more, retry } = useCursorPage(fetchPage);

  useEffect(() => {
    if (!alone) window.history.replaceState(window.history.state, "", `${window.location.pathname}${activityViewSearch(view)}`);
  }, [alone, view]);

  const change = (next: Partial<ActivityView>) => setView((current) => ({ ...current, ...next }));
  const narrowed = isNarrowed(view);
  const today = storeDay();

  return (
    <Card flush title={alone ? t("page_title") : undefined}>
      <ListToolbar>
        <SearchInput value={view.search} onChange={(value) => change({ search: value })} placeholder={t("search_placeholder")} className="basis-full sm:basis-72" />
        {members.length > 0 && (
          <FilterPill label={t("filters.who")} value={view.who} onChange={(who) => change({ who })} mark={(id) => id && <MemberAvatar userId={id} name={members.find((member) => member.id === id)?.name ?? ""} className="size-5 text-[10px]" />}>
            <option value="">{t("filters.everyone")}</option>
            {members.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </FilterPill>
        )}
        <FilterPill label={t("filters.area")} value={area} onChange={(value) => change({ area: value as ActivityArea | "" })}>
          <option value="">{t("filters.every_area")}</option>
          {ACTIVITY_AREAS.map((one) => (
            <option key={one} value={one}>
              {t(`areas.${one}`)}
            </option>
          ))}
        </FilterPill>
        <FilterPill label={t("filters.when")} value={when} onChange={(value) => change({ when: value as Period | "" })}>
          <option value="">{t("filters.any_time")}</option>
          {PERIODS.map((one) => (
            <option key={one} value={one}>
              {t(`when.${one}`)}
            </option>
          ))}
        </FilterPill>
        {narrowed && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setView(WHOLE_LOG)}>
            {common("clear_filters")}
          </Button>
        )}
      </ListToolbar>

      {error !== null && (
        <Alert role="alert" tone="critical" className="m-2">
          <div className="flex-1">
            <p className="font-semibold">{t("load_error")}</p>
            <button type="button" onClick={retry} className="mt-3 text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </div>
        </Alert>
      )}

      {rows === null ? (
        error === null && <TableSkeleton columns={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<History />} title={narrowed ? common("no_results_found") : t("empty.title")} description={narrowed ? undefined : t("empty.description")} />
      ) : (
        <div aria-busy={loading} className="border-t border-border">
          {activityDays(rows).map(({ day, entries }) => {
            const near = nearDay(day, today);
            return (
              <section key={day} aria-label={near ? t(near) : formatStoreDay(day, locale)}>
                <h3 className="bg-subtle px-4 py-2 text-xs font-semibold text-muted-foreground">{near ? t(near) : formatStoreDay(day, locale)}</h3>
                <ul className="divide-y divide-border">
                  {entries.map((entry) => (
                    <ActivityEntryRow key={entry.id} entry={entry} words={words} alone={alone} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {more && (
        <div className="flex justify-center border-t border-border p-3">
          <Button type="button" variant="secondary" onClick={more} disabled={loading}>
            {t("older")}
          </Button>
        </div>
      )}
    </Card>
  );
}
