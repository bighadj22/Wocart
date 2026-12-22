/**
 * This browser's half of notifications: whether it can take them, and its one
 * push subscription. Nothing here knows the store or who is signed in.
 */

import { base64Url, fromBase64Url } from "../../../../cod-shared/push/base64url";
import { fingerprintOf } from "../../../../cod-shared/push/model";

export type PushSupport =
  /** It can take notifications, or ask to. */
  | "ready"
  /** An iPhone or iPad: only from the Home Screen. */
  | "install_first"
  /** The person said no; only the browser's own settings can undo it. */
  | "blocked"
  | "unsupported";

const WORKER = "/sw.js";

export function isApplePhone(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export function pushSupport(): PushSupport {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isApplePhone() ? "install_first" : "unsupported";
  return Notification.permission === "denied" ? "blocked" : "ready";
}

const BROWSERS: readonly [RegExp, string][] = [
  [/Edg/, "Edge"],
  [/OPR|Opera/, "Opera"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];
const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Macintosh/, "Mac"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** What to call this device in the member's list: "Chrome · Android". */
export function deviceName(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints): string {
  const named = (list: readonly [RegExp, string][]) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = /Macintosh/.test(userAgent) && touchPoints > 1 ? "iPad" : named(SYSTEMS);
  return [named(BROWSERS), system].filter(Boolean).join(" · ") || "Browser";
}

export interface BrowserSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  fingerprint: string;
  /** The store's key it was made with. */
  publicKey: string | null;
}

async function described(subscription: PushSubscription): Promise<BrowserSubscription> {
  const key = (name: PushEncryptionKeyName) => base64Url(new Uint8Array(subscription.getKey(name)!));
  const madeWith = subscription.options.applicationServerKey;
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: key("p256dh"), auth: key("auth") },
    fingerprint: await fingerprintOf(subscription.endpoint),
    publicKey: madeWith ? base64Url(new Uint8Array(madeWith)) : null,
  };
}

const kept = async () => (await (await navigator.serviceWorker.getRegistration(WORKER))?.pushManager.getSubscription()) ?? null;

export async function currentSubscription(): Promise<BrowserSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const subscription = await kept();
  return subscription && described(subscription);
}

/** This browser's subscription for the store's key: the one it has, or a new one. */
export async function subscribe(publicKey: string): Promise<BrowserSubscription> {
  await navigator.serviceWorker.register(WORKER);
  const registration = await navigator.serviceWorker.ready;
  const current = await registration.pushManager.getSubscription();
  if (current) {
    const own = await described(current);
    if (own.publicKey === publicKey) return own;
    await current.unsubscribe();
  }
  return described(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey) }));
}

export async function unsubscribe(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  await (await kept())?.unsubscribe();
}
