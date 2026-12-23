/**
 * What the store's owner decided for each extension, and what the platform
 * prepared for it (`extension_states`, migration 0106).
 *
 * The rule (`standingOf`): an extension the owner turned off is off. A
 * verified one is on until then. Any other is on only once an admin turned it
 * on, agreeing to the access it asks for; a version that asks for more is off
 * until an admin agrees again, and one that asks for less stays on. Written
 * only by the platform: an extension never reads or changes its own state.
 */
import type { ExtensionPassport } from "../../wocart-extension/src/passport";
import { grantedScopes } from "./access";

/** What an extension reaches, one entry each: what the owner agrees to. */
export type Grant = string;

/** `storefront`: it answers shoppers. Settings, its own data and its own pages reach nothing of the store, so they are not grants. */
export function grantsOf(passport: ExtensionPassport, answersShoppers = false): Grant[] {
  return [
    ...[...grantedScopes(passport.scopes ?? [])].map((scope) => `scope:${scope}`),
    ...(passport.hosts ?? []).map((host) => `host:${host}`),
    ...(passport.media ? ["media"] : []),
    ...(answersShoppers ? ["storefront"] : []),
    ...(passport.storeDb === true ? ["store-db"] : []),
  ].sort();
}

export interface ExtensionState {
  /** The owner's decision; null when never made. */
  readonly enabled: boolean | null;
  /** The access agreed to when it was last turned on. */
  readonly agreed: readonly Grant[];
  readonly settings: Readonly<Record<string, unknown>>;
  /** Each secret the owner typed, encrypted (`secrets.ts`). */
  readonly secrets: Readonly<Record<string, unknown>>;
  /** The fingerprint of the declaration the platform last prepared. */
  readonly prepared: string | null;
  /** When to prepare again although nothing changed. */
  readonly prepareAgainAt: string | null;
  /** Why the last preparation failed. */
  readonly problem: string | null;
}

export const NO_STATE: ExtensionState = Object.freeze({ enabled: null, agreed: [], settings: {}, secrets: {}, prepared: null, prepareAgainAt: null, problem: null });

export type Standing = "on" | "off" | "not-turned-on" | "asks-more";

export const newGrants = (agreed: readonly Grant[], asked: readonly Grant[]): Grant[] => asked.filter((grant) => !agreed.includes(grant));

export function standingOf(state: Pick<ExtensionState, "enabled" | "agreed">, verified: boolean, asked: readonly Grant[]): Standing {
  if (state.enabled === false) return "off";
  if (verified) return "on";
  if (state.enabled === null) return "not-turned-on";
  return newGrants(state.agreed, asked).length > 0 ? "asks-more" : "on";
}

interface StateRow {
  key: string;
  enabled: number | null;
  agreed: string;
  settings: string;
  secrets: string;
  prepared: string | null;
  prepareAgainAt: string | null;
  problem: string | null;
}

const COLUMNS = "extension_key AS key, enabled, agreed, settings, secrets, prepared, prepare_again_at AS prepareAgainAt, problem";

const toState = (row: StateRow): ExtensionState => ({
  enabled: row.enabled === null ? null : row.enabled === 1,
  agreed: JSON.parse(row.agreed) as Grant[],
  settings: JSON.parse(row.settings) as Record<string, unknown>,
  secrets: JSON.parse(row.secrets) as Record<string, unknown>,
  prepared: row.prepared,
  prepareAgainAt: row.prepareAgainAt,
  problem: row.problem,
});

export async function readExtensionState(d1: D1Database, key: string): Promise<ExtensionState> {
  const row = await d1.prepare(`SELECT ${COLUMNS} FROM extension_states WHERE extension_key = ?1`).bind(key).first<StateRow>();
  return row ? toState(row) : NO_STATE;
}

