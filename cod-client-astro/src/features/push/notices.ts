/**
 * What the bell knows, for the whole page: the member's latest notifications
 * and up to where they have looked, shared by every tab of this browser.
 */

import type { RecentNotice, RecentNotices } from "../../../../cod-shared/push/recent";
import { apiFetch } from "@/lib/api";
import { isPushEvent } from "../../../../cod-shared/push/model";
import { ring } from "./sound";

export type { RecentNotice };

const SHOWN = 20;
const POLL_MS = 60_000;
const SEEN = "bell-seen";
const POLLED = "bell-polled";

export interface Bell {
  notices: readonly RecentNotice[];
  /** The Sequence up to which the member has looked. */
  seen: number;
}

const EMPTY: Bell = { notices: [], seen: 0 };
let bell = EMPTY;
let cursor: number | null = null;
let member = "";
let asking: Promise<void> | null = null;
let askAgain = false;
const listeners = new Set<() => void>();

export const currentBell = () => bell;
export const unreadOf = ({ notices, seen }: Bell) => notices.filter((notice) => notice.sequence > seen).length;
export function watchBell(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function change(next: Partial<Bell>): void {
  bell = { ...bell, ...next };
  listeners.forEach((listener) => listener());
}

const seenKey = () => `${SEEN}:${member}`;
function savedSeen(): number | null {
  try {
    const value = localStorage.getItem(seenKey());
    return value === null ? null : Number(value) || 0;
  } catch {
    return null;
  }
}
function saveSeen(seen: number): void {
  try {
    localStorage.setItem(seenKey(), String(seen));
  } catch {
    /* storage unavailable: it lasts as long as the page */
  }
  change({ seen });
}

export function markSeen(): void {
  const newest = bell.notices[0]?.sequence ?? 0;
  if (newest > bell.seen) saveSeen(newest);
}

async function ask(): Promise<void> {
  const whose = member;
  const first = cursor === null;
  const { data } = await apiFetch<{ data: RecentNotices }>(`/api/push/recent?after=${cursor ?? 0}`);
  if (whose !== member) return;
  cursor = data.cursor;
  const known = new Set(bell.notices.map((notice) => notice.id));
  const fresh = data.notices.filter((notice) => !known.has(notice.id));
  if (fresh.length > 0) change({ notices: [...fresh, ...bell.notices].slice(0, SHOWN) });
  const seen = savedSeen();
  if (seen === null || seen > data.cursor) saveSeen(data.cursor);
  else if (seen !== bell.seen) change({ seen });
  if (!first && fresh.length > 0) void ring(fresh);
}

/** Read what is new; asked for during a read, it reads once more after it. A failure is left for the next time: the bell never interrupts the work. */
export function refreshBell(): Promise<void> {
  try {
    localStorage.setItem(POLLED, String(Date.now()));
  } catch {
    /* every tab asks for itself */
  }
  if (asking) {
    askAgain = true;
    return asking;
  }
  asking = (async () => {
    do {
      askAgain = false;
      await ask().catch(() => undefined);
    } while (askAgain);
    asking = null;
  })();
  return asking;
}

/** A tab nobody looks at leaves it to another that has just asked. */
function due(): boolean {
  try {
    return !document.hidden || Date.now() - Number(localStorage.getItem(POLLED) ?? 0) >= POLL_MS - 5_000;
  } catch {
    return true;
  }
}

/** Keep the bell up to date for this member until the returned function is called. */
export function keepBell(userId: string): () => void {
  if (userId !== member) {
    member = userId;
    cursor = null;
    bell = { notices: [], seen: savedSeen() ?? 0 };
    change({});
  }
  void refreshBell();
  const timer = setInterval(() => due() && void refreshBell(), POLL_MS);
  const onVisible = () => !document.hidden && void refreshBell();
  const onStorage = (event: StorageEvent) => {
    if (event.key === seenKey()) change({ seen: savedSeen() ?? 0 });
  };
  const onMessage = (event: MessageEvent) => {
    if (event.data?.type !== "store-notification") return;
    const [answer] = event.ports;
    void ring([{ id: String(event.data.id), type: isPushEvent(event.data.event) ? event.data.event : undefined }])
      .catch(() => false)
      .then((quiet) => answer?.postMessage(quiet));
    void refreshBell();
  };
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("storage", onStorage);
  navigator.serviceWorker?.addEventListener("message", onMessage);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    removeEventListener("storage", onStorage);
    navigator.serviceWorker?.removeEventListener("message", onMessage);
  };
}
