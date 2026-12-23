/**
 * What an extension's code is handed (experimental): built from its passport
 * and holding nothing the passport does not open. A part it did not declare
 * is absent, not a function that refuses. For a member, it may use only the
 * scopes both it and the member hold, so an extension never gives anyone
 * more than they have.
 */
import { getDb } from "@/db";
import type { Env } from "@/types/env";
import type { AuthUser } from "@/types";
import { getStore } from "../../../cod-shared/queries/stores";
import { mediaDelivery } from "../../../cod-shared/media/delivery";
import type { ExtensionContext } from "../../../wocart-extension/src/context";
import { hasPermission } from "../../../cod-shared/rbac/utils";
import { grantedScopes, hostAllowed, secretBinding } from "../../../cod-shared/extensions/access";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { extensionStorage, type ExtensionStorage } from "../../../cod-shared/extensions/storage";
import type { Origin } from "../../../cod-shared/events/actor";
import { extensionData, type ExtensionData } from "./data";
import { extensionMedia } from "./media";
import { mediaDeliveryOf, mediaOf, releaseShown } from "@/lib/media";
import type { OwnerValues } from "./gate";

export type ExtensionAccessCode = "SECRET_UNDECLARED" | "SECRET_MISSING" | "HOST_UNDECLARED" | "NOT_HTTPS" | "TOO_MANY_REDIRECTS";

export class ExtensionAccessError extends Error {
  constructor(
    readonly code: ExtensionAccessCode,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionAccessError";
  }
}

const refuse = (code: ExtensionAccessCode, message: string): never => {
  throw new ExtensionAccessError(code, message);
};

export type { ExtensionContext, ExtensionMember, ExtensionStoreInfo } from "../../../wocart-extension/src/context";

export interface ContextMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: AuthUser["role"];
  readonly scopes: readonly string[];
}

export interface ContextInput {
  readonly passport: ExtensionPassport;
  readonly env: Env;
  readonly member: ContextMember | null;
  /** The surface the request came through: the dashboard, the API, an AI agent, a schedule. */
  readonly origin: Origin;
  /** The owner's settings and secrets, as the gate opened them. */
  readonly values: OwnerValues;
  /** A shopper is waiting: only what reads the store is handed out, never what changes it. */
  readonly shopper?: boolean;
  /** Whether a declared `storeDb` is honoured; the gate says. */
  readonly holdsDatabase?: boolean;
  /** Ends its calls outside when its time is up. */
  readonly signal?: AbortSignal;
  readonly fetch?: typeof fetch;
}

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function checkedUrl(hosts: readonly string[], key: string, input: string | URL): URL {
  let url: URL;
  try {
    url = new URL(String(input));
  } catch {
    return refuse("HOST_UNDECLARED", `Extension "${key}": "${String(input)}" is not a URL`);
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) refuse("NOT_HTTPS", `Extension "${key}": it calls outside hosts over https, on the standard port, without credentials in the URL`);
  if (!hostAllowed(hosts, url.hostname)) refuse("HOST_UNDECLARED", `Extension "${key}": it does not declare the host "${url.hostname}"`);
  return url;
}

/** `fetch` held to the declared hosts. Redirects are followed by hand so each target is checked; credentials never follow one to another host. */
function guardedFetch(hosts: readonly string[], key: string, send: typeof fetch, signal?: AbortSignal) {
  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    let url = checkedUrl(hosts, key, input);
    let request: RequestInit = { ...init, redirect: "manual", ...(signal ? { signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal } : {}) };
    for (let hops = 0; ; hops++) {
      const response = await send(url, request);
      if (init.redirect === "manual" || !REDIRECTS.has(response.status)) return response;
      const location = response.headers.get("location");
      if (!location) return response;
      if (hops === MAX_REDIRECTS) refuse("TOO_MANY_REDIRECTS", `Extension "${key}": more than ${MAX_REDIRECTS} redirects from ${String(input)}`);
      const next = checkedUrl(hosts, key, new URL(location, url));
      const method = (request.method ?? "GET").toUpperCase();
      const becomesGet = response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST");
      if (!becomesGet && request.body instanceof ReadableStream) return response;
      const headers = new Headers(request.headers);
      if (next.host !== url.host) {
        headers.delete("authorization");
        headers.delete("cookie");
        headers.delete("proxy-authorization");
      }
      if (becomesGet) {
        headers.delete("content-type");
        headers.delete("content-length");
      }
      request = { ...request, headers, ...(becomesGet ? { method: method === "HEAD" ? "HEAD" : "GET", body: undefined } : {}) };
      url = next;
    }
  };
}

