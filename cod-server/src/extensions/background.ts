/**
 * An extension's code run where the store must not wait for it or depend on
 * it: an event handler, a scheduled job, a block on a shopper's page. It gets a limited time, a limited number of
 * trips to the database and of calls outside, and whatever it throws comes
 * back as a sentence with its secrets hidden, never as an exception: what an
 * extension does wrong is only ever that extension's failure.
 */
import type { Env } from "@/types/env";
import { countTrips, type Cost } from "@/events/meter";
import type { ExtensionContext } from "../../../wocart-extension/src/context";
import { extensionContext, redactSecrets } from "./context";
import type { BuiltExtension, OwnerValues } from "./gate";

export interface BackgroundWork {
  readonly built: BuiltExtension;
  readonly env: Env;
  readonly values: OwnerValues;
  /** The most it may spend; past it, the next trip or call throws. */
  readonly budget: Cost;
  readonly seconds: number;
  /** What it does, for the server's log. */
  readonly what: string;
  /** For a shopper: it is handed only what reads the store. */
  readonly shopper?: boolean;
  /** The database and fetch to spend from, when the caller counts them itself. */
  readonly d1?: D1Database;
  readonly fetch?: typeof fetch;
}

export type BackgroundResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export async function inBackground<T>(work: BackgroundWork, run: (ctx: ExtensionContext) => T | Promise<T>): Promise<BackgroundResult<T>> {
  const { built, env, values, budget, seconds, what, shopper = false, d1 = env.DB, fetch: send = fetch } = work;
  const spent = { external: 0, services: 0 };
  const spend = (kind: keyof Cost, name: string) => {
    if (spent[kind] >= budget[kind]) throw new Error(`It made more than ${budget[kind]} ${name} in one run`);
    spent[kind] += 1;
  };
  const DB = countTrips(d1, () => spend("services", "trips to the database"));
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`It did not finish in ${seconds} seconds`);
      reject(error);
      stop.abort(error);
    }, seconds * 1000);
  });
  try {
    const running = (async () => {
      const ctx = await extensionContext({
        passport: built.passport,
        env: { ...env, DB },
        member: null,
        origin: shopper ? "storefront" : "schedule",
        shopper,
        values,
        holdsDatabase: built.holdsDatabase,
        signal: stop.signal,
        fetch: ((input: RequestInfo | URL, init?: RequestInit) => {
          spend("external", "calls outside");
          return send(input, init);
        }) as typeof fetch,
      });
      return run(ctx);
    })();
    running.catch(() => undefined);
    return { ok: true, value: await Promise.race([running, late]) };
  } catch (error) {
    const detail = redactSecrets(values.secrets, error instanceof Error ? error.message : String(error));
    console.error(`[extension ${built.passport.key}] ${what} failed: ${detail}`);
    return { ok: false, error: detail };
  } finally {
    clearTimeout(timer);
  }
}
