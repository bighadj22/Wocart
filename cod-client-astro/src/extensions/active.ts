/**
 * Which of the extensions built into this dashboard are on: the owner turns
 * each on or off, and one that is off has no sidebar link, page or panel. The
 * server refuses an extension that is off by itself; this only keeps what
 * would not work out of sight. The answer is kept for the tab, so the sidebar
 * does not change as pages open.
 */
import { useEffect, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/api";
import { EXTENSIONS } from "./index";

const KEPT = "wocart.extensions.on";
const NONE: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
let known: ReadonlySet<string> | null = null;
let asking: Promise<void> | null = null;

function kept(): ReadonlySet<string> | null {
  try {
    const keys: unknown = JSON.parse(window.sessionStorage.getItem(KEPT) ?? "null");
    return Array.isArray(keys) ? new Set(keys.filter((key) => typeof key === "string")) : null;
  } catch {
    return null;
  }
}

function learn(keys: ReadonlySet<string>) {
  known = keys;
  try {
    window.sessionStorage.setItem(KEPT, JSON.stringify([...keys]));
  } catch {}
  for (const listener of listeners) listener();
}

/** Asks the server again: after the owner turned one on or off, and once for each page. */
export function refreshActiveExtensions(): Promise<void> {
  asking = apiFetch<{ data: string[] }>("/api/extensions/active").then(
    ({ data }) => learn(new Set(data)),
    () => {
      if (known === null) learn(kept() ?? new Set(EXTENSIONS.map(({ passport }) => passport.key)));
    },
  );
  return asking;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => (EXTENSIONS.length === 0 ? NONE : (known ??= kept()));

/** The keys of the extensions that are on; null until it is known. */
export function useActiveExtensions(): ReadonlySet<string> | null {
  const active = useSyncExternalStore(subscribe, read, () => null);
  useEffect(() => {
    if (EXTENSIONS.length > 0 && asking === null) void refreshActiveExtensions();
  }, []);
  return active;
}
