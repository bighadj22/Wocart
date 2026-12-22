import { useEffect, useState, useSyncExternalStore } from "react";
import { Bell as BellIcon, BellRing, PhoneCall, ShoppingBag, UserRoundCheck, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { formatMoney } from "@/features/orders/model";
import { DropdownLink, DropdownMenu, DropdownSeparator } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { relativeTime } from "@/lib/relative-time";
import { currentBell, keepBell, markSeen, unreadOf, watchBell, type RecentNotice } from "./notices";
import { playSound, readyOnFirstPress, setSound, soundIsOn } from "./sound";

const LOOKS = {
  "order.created": { icon: ShoppingBag, text: "bell.order_created" },
  "order.assigned": { icon: UserRoundCheck, text: "bell.order_assigned" },
  "order.callback_due": { icon: PhoneCall, text: "bell.order_callback" },
} as const satisfies Record<RecentNotice["type"], { icon: LucideIcon; text: string }>;

function useMemberWithOrders(): string | undefined {
  const identity = useIdentity();
  return canScope(identity, "orders:read") || canScope(identity, "orders:read_assigned") ? identity?.user.id : undefined;
}

/** Keeps the bell and its sound going for the whole page. Shows nothing. */
export function BellKeeper() {
  const userId = useMemberWithOrders();
  useEffect(() => {
    if (!userId) return;
    const stopReady = readyOnFirstPress();
    const stopBell = keepBell(userId);
    return () => {
      stopReady();
      stopBell();
    };
  }, [userId]);
  return null;
}

export function NotificationBell() {
  const t = useT("navigation");
  const userId = useMemberWithOrders();
  const unread = unreadOf(useSyncExternalStore(watchBell, currentBell));
  if (!userId) return null;
  return (
    <DropdownMenu
      triggerLabel={unread > 0 ? t("bell.label_new", { count: unread }) : t("bell.label")}
      triggerClassName="relative grid size-9 place-items-center rounded-full bg-card text-foreground shadow-card transition-colors hover:bg-subtle aria-expanded:bg-subtle"
      menuClassName="w-[min(22rem,calc(100vw-1rem))]"
      trigger={
        <>
          <BellIcon size={17} aria-hidden="true" />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -end-1 -top-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-none text-destructive-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </>
      }
    >
      <BellPanel />
    </DropdownMenu>
  );
}

function takesThemHere(): boolean {
  try {
    return localStorage.getItem("push-device") !== null;
  } catch {
    return false;
  }
}

function BellPanel() {
  const t = useT("navigation");
  const locale = useLocale();
  const { notices } = useSyncExternalStore(watchBell, currentBell);
  const [seenBefore] = useState(() => currentBell().seen);
  const [sound, setSoundState] = useState(soundIsOn);
  useEffect(markSeen, [notices]);

  function toggleSound() {
    setSound(!sound);
    setSoundState(!sound);
    if (!sound) void playSound();
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2 ps-2.5">
        <p className="text-sm font-semibold text-foreground">{t("bell.label")}</p>
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={sound}
          onClick={toggleSound}
          className="flex min-h-9 items-center gap-1.5 rounded-[11px] px-2.5 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:bg-foreground/[0.06] pointer-coarse:min-h-10"
        >
          {sound ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
          {t(sound ? "bell.sound_on" : "bell.sound_off")}
        </button>
      </div>
      <DropdownSeparator />
      {notices.length === 0 && <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">{t("bell.empty")}</p>}
      <div className="-mx-1.5 max-h-[min(19rem,calc(100dvh-14rem))] overflow-y-auto overscroll-contain px-1.5">
        {notices.map((notice) => {
          const { icon: Icon, text } = LOOKS[notice.type];
          return (
            <DropdownLink key={notice.id} href={`/orders/${encodeURIComponent(notice.order.id)}`} className="py-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                <Icon aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={`min-w-0 ${notice.sequence > seenBefore ? "font-semibold" : ""}`}>{t(text)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(notice.occurredAt, locale)}</span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  <bdi className="whitespace-nowrap">{notice.order.number}</bdi> · <bdi className="whitespace-nowrap">{formatMoney(Number(notice.order.total.amount), locale)}</bdi>
                </span>
              </span>
              {notice.sequence > seenBefore && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-destructive" />}
            </DropdownLink>
          );
        })}
      </div>
      <DropdownSeparator />
      <DropdownLink href="/profile#notifications">
        <BellRing aria-hidden="true" />
        {t(takesThemHere() ? "bell.settings" : "bell.turn_on")}
      </DropdownLink>
    </>
  );
}
