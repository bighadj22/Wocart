/**
 * The one gate in front of an extension's code (experimental). Whoever is
 * about to run some of it (a route, an AI tool, an event, a schedule, a
 * shopper's request) opens the extension first: it is refused when the
 * store's owner has it off, prepared when its declaration changed, and handed
 * out with the owner's settings and secrets. An extension that cannot be
 * prepared is refused with the reason, and no other extension notices.
 */
import type { Env } from "@/types/env";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { declarationFingerprint, isPrepared, prepareExtension, type Declaration } from "../../../cod-shared/extensions/prepare";
import { grantsOf, readExtensionState, standingOf, type ExtensionState, type Grant, type Standing } from "../../../cod-shared/extensions/state";
import { openSecrets } from "../../../cod-shared/extensions/secrets";
import { secretBinding } from "../../../cod-shared/extensions/access";
import { mayHoldDatabase, verifiedBy, type ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { resolveSettings, type SettingValues } from "../../../wocart-extension/src/settings";
import type { EventType } from "../../../wocart-extension/src/events";
import type { ServerExtension } from "../../../wocart-extension/src/server";

export type GatedExtension = Pick<ServerExtension, "passport" | "events" | "schedules" | "storefront">;

/** An extension as this store was built with it: what the owner is asked, and what the platform prepares. */
export interface BuiltExtension {
  readonly extension: GatedExtension;
  readonly passport: ExtensionPassport;
  readonly package: ExtensionPackage | null;
  readonly verified: boolean;
  /** Whether its `storeDb` is honoured. */
  readonly holdsDatabase: boolean;
  readonly grants: readonly Grant[];
  readonly declaration: Declaration;
  readonly fingerprint: () => Promise<string>;
}

export function builtExtension(extension: GatedExtension, pkg: ExtensionPackage | null = null): BuiltExtension {
  const { passport } = extension;
  const declaration: Declaration = {
    key: passport.key,
    name: passport.name,
    storage: passport.storage ?? {},
    events: Object.keys(extension.events ?? {}) as EventType[],
    schedules: Object.fromEntries(Object.entries(extension.schedules ?? {}).map(([name, { run: _run, ...timing }]) => [name, timing])),
  };
  let fingerprint: Promise<string> | undefined;
  return {
    extension,
    passport,
    package: pkg,
    verified: verifiedBy(pkg) !== null,
    holdsDatabase: passport.storeDb === true && mayHoldDatabase(pkg),
    grants: grantsOf(passport, Object.keys(extension.storefront ?? {}).length > 0),
    declaration,
    fingerprint: () => (fingerprint ??= declarationFingerprint(declaration)),
  };
}

/** What the owner gave an open extension: every declared setting, and the secrets that are set. */
export interface OwnerValues {
  readonly settings: SettingValues;
  readonly secrets: ReadonlyMap<string, string>;
}

/** Each declared secret that is set: the server's own `EXT_<KEY>__<NAME>` first, else what the owner typed. */
export async function ownerSecrets(passport: ExtensionPassport, env: Env, state: Pick<ExtensionState, "secrets">): Promise<Map<string, string>> {
  const declared = Object.keys(passport.secrets ?? {});
  const typed = Object.fromEntries(Object.entries(state.secrets).filter(([name]) => declared.includes(name)));
  const secrets = await openSecrets(env.BETTER_AUTH_SECRET, passport.key, typed);
  for (const name of declared) {
    const value = (env as unknown as Record<string, unknown>)[secretBinding(passport.key, name)];
    if (typeof value === "string" && value !== "") secrets.set(name, value);
  }
  return secrets;
}

export type Opened =
  | { readonly ok: true; readonly values: OwnerValues }
  | { readonly ok: false; readonly standing: Exclude<Standing, "on"> }
  | { readonly ok: false; readonly standing: "on"; readonly problem: string };

export async function openExtension(built: BuiltExtension, env: Env, now: Date = new Date()): Promise<Opened> {
  const { passport } = built;
  const state = await readExtensionState(env.DB, passport.key);
  const standing = standingOf(state, built.verified, built.grants);
  if (standing !== "on") return { ok: false, standing };
  const fingerprint = await built.fingerprint();
  if (!isPrepared(state, fingerprint, now)) {
    const prepared = await prepareExtension(env.DB, built.declaration, fingerprint, state, now);
    if (!prepared.ok) return { ok: false, standing, problem: prepared.problem };
  }
  return { ok: true, values: { settings: resolveSettings(passport.settings, state.settings), secrets: await ownerSecrets(passport, env, state) } };
}

const WHY: Readonly<Record<Exclude<Standing, "on">, string>> = {
  off: "is turned off",
  "not-turned-on": "is not turned on yet",
  "asks-more": "asks for more access than was agreed to, and is off until an admin agrees",
};

/** What a caller is told of an extension that did not open. */
export const closedMessage = (name: string, opened: Exclude<Opened, { ok: true }>): string =>
  opened.standing === "on" ? `${name} could not be prepared: ${opened.problem}` : `${name} ${WHY[opened.standing]} in this store`;
