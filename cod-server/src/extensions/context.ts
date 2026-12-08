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
import { mediaDelivery, type MediaDelivery } from "../../../cod-shared/media/delivery";
import { hasPermission } from "../../../cod-shared/rbac/utils";
import { grantedScopes, hostAllowed, secretBinding } from "../../../cod-shared/extensions/access";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { extensionStorage, type ExtensionStorage } from "../../../cod-shared/extensions/storage";
import type { Origin } from "../../../cod-shared/events/actor";
import { extensionData, type ExtensionData } from "./data";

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

export interface ExtensionMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** Whether the member holds this permission: the platform's, or one of an extension's. */
  can(permission: string): boolean;
}

export interface ExtensionStoreInfo {
  readonly id: string;
  readonly name: string;
  readonly domain: string | null;
  readonly media: MediaDelivery;
}

export interface ExtensionContext {
  readonly extension: { readonly key: string; readonly version: string };
  readonly store: ExtensionStoreInfo;
  /** The member it acts for, or `null` for a scheduled job or an incoming call. */
  readonly member: ExtensionMember | null;
  /** The platform scopes it may use now: its own, and the member's too when there is one. */
  readonly scopes: readonly string[];
  readonly urls: { readonly dashboard: string; readonly api: string };
  readonly storage?: ExtensionStorage;
  /** The store's data its scopes open, each area only with its scope. */
  readonly data?: ExtensionData;
  /** A secret it declared; throws when it is not set, naming where to set it. */
  readonly secret?: (name: string) => string;
  /** `fetch` to the hosts it declared, over https; every redirect is checked again. */
  readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
  /** The whole store database: only with `storeDb`. */
  readonly db?: D1Database;
}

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
function guardedFetch(hosts: readonly string[], key: string, send: typeof fetch) {
  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    let url = checkedUrl(hosts, key, input);
    let request: RequestInit = { ...init, redirect: "manual" };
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

function secretReader(passport: ExtensionPassport, env: Env) {
  const declared = new Set(Object.keys(passport.secrets ?? {}));
  return (name: string): string => {
    if (!declared.has(name)) refuse("SECRET_UNDECLARED", `Extension "${passport.key}" does not declare the secret "${name}"`);
    const binding = secretBinding(passport.key, name);
    const value = (env as unknown as Record<string, unknown>)[binding];
    if (typeof value !== "string" || value === "") refuse("SECRET_MISSING", `Extension "${passport.key}": its secret "${name}" is not set; set ${binding}`);
    return value as string;
  };
}

/** The values of an extension's secrets that are set, longest first, for hiding them in what it reports. */
function secretValues(passport: ExtensionPassport, env: Env): string[] {
  return Object.keys(passport.secrets ?? {})
    .map((name) => (env as unknown as Record<string, unknown>)[secretBinding(passport.key, name)])
    .filter((value): value is string => typeof value === "string" && value.length >= 4)
    .sort((a, b) => b.length - a.length);
}

/** `text` with every value of the extension's secrets replaced, for errors and logs. */
export function redactSecrets(passport: ExtensionPassport, env: Env, text: string): string {
  return secretValues(passport, env).reduce((result, value) => result.split(value).join("[secret]"), text);
}

export async function extensionContext({ passport, env, member, origin, fetch: send = fetch }: ContextInput): Promise<ExtensionContext> {
  const store = await getStore(getDb(env.DB));
  if (!store) throw new Error(`Extension "${passport.key}": this store has no store row; run its setup first`);
  const granted = grantedScopes(passport.scopes ?? []);
  const scopes = new Set(member ? [...granted].filter((scope) => hasPermission([...member.scopes], scope)) : granted);
  const data = extensionData(getDb(env.DB), scopes, {
    author: {
      actor: member ? { kind: origin === "agent" ? "agent" : "staff", id: member.id, name: member.name } : { kind: "system", id: null, name: null },
      origin,
      extension: passport.key,
    },
    member: member ? { id: member.id, name: member.name, role: member.role } : null,
  });
  const context: ExtensionContext = {
    extension: Object.freeze({ key: passport.key, version: passport.version }),
    store: Object.freeze({ id: store.id, name: store.name, domain: store.domain ?? null, media: mediaDelivery(env.MEDIA_DELIVERY, env.MEDIA_ORIGIN) }),
    member: member
      ? Object.freeze({ id: member.id, name: member.name, email: member.email, can: (permission: string) => hasPermission([...member.scopes], permission) })
      : null,
    scopes: Object.freeze([...scopes]),
    urls: Object.freeze({ dashboard: env.BETTER_AUTH_URL, api: env.WORKER_SELF_URL }),
    ...(Object.keys(data).length > 0 ? { data } : {}),
    ...(passport.storage ? { storage: extensionStorage(env.DB, passport.key, passport.storage) } : {}),
    ...(passport.secrets && Object.keys(passport.secrets).length > 0 ? { secret: secretReader(passport, env) } : {}),
    ...(passport.hosts && passport.hosts.length > 0 ? { fetch: guardedFetch([...passport.hosts], passport.key, send) } : {}),
    ...(passport.storeDb === true ? { db: env.DB } : {}),
  };
  return Object.freeze(context);
}
