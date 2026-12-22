/**
 * Keeping this browser and the store agreed on whether it takes
 * notifications, and for whom. What was last agreed is kept in the browser:
 * without it, a subscription the browser replaced and one the member removed
 * from another device would look the same.
 */

import type { Locale } from "@/i18n/config";
import { myDevices, registerDevice, removeDevice, type PushDeviceView } from "./api";
import { currentSubscription, deviceName, pushSupport, subscribe, unsubscribe } from "./browser";

const AGREED = "push-device";
const CHECKED = "push-checked";
const SIGN_OUT_WAIT_MS = 3000;

interface Agreed {
  userId: string;
  deviceId: string;
  fingerprint: string;
  language: Locale;
}

function readAgreed(): Agreed | null {
  try {
    const saved = JSON.parse(localStorage.getItem(AGREED) ?? "null") as Agreed | null;
    return saved?.userId && saved.deviceId && saved.fingerprint ? saved : null;
  } catch {
    return null;
  }
}

function remember(agreed: Agreed | null): void {
  try {
    if (agreed) localStorage.setItem(AGREED, JSON.stringify(agreed));
    else localStorage.removeItem(AGREED);
  } catch {
    /* storage unavailable: it is agreed again from Profile */
  }
}

/** Ask, subscribe and register. Null when the person did not allow it. Call it from their click. `ended`: this browser's device the push service gave up on, whose subscription is never used again. */
export async function turnOn(userId: string, language: Locale, publicKey: string, ended?: string): Promise<PushDeviceView | null> {
  if ((await Notification.requestPermission()) !== "granted") return null;
  if (ended) await unsubscribe();
  return register(userId, language, publicKey, ended);
}

async function register(userId: string, language: Locale, publicKey: string, replaces?: string): Promise<PushDeviceView> {
  const device = await registerDevice(await subscribe(publicKey), deviceName(), language, replaces);
  remember({ userId, deviceId: device.id, fingerprint: device.fingerprint, language });
  return device;
}

export async function turnOff(deviceId: string): Promise<void> {
  await removeDevice(deviceId);
  remember(null);
  await unsubscribe();
}

/** Before signing out: whoever uses this browser next must not read this member's orders. It never holds the sign-out back. */
export async function forgetOnSignOut(): Promise<void> {
  const agreed = readAgreed();
  if (!agreed) return;
  remember(null);
  const forgotten = Promise.allSettled([removeDevice(agreed.deviceId), unsubscribe()]);
  await Promise.race([forgotten, new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS))]);
}

/**
 * Once per tab, for a browser that takes notifications: register again a
 * subscription the browser replaced or ended, follow a change of language,
 * and stop for one removed elsewhere or left by another member.
 */
export async function keepAgreed(userId: string, language: Locale): Promise<void> {
  const agreed = readAgreed();
  if (!agreed) return;
  if (agreed.userId !== userId) {
    remember(null);
    await unsubscribe();
    return;
  }
  const checked = `${userId} ${language}`;
  if (sessionStorage.getItem(CHECKED) === checked) return;
  if (pushSupport() !== "ready" || Notification.permission !== "granted") return;

  const { publicKey, devices } = await myDevices();
  const known = devices.find((device) => device.fingerprint === agreed.fingerprint);
  if (!known) {
    remember(null);
    await unsubscribe();
    return;
  }
  const current = await currentSubscription();
  if (!known.enabled) await unsubscribe();
  if (!known.enabled || current?.fingerprint !== agreed.fingerprint || current.publicKey !== publicKey || agreed.language !== language) {
    await register(userId, language, publicKey, known.id);
  }
  sessionStorage.setItem(CHECKED, checked);
}
