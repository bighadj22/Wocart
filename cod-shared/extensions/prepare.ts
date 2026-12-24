/**
 * What must exist in the store before an extension runs: the indexes its
 * collections declare, the Consumer that hands it events, and its schedules'
 * next runs. No step of a deploy has to remember it: whoever is about to run
 * an extension compares the declaration's fingerprint with the one prepared
 * last and, when they differ, prepares it first. Every step is idempotent, so
 * two servers doing it at once end the same.
 */
import type { EventType } from "../events/catalogue";
import { nextRun, type ScheduleTiming } from "../../wocart-extension/src/schedules";
import { ExtensionStorageError, STALE_INDEX_MS, syncExtensionIndexes } from "./storage";
import type { StorageDeclaration } from "./storage-declaration";
import { EXTENSION_KIND, extensionConsumerId, type ExtensionState } from "./state";

export interface Declaration {
  readonly key: string;
  readonly name: string;
  readonly storage: StorageDeclaration;
  readonly events: readonly EventType[];
  readonly schedules: Readonly<Record<string, ScheduleTiming>>;
}

/** How long a preparation that failed waits before it is tried again. */
export const PREPARE_RETRY_MS = 60_000;

const canonical = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, canonical(entry)])) : value;

export async function declarationFingerprint({ name, storage, events, schedules }: Declaration): Promise<string> {
  const text = JSON.stringify(canonical({ name, storage, events: [...events].sort(), schedules }));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const isPrepared = (state: ExtensionState, fingerprint: string, now: Date): boolean =>
  state.prepared === fingerprint && (state.prepareAgainAt === null || state.prepareAgainAt > now.toISOString());

export type Preparation = { readonly ok: true } | { readonly ok: false; readonly problem: string };

const UPSERT = (columns: string) =>
  `INSERT INTO extension_states (extension_key, prepared, prepare_again_at, problem) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(extension_key) DO UPDATE SET ${columns}`;

/** Prepares an extension the owner has on. A failure is kept with its reason and is tried again after a minute, not on every call. */
export async function prepareExtension(d1: D1Database, declaration: Declaration, fingerprint: string, state: ExtensionState, now: Date): Promise<Preparation> {
  const { key } = declaration;
  const at = now.toISOString();
  if (state.problem !== null && state.prepareAgainAt !== null && state.prepareAgainAt > at) return { ok: false, problem: state.problem };
  let waiting: boolean;
  try {
    waiting = (await syncExtensionIndexes(d1, key, declaration.storage, () => now)).waiting.length > 0;
  } catch (error) {
    if (!(error instanceof ExtensionStorageError)) throw error;
    await d1.prepare(UPSERT("prepare_again_at = excluded.prepare_again_at, problem = excluded.problem")).bind(key, null, new Date(now.getTime() + PREPARE_RETRY_MS).toISOString(), error.message).run();
    return { ok: false, problem: error.message };
  }
  const consumer = extensionConsumerId(key);
  const names = Object.keys(declaration.schedules);
  await d1.batch([
    declaration.events.length > 0
      ? d1
          .prepare(
            "INSERT INTO event_consumers (id, kind, name, enabled, subscription, settings, created_at, updated_at) VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?6) " +
              "ON CONFLICT(id) DO UPDATE SET name = excluded.name, subscription = excluded.subscription, updated_at = excluded.updated_at",
          )
          .bind(consumer, EXTENSION_KIND, declaration.name, JSON.stringify([...declaration.events].sort()), JSON.stringify({ extension: key }), at)
      : d1.prepare("UPDATE event_consumers SET subscription = '[]', updated_at = ?2 WHERE id = ?1").bind(consumer, at),
    ...Object.entries(declaration.schedules).map(([name, timing]) =>
      d1
        .prepare(
          "INSERT INTO extension_schedules (extension_key, name, timing, next_run_at) VALUES (?1, ?2, ?3, ?4) " +
            "ON CONFLICT(extension_key, name) DO UPDATE SET next_run_at = CASE WHEN timing = excluded.timing THEN next_run_at ELSE excluded.next_run_at END, timing = excluded.timing",
        )
        .bind(key, name, JSON.stringify(canonical(timing)), nextRun(timing, now).toISOString()),
    ),
    d1.prepare("DELETE FROM extension_schedules WHERE extension_key = ?1 AND name NOT IN (SELECT value FROM json_each(?2))").bind(key, JSON.stringify(names)),
    d1.prepare(UPSERT("prepared = excluded.prepared, prepare_again_at = excluded.prepare_again_at, problem = NULL")).bind(key, fingerprint, waiting ? new Date(now.getTime() + STALE_INDEX_MS).toISOString() : null, null),
  ]);
  return { ok: true };
}
