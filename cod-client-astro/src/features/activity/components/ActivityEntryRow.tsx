import { FileText, Inbox, LayoutGrid, Receipt, Shield, Sparkles, Tag, Truck, Users, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui";
import { storeClock } from "@/features/confirmation/model";
import { MemberAvatar } from "@/features/team/components/MemberAvatar";
import { ACTIVITY_ENTITIES, type ActivityArea, type ActivityEntityType } from "../../../../../cod-shared/activity/actions";
import { actionLabel, activityDetail, byAgent, listed, nameOf, type Words } from "../detail";
import { pageOf, type ActivityEntry } from "../model";

/** How many names or details of what was done at once are written out before "+N others". */
const WRITTEN_OUT = 3;

const AREA_ICON: Record<ActivityArea, LucideIcon> = { orders: Inbox, customers: Users, products: Tag, delivery: Truck, money: Receipt, store: FileText, team: Shield, apps: LayoutGrid };

function AreaMark({ entityType }: { entityType: string }) {
  const Icon = AREA_ICON[ACTIVITY_ENTITIES[entityType as ActivityEntityType] ?? "apps"];
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground">
      <Icon size={15} aria-hidden="true" />
    </span>
  );
}

/**
 * What a member did, to what, what it changed, and when. Beside other members
 * their photo and name say who; on their own page the part of the store does.
 */
export function ActivityEntryRow({ entry, words, alone }: { entry: ActivityEntry; words: Words; alone: boolean }) {
  const { activity, locale } = words;
  const [first] = entry.logs;
  const touched = [...new Map(entry.logs.map((log) => [log.entityId, log])).values()].flatMap((log) => {
    const name = nameOf(log, words);
    return name ? [{ id: log.entityId, name, href: pageOf(log) }] : [];
  });
  const details = [...new Set(entry.logs.flatMap((log) => activityDetail(log, words) ?? []))];
  const others = (all: readonly unknown[]) => (all.length > WRITTEN_OUT ? ` ${activity("detail.others", { count: all.length - WRITTEN_OUT })}` : "");

  return (
    <li className="flex gap-3 px-4 py-3">
      {alone ? <AreaMark entityType={first.entityType} /> : <MemberAvatar userId={first.actorId} name={first.actorName} className="size-9 text-xs" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground [overflow-wrap:anywhere]">
          {actionLabel(first, words)}
          {touched.slice(0, WRITTEN_OUT).map(({ id, name, href }, index) => (
            <span key={id}>
              {index === 0 ? " " : locale === "ar" ? "، " : ", "}
              {href ? (
                <a href={href} className="inline-block max-w-full font-semibold underline-offset-4 hover:underline">
                  <bdi>{name}</bdi>
                </a>
              ) : (
                <bdi className="inline-block max-w-full font-semibold">{name}</bdi>
              )}
            </span>
          ))}
          {others(touched)}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {!alone && <bdi className="font-medium">{first.actorName}</bdi>}
          {!alone && details.length > 0 && " · "}
          {details.length > 0 && <span data-detail>{listed(details.slice(0, WRITTEN_OUT), locale) + others(details)}</span>}
          {byAgent(first) && (
            <Badge tone="neutral" className="ms-1.5">
              <Sparkles size={11} aria-hidden="true" />
              <span className="ms-1">{activity("by_agent")}</span>
            </Badge>
          )}
        </p>
      </div>
      <time dateTime={first.createdAt} title={storeClock(first.createdAt, locale, true)} className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
        {storeClock(first.createdAt, locale)}
      </time>
    </li>
  );
}
