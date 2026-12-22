/**
 * The dashboard's own sound for a notification, once however many tabs are
 * open. Browsers play it only after the person has pressed something on the
 * page; a phone that takes notifications rings by itself.
 */

const CHOICE = "bell-sound";
const RUNG = "bell-rung";
const RUNG_KEPT = 30;
/** Another tab may read what this one saved only a moment later; until then, a lock held for the event says that it rang. */
const RUNG_HELD_MS = 5000;
/** Chrome takes a third of a second to start a computer's audio; `sw.js` waits longer than this for the answer. */
const START_WAIT_MS = 1000;
/** Two notes of a small bell: when each starts, in seconds, and its pitch. */
const NOTES = [
  [0, 1318.5],
  [0.16, 1760],
] as const;
const LASTS = 1.1;

let audio: AudioContext | null = null;
let quietAt = 0;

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

/** Whether this device's own notifications make the sound: a phone or tablet that takes them. */
export function deviceRings(): boolean {
  const handheld = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return handheld && saved("push-device") !== null && "Notification" in window && Notification.permission === "granted";
}

async function started(): Promise<AudioContext | null> {
  if (!("AudioContext" in window) || navigator.userActivation?.hasBeenActive === false) return null;
  audio ??= new AudioContext();
  if (audio.state !== "running") await Promise.race([audio.resume(), new Promise((resolve) => setTimeout(resolve, START_WAIT_MS))]);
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
    if (soundIsOn()) void started().then((context) => context && rest(context)).catch(() => undefined);
  };
  ["pointerdown", "keydown"].forEach((type) => addEventListener(type, ready, true));
  return stop;
}

/** False when the browser does not let the page make a sound. */
export async function playSound(): Promise<boolean> {
  const context = await started().catch(() => null);
  if (!context) return false;
  const now = context.currentTime;
  quietAt = now + LASTS;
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
  setTimeout(rest, (LASTS + 0.2) * 1000, context);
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

/** Ring once for these events, in one tab. True when the system need not ring for them: they rang, or the person turned the sound off. */
export function ring(ids: readonly string[]): Promise<boolean> {
  if (deviceRings()) return Promise.resolve(false);
  if (!soundIsOn()) return Promise.resolve(true);
  return oneTabAtATime(async () => {
    const before = await rungInAnyTab();
    const fresh = ids.filter((id) => !before.includes(id));
    if (fresh.length === 0) return true;
    if (!(await playSound())) return false;
    await rememberRung(fresh);
    return true;
  });
}
