/**
 * The dashboard's own sound for a notification, once however many tabs are
 * open. Browsers play it only after the person has pressed something on the
 * page; a phone, and Safari, ring by themselves once they take notifications.
 */

import { PUSH_EVENTS, type PushEvent } from "../../../../cod-shared/push/model";
import { choiceOf, soundFor } from "./sounds";

const CHOICE = "bell-sound";
const RUNG = "bell-rung";
const RUNG_KEPT = 30;
const RANG_AT = "bell-rang-at";
/** Many orders given at once ring once, not once each; a test always rings. */
const BURST_MS = 4000;
/** Another tab may read what this one saved only a moment later; until then, a lock held for the event says that it rang. */
const RUNG_HELD_MS = 5000;
/** Chrome takes a third of a second to start a computer's audio; `sw.js` waits longer than this for the answer. */
const START_WAIT_MS = 1000;
const READ_WAIT_MS = 1000;
/** Two notes of a small bell: when each starts, in seconds, and its pitch. */
const NOTES = [
  [0, 1318.5],
  [0.16, 1760],
] as const;
const LASTS = 1.1;

let audio: AudioContext | null = null;
let quietAt = 0;
let playing: AudioBufferSourceNode | null = null;

const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(resolve, ms, value));

function saved(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: it lasts as long as the page */
  }
}

export const soundIsOn = () => saved(CHOICE) !== "off";
export const setSound = (on: boolean) => save(CHOICE, on ? "on" : "off");

/**
 * Whether this device shows and rings every notification itself, so the page
 * does neither: a phone or tablet that takes them, and Safari, which may show
 * one without telling the page.
 */
export function deviceRings(): boolean {
  const agent = navigator.userAgent;
  const byItself = /Android|iPhone|iPad|iPod/.test(agent) || (/AppleWebKit/.test(agent) && !/Chrom/.test(agent));
  return byItself && saved("push-device") !== null && "Notification" in window && Notification.permission === "granted";
}

async function started(): Promise<AudioContext | null> {
  if (!("AudioContext" in window) || navigator.userActivation?.hasBeenActive === false) return null;
  audio ??= new AudioContext();
  if (audio.state !== "running") await Promise.race([audio.resume(), after(START_WAIT_MS, undefined)]);
  return audio.state === "running" ? audio : null;
}

/** Let the audio sleep, unless a sound is playing. */
function rest(context: AudioContext): void {
  if (context.currentTime >= quietAt) void context.suspend();
}

/** Safari lets a page make sounds later only if it made its audio during a press. */
export function readyOnFirstPress(): () => void {
  const stop = () => ["pointerdown", "keydown"].forEach((type) => removeEventListener(type, ready, true));
  const ready = () => {
    stop();
    if (!soundIsOn()) return;
    PUSH_EVENTS.forEach((event) => void soundFor(event));
    void started().then((context) => context && rest(context)).catch(() => undefined);
  };
  ["pointerdown", "keydown"].forEach((type) => addEventListener(type, ready, true));
  return stop;
}

function playBell(context: AudioContext): number {
  const now = context.currentTime;
  for (const [at, pitch] of NOTES) {
    const note = context.createOscillator();
    const volume = context.createGain();
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0, now + at);
    volume.gain.linearRampToValueAtTime(0.35, now + at + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.001, now + at + LASTS - 0.2);
    note.connect(volume).connect(context.destination);
    note.start(now + at);
    note.stop(now + at + LASTS - 0.2);
  }
  return LASTS;
}

function playRead(context: AudioContext, sound: AudioBuffer): number {
  playing?.stop();
  playing = context.createBufferSource();
  playing.buffer = sound;
  playing.connect(context.destination);
  playing.start();
  return sound.duration;
}

/** This notification's sound. False when the browser does not let the page make one. */
export async function playSound(event: PushEvent = "order.created"): Promise<boolean> {
  const [context, sound] = await Promise.all([started().catch(() => null), Promise.race([soundFor(event), after(READ_WAIT_MS, null)])]);
  if (!context) return false;
  const lasts = sound ? playRead(context, sound) : playBell(context);
  quietAt = context.currentTime + lasts;
  /* The first press may have just sent the audio to sleep, which the browser does a moment later. */
  void context.resume();
  setTimeout(rest, (lasts + 0.2) * 1000, context);
  return true;
}

function rung(): string[] {
  try {
    const ids: unknown = JSON.parse(saved(RUNG) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

function justRang(): boolean {
  const since = Date.now() - Number(saved(RANG_AT) ?? 0);
  return since >= 0 && since < BURST_MS;
}

async function rungInAnyTab(): Promise<string[]> {
  const { held = [] } = (await navigator.locks?.query()) ?? {};
  return [...rung(), ...held.flatMap(({ name }) => (name?.startsWith("bell:") ? [name.slice(5)] : []))];
}

async function rememberRung(ids: readonly string[]): Promise<void> {
  save(RUNG, JSON.stringify([...rung(), ...ids].slice(-RUNG_KEPT)));
  if (!navigator.locks) return;
  const hold = (id: string) =>
    new Promise<void>((held) => {
      void navigator.locks.request(`bell:${id}`, () => {
        held();
        return new Promise((resolve) => setTimeout(resolve, RUNG_HELD_MS));
      });
    });
  await Promise.all(ids.map(hold));
}

const oneTabAtATime = <T>(work: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request("bell", work) : work());

export interface Rung {
  id: string;
  /** None for a test. */
  type?: PushEvent | undefined;
}

/** Ring once for these events and any that come right after, in one tab, with the sound of the newest that has one. True when the system need not ring for them: they rang, or the person wants no sound. */
export function ring(events: readonly Rung[]): Promise<boolean> {
  if (deviceRings()) return Promise.resolve(false);
  if (!soundIsOn()) return Promise.resolve(true);
  return oneTabAtATime(async () => {
    const before = await rungInAnyTab();
    const fresh = events.filter(({ id }) => !before.includes(id));
    if (fresh.length === 0) return true;
    const heard = fresh.find(({ type }) => !type || choiceOf(type).sound !== "none");
    if (heard && !(heard.type && justRang())) {
      if (!(await playSound(heard.type))) return false;
      save(RANG_AT, String(Date.now()));
    }
    await rememberRung(fresh.map(({ id }) => id));
    return true;
  });
}