/** Every extension's state, by key: a row per extension at most. */
export async function readExtensionStates(d1: D1Database): Promise<ReadonlyMap<string, ExtensionState>> {
  const { results } = await d1.prepare(`SELECT ${COLUMNS} FROM extension_states`).all<StateRow>();
  return new Map(results.map((row) => [row.key, toState(row)]));
}

/** As stored on `event_consumers.kind`. */
export const EXTENSION_KIND = "extension";

/** The Consumer that hands an extension the store's events; one per extension, so its id is its key's. */
export const extensionConsumerId = (key: string): string => `ext_${key}`;

/** The extensions whose handlers kept failing until the store stopped sending them events, by key. */
export async function stoppedExtensions(d1: D1Database): Promise<ReadonlySet<string>> {
  const { results } = await d1.prepare("SELECT substr(id, 5) AS key FROM event_consumers WHERE kind = ?1 AND enabled = 0 AND disabled_reason IS NOT NULL").bind(EXTENSION_KIND).all<{ key: string }>();
  return new Set(results.map((row) => row.key));
}

export interface Decision {
  readonly key: string;
  readonly enabled: boolean;
  /** The access agreed to when turning it on; what was agreed before is kept when turning it off. */
  readonly agreed?: readonly Grant[];
  readonly changedBy: string;
  readonly at: Date;
}

/**
 * Records the owner's decision. Its event consumer follows in the same batch,
 * so an extension turned off is sent nothing more from that moment, and one
 * turned on again starts from now: `created_at` moves, so events it was off
 * for are not sent late.
 */
export async function decideExtension(d1: D1Database, { key, enabled, agreed = [], changedBy, at }: Decision): Promise<void> {
  const now = at.toISOString();
  await d1.batch([
    d1
      .prepare(
        "INSERT INTO extension_states (extension_key, enabled, agreed, changed_by, changed_at) VALUES (?1, ?2, ?3, ?4, ?5) " +
          "ON CONFLICT(extension_key) DO UPDATE SET enabled = excluded.enabled, agreed = CASE WHEN excluded.enabled = 1 THEN excluded.agreed ELSE agreed END, changed_by = excluded.changed_by, changed_at = excluded.changed_at",
      )
      .bind(key, enabled ? 1 : 0, JSON.stringify([...agreed].sort()), changedBy, now),
    d1
      .prepare(
        "UPDATE event_consumers SET created_at = CASE WHEN ?2 = 1 AND enabled = 0 THEN ?3 ELSE created_at END, enabled = ?2, failing_since = NULL, disabled_reason = NULL, updated_at = ?3 WHERE id = ?1",
      )
      .bind(extensionConsumerId(key), enabled ? 1 : 0, now),
  ]);
}

/** Keeps what the owner typed in the form: each setting and secret given; null removes a secret. */
export async function saveExtensionForm(d1: D1Database, key: string, { settings = {}, secrets = {} }: { settings?: Readonly<Record<string, unknown>>; secrets?: Readonly<Record<string, unknown>> }): Promise<void> {
  await d1
    .prepare(
      "INSERT INTO extension_states (extension_key, settings, secrets) VALUES (?1, json_patch('{}', ?2), json_patch('{}', ?3)) " +
        "ON CONFLICT(extension_key) DO UPDATE SET settings = json_patch(settings, ?2), secrets = json_patch(secrets, ?3)",
    )
    .bind(key, JSON.stringify(settings), JSON.stringify(secrets))
    .run();
}

/** After an extension's data was deleted: its settings, secrets and schedules go too, and it is prepared afresh if it is turned on again. The owner's decision stays. */
export async function resetExtensionState(d1: D1Database, key: string): Promise<void> {
  await d1.batch([
    d1.prepare("UPDATE extension_states SET settings = '{}', secrets = '{}', prepared = NULL, prepare_again_at = NULL, problem = NULL WHERE extension_key = ?1").bind(key),
    d1.prepare("DELETE FROM extension_schedules WHERE extension_key = ?1").bind(key),
  ]);
}