function secretReader(passport: ExtensionPassport, secrets: ReadonlyMap<string, string>) {
  const declared = new Set(Object.keys(passport.secrets ?? {}));
  return (name: string): string => {
    if (!declared.has(name)) refuse("SECRET_UNDECLARED", `Extension "${passport.key}" does not declare the secret "${name}"`);
    return secrets.get(name) ?? refuse("SECRET_MISSING", `Extension "${passport.key}": its secret "${name}" is not set; type it on the extension's page, or set ${secretBinding(passport.key, name)}`);
  };
}

/** `text` with every value of the extension's secrets replaced, for errors and logs. */
export function redactSecrets(secrets: ReadonlyMap<string, string>, text: string): string {
  return [...secrets.values()]
    .filter((value) => value.length >= 4)
    .sort((a, b) => b.length - a.length)
    .reduce((result, value) => result.split(value).join("[secret]"), text);
}

const originOf = (value: string | undefined): string => (value && URL.canParse(value) ? new URL(value).origin : (value ?? ""));

export async function extensionContext({ passport, env, member, origin, values, shopper = false, holdsDatabase = false, signal, fetch: send = fetch }: ContextInput): Promise<ExtensionContext> {
  const store = await getStore(getDb(env.DB));
  if (!store) throw new Error(`Extension "${passport.key}": this store has no store row; run its setup first`);
  const granted = [...grantedScopes(passport.scopes ?? [])].filter((scope) => !shopper || scope.endsWith(":read"));
  const scopes = new Set(member ? granted.filter((scope) => hasPermission([...member.scopes], scope)) : granted);
  const data = extensionData(getDb(env.DB), scopes, {
    author: {
      actor: member ? { kind: origin === "agent" ? "agent" : "staff", id: member.id, name: member.name } : { kind: "system", id: null, name: null },
      origin,
      extension: passport.key,
    },
    member: member ? { id: member.id, name: member.name, role: member.role } : null,
  }, { delivery: mediaDeliveryOf(env), library: () => mediaOf(env), release: (keys, what) => releaseShown(env, keys, what) });
  const context: ExtensionContext = {
    extension: Object.freeze({ key: passport.key, version: passport.version }),
    store: Object.freeze({ id: store.id, name: store.name, domain: store.domain ?? null, media: mediaDelivery(env.MEDIA_DELIVERY, env.MEDIA_ORIGIN) }),
    member: member
      ? Object.freeze({ id: member.id, name: member.name, email: member.email, can: (permission: string) => hasPermission([...member.scopes], permission) })
      : null,
    scopes: Object.freeze([...scopes]),
    urls: Object.freeze({ dashboard: originOf(env.BETTER_AUTH_URL), api: originOf(env.WORKER_SELF_URL) }),
    settings: values.settings,
    ...(Object.keys(data).length > 0 ? { data } : {}),
    ...(passport.storage ? { storage: extensionStorage(env.DB, passport.key, passport.storage) } : {}),
    ...(passport.secrets && Object.keys(passport.secrets).length > 0 ? { secret: secretReader(passport, values.secrets) } : {}),
    ...(passport.hosts && passport.hosts.length > 0 ? { fetch: guardedFetch([...passport.hosts], passport.key, send, signal) } : {}),
    ...(passport.storeDb === true && holdsDatabase && !shopper ? { db: env.DB } : {}),
    ...(passport.media && !shopper ? { media: extensionMedia(env, passport.key) } : {}),
  };
  return Object.freeze(context);
}
