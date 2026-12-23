/**
 * Which sound the dashboard makes for each notification, chosen in this
 * browser: one of ours, the member's own file, or none. Their file stays in
 * this browser.
 */

import type { PushEvent } from "../../../../cod-shared/push/model";

/** Ours: files in `public/sounds`, except the bell, which needs none and stands in for one that cannot be read. */
export const SOUNDS = ["money", "pop", "phone", "bell"] as const;
export type Sound = (typeof SOUNDS)[number] | "own" | "none";

const USUAL: Readonly<Record<PushEvent, Sound>> = {
  "order.created": "money",
  "order.assigned": "pop",
  "order.callback_due": "phone",
  "shipment.delivery_failed": "pop",
  "shipment.returned": "pop",
  "review.submitted": "pop",
  "stock.low": "pop",
  "checkout.abandoned": "none",
};

export const OWN_MAX_SECONDS = 5;
const OWN_MAX_BYTES = 2 * 1024 * 1024;
const CHOICES = "bell-sounds";
const OWN = "own-sounds";

interface Choice {
  sound: Sound;
  own?: { name: string; at: number };
}

function choices(): Partial<Record<PushEvent, Choice>> {
  try {
    return (JSON.parse(localStorage.getItem(CHOICES) ?? "{}") as Partial<Record<PushEvent, Choice>> | null) ?? {};
  } catch {
    return {};
  }
}

export function choiceOf(event: PushEvent): Choice {
  const choice = choices()[event];
  const known = choice && (choice.sound === "own" ? choice.own : choice.sound === "none" || SOUNDS.includes(choice.sound));
  return known ? choice : { ...choice, sound: USUAL[event] };
}

function choose(event: PushEvent, choice: Choice): void {
  localStorage.setItem(CHOICES, JSON.stringify({ ...choices(), [event]: choice }));
}

/** Choosing another keeps the member's own file, to come back to. */
export function chooseSound(event: PushEvent, sound: Sound): void {
  choose(event, { ...choices()[event], sound });
}

const decoded = (bytes: ArrayBuffer): Promise<AudioBuffer> => new OfflineAudioContext(1, 1, 44_100).decodeAudioData(bytes);

const ownAddress = (event: PushEvent) => `/own-sound/${event}`;

/** Keep the member's file as this notification's sound, or say why it cannot be one. */
export async function keepOwnSound(event: PushEvent, file: File): Promise<"kept" | "unreadable" | "too_long"> {
  if (file.size > OWN_MAX_BYTES) return "too_long";
  const sound = await file.arrayBuffer().then(decoded).catch(() => null);
  if (!sound || sound.duration === 0) return "unreadable";
  if (sound.duration > OWN_MAX_SECONDS + 0.1) return "too_long";
  await (await caches.open(OWN)).put(ownAddress(event), new Response(file));
  choose(event, { sound: "own", own: { name: file.name, at: Date.now() } });
  return "kept";
}

const read = new Map<string, Promise<AudioBuffer | null>>();

/** The sound itself, read once; null for the bell. */
export function soundFor(event: PushEvent): Promise<AudioBuffer | null> {
  const { sound, own } = choiceOf(event);
  if (sound === "bell" || sound === "none") return Promise.resolve(null);
  const key = sound === "own" ? `${event} ${own?.at}` : sound;
  const known = read.get(key);
  if (known) return known;
  const reading = (async () => {
    const answer = sound === "own" ? await (await caches.open(OWN)).match(ownAddress(event)) : await fetch(`/sounds/${sound}.mp3`);
    if (!answer?.ok) throw new Error(`No sound at ${key}`);
    return decoded(await answer.arrayBuffer());
  })().catch(() => {
    read.delete(key);
    return null;
  });
  read.set(key, reading);
  return reading;
}
