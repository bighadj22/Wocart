/**
 * What the bell knows, for the whole page: the member's latest notifications
 * and up to where they have looked, shared by every tab of this browser.
 */

import type { RecentNotice, RecentNotices } from "../../../../cod-shared/push/recent";
import { apiFetch } from "@/lib/api";
import { PUSH_EVENTS, RECENT_SHOWN, isPushEvent, isTestTag } from "../../../../cod-shared/push/model";
import type { Notice, TestNotice } from "./notice-look";
import { popUp } from "./NotificationPopup";
import { deviceRings, ring } from "./sound";

const POLL_MS = 60_000;
const SEEN = "bell-seen";
const POLLED = "bell-polled";
const TESTS = "bell-tests";
const TESTS_KEPT = 5;
const TESTS_KEPT_MS = 24 * 60 * 60 * 1000;
const POPUPS = 3;
/** `sw.js` waits longer than this for the answer. */
const READ_WAIT_MS = 1000;

export interface Bell {
  notices: readonly RecentNotice[];
  /** The Sequence up to which the member has looked. */
  seen: number;
  tests: readonly TestNotice[];
}

const EMPTY: Bell = { notices: [], seen: 0, tests: [] };
let bell = EMPTY;
let cursor: number | null = null;
let member = "";
let asking: Promise<void> | null = null;
let askAgain = false;
/** Set when the member comes back to the page: what they missed is counted, not shown over it. */
let comingBack = false;
/** What was last shown over the page: each one's id, and how to take it down. */
let popups: Array<{ id: string; close: () => void }> = [];
const listeners = new Set<() => void>();

export const currentBell = () => bell;
/** Whether `notice` was still to be looked at in `then`, the bell at some moment. */
export const isNew = (notice: Notice, then: Bell) => (notice.type === "test" ? !then.tests.some(({ id, seen }) => id === notice.id && seen) : notice.sequence > then.seen);
/** Newest first. */
export const allOf = ({ notices, tests }: Bell): Notice[] => (tests.length === 0 ? [...notices] : [...notices, ...tests].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)));
export const unreadOf = (now: Bell) => allOf(now).filter((notice) => isNew(notice, now)).length;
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

const testsKey = () => `${TESTS}:${member}`;
function savedTests(): TestNotice[] {
  try {
    const tests = JSON.parse(localStorage.getItem(testsKey()) ?? "[]") as TestNotice[];
    return tests.filter(({ occurredAt }) => Date.now() - Date.parse(occurredAt) < TESTS_KEPT_MS);
  } catch {
    return [];
  }
}
function saveTests(tests: readonly TestNotice[]): void {
  try {
    localStorage.setItem(testsKey(), JSON.stringify(tests));
  } catch {
    /* storage unavailable: they last as long as the page */
  }
  change({ tests });
}
/** A test that came, or was sent to a device that shows it without telling the page. */
export function receiveTest(id: string): void {
  if (!member) return;
  const tests = savedTests();
  const test = tests.find((known) => known.id === id) ?? { id, type: "test", occurredAt: new Date().toISOString(), seen: false };
  saveTests([test, ...tests.filter((known) => known !== test)].slice(0, TESTS_KEPT));
  showOverPage([test]);
}

/** For a page being looked at: a hidden one leaves it to the system. */
function showOverPage(fresh: readonly Notice[]): void {
  if (document.hidden) return;
  const added = fresh.filter((notice) => isNew(notice, bell)).slice(0, POPUPS).reverse();
  popups = [...popups, ...added.map((notice) => ({ id: notice.id, close: popUp(notice) }))];
  popups.splice(0, popups.length - POPUPS).forEach(({ close }) => close());
}

export function markSeen(): void {
  popups.forEach(({ close }) => close());
  if (bell.tests.some(({ seen }) => !seen)) saveTests(bell.tests.map((test) => ({ ...test, seen: true })));
  const newest = bell.notices[0]?.sequence ?? 0;
  if (newest > bell.seen) saveSeen(newest);
}

async function ask(): Promise<void> {
  const whose = member;
  const first = cursor === null;
  const missed = comingBack;
  comingBack = false;
  const { data } = await apiFetch<{ data: RecentNotices }>(`/api/push/recent?after=${cursor ?? 0}&types=${PUSH_EVENTS.join(",")}`);
  if (whose !== member) return;
  cursor = data.cursor;
  const known = new Set(bell.notices.map((notice) => notice.id));
  const fresh = data.notices.filter((notice) => !known.has(notice.id));
  if (fresh.length > 0) change({ notices: [...fresh, ...bell.notices].slice(0, RECENT_SHOWN) });
  const seen = savedSeen();
  if (seen === null || seen > data.cursor) saveSeen(data.cursor);
  else if (seen !== bell.seen) change({ seen });
  if (first || fresh.length === 0) return;
  void ring(fresh);
  if (!missed && !deviceRings()) showOverPage(fresh);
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
    popups.splice(0).forEach(({ close }) => close());
    bell = { notices: [], seen: savedSeen() ?? 0, tests: savedTests() };
    change({});
  }
  void refreshBell();
  const timer = setInterval(() => due() && void refreshBell(), POLL_MS);
  const onVisible = () => {
    if (document.hidden) return;
    comingBack = true;
    void refreshBell();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === seenKey()) change({ seen: savedSeen() ?? 0 });
    if (event.key === testsKey()) change({ tests: savedTests() });
  };
  const onMessage = (event: MessageEvent) => {
    if (event.data?.type !== "store-notification") return;
    const [answer] = event.ports;
    const id = String(event.data.id);
    const rang = ring([{ id, type: isPushEvent(event.data.event) ? event.data.event : undefined }]).catch(() => false);
    const test = isTestTag(id);
    if (test) receiveTest(id);
    const read = Promise.race([refreshBell(), new Promise((resolve) => setTimeout(resolve, READ_WAIT_MS))]);
    /* A test is there to see the system's own, so it never takes its place. */
    void Promise.all([rang, read]).then(([quiet]) => answer?.postMessage({ quiet, shown: !test && document.hasFocus() && popups.some((popup) => popup.id === id) }));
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
