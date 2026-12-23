/**
 * An extension's server routes, framework-free (experimental). A route says
 * its method, path, the permission a member needs and the body it takes; its
 * `handle` gets the request and the extension's `ctx`, and answers
 * `{ status, body }` or a `Response`. The platform does the rest: sign-in,
 * the permission, reading the body within its limit, the error shape, the
 * OpenAPI listing, and keeping the extension's secrets out of every error.
 */
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import type { Env } from "@/types/env";
import type { RouteDefinition } from "@/lib/route-builder";
import { ERROR_CATEGORIES, ERROR_CODES, type ErrorCategory, type ErrorCode } from "../../../cod-shared/errors/codes";
import { ExtensionStorageError } from "../../../cod-shared/extensions/storage";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { BODY_LIMITS, isExtensionError, type BodyMode, type ExtensionReply, type ExtensionRoute } from "../../../wocart-extension/src/routes";
import { ExtensionAccessError, extensionContext, redactSecrets, type ContextMember } from "./context";
import { ExtensionDataError } from "./data";
import { extensionLibrary } from "./media";
import { mediaAppError } from "@/lib/media";
import { MediaError } from "../../../cod-shared/media/errors";
import { closedMessage, openExtension, type BuiltExtension, type Opened } from "./gate";

export {
  BODY_LIMITS,
  BODY_MODES,
  ExtensionError,
  ROUTE_METHODS,
  checkRoutes,
  isExtensionError,
  type BodyMode,
  type ExtensionReply,
  type ExtensionRequest,
  type ExtensionRoute,
  type RouteMethod,
} from "../../../wocart-extension/src/routes";

const CODE = /^[A-Z][A-Z0-9_]{2,63}$/;

export interface ExtensionFailure {
  status: number;
  code: string;
  category: ErrorCategory;
  message: string;
}

const failure = (status: number, code: string, category: ErrorCategory, message: string): ExtensionFailure => ({ status, code, category, message });

const extensionCode = (code: string): ErrorCode => (ERROR_CODES as Record<string, ErrorCode>)[`EXTENSION_${code}`] ?? ERROR_CODES.EXTENSION_FAILED;

const STORAGE_STATUS: Partial<Record<string, number>> = { UNIQUE: 409, TOO_LARGE: 413, UNDECLARED_COLLECTION: 500, INDEX_MISSING: 503, INDEX_FAILED: 500 };
const ACCESS_STATUS: Partial<Record<string, number>> = { SECRET_MISSING: 503 };

/** The category of an extension's refusal, as the platform files its own: a request it cannot take is VALIDATION, a member who may not is AUTHENTICATION. */
const refusalCategory = (status: number): ErrorCategory =>
  status === 400 || status === 422 ? ERROR_CATEGORIES.VALIDATION : status === 403 ? ERROR_CATEGORIES.AUTHENTICATION : ERROR_CATEGORIES.BUSINESS_LOGIC;

/** What the caller is told for an error the handler threw. Only an `ExtensionError` or a platform refusal says more than "it failed". */
function failureOf(error: unknown): ExtensionFailure {
  if (isExtensionError(error)) return failure(error.status, CODE.test(error.code) ? error.code : ERROR_CODES.EXTENSION_FAILED, refusalCategory(error.status), error.message);
  if (error instanceof ExtensionStorageError) {
    const status = STORAGE_STATUS[error.code] ?? 400;
    return failure(status, extensionCode(error.code), status >= 500 ? ERROR_CATEGORIES.SYSTEM : ERROR_CATEGORIES.VALIDATION, error.message);
  }
  if (error instanceof ExtensionDataError) return failure(400, extensionCode(error.code), ERROR_CATEGORIES.VALIDATION, error.message);
  if (error instanceof MediaError) {
    const answer = mediaAppError(error);
    return failure(answer.statusCode, answer.code, answer.category, error.message);
  }
  if (error instanceof ExtensionAccessError) {
    const status = ACCESS_STATUS[error.code] ?? 500;
    return failure(status, status === 503 ? ERROR_CODES.EXTENSION_NOT_CONFIGURED : ERROR_CODES.EXTENSION_FAILED, ERROR_CATEGORIES.SYSTEM, status === 503 ? error.message : "The extension failed");
  }
  return failure(500, ERROR_CODES.EXTENSION_FAILED, ERROR_CATEGORIES.SYSTEM, "The extension failed");
}

/** The route the platform mounts for an extension that declares `media`: where a browser relays an upload's bytes, behind its upload permission. */
export const MEDIA_RELAY_PATH = "/media/uploads/:id/content";

export function mediaRelayRoute(passport: ExtensionPassport): RouteDefinition | null {
  if (!passport.media) return null;
  return {
    method: "put",
    path: MEDIA_RELAY_PATH.replace(":id", "{id}"),
    auth: { scope: `${passport.key}:${passport.media.upload}` },
    summary: "A relayed upload's bytes, for a media host the store's server keeps files on",
    operationId: `ext_${passport.key}_media_relay`.replace(/[^a-zA-Z0-9]+/g, "_"),
    tags: [passport.name],
    params: z.object({ id: z.string().max(64) }),
    bodyContent: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
    responses: { 200: { description: "Received" } },
    handler: async (c: Context<AppContext>) => {
      try {
        await extensionLibrary(c.env, passport.key).receive(c.req.param("id")!, c.req.raw.body);
      } catch (error) {
        if (error instanceof MediaError) throw mediaAppError(error);
        throw error;
      }
      return c.json({ success: true, data: null }, 200);
    },
  };
}

/** What the caller is told of an extension that did not open. */
export const closedFailure = (passport: ExtensionPassport, opened: Exclude<Opened, { ok: true }>): ExtensionFailure =>
  opened.standing === "on"
    ? failure(503, ERROR_CODES.EXTENSION_NOT_READY, ERROR_CATEGORIES.SYSTEM, closedMessage(passport.name, opened))
    : failure(409, ERROR_CODES.EXTENSION_OFF, ERROR_CATEGORIES.BUSINESS_LOGIC, closedMessage(passport.name, opened));

/** A route of the platform's or of Wocart's own that belongs to an extension, behind the same gate as the extension's. */
export const gated = (built: BuiltExtension, route: RouteDefinition): RouteDefinition => ({
  ...route,
  handler: async (c: Context<AppContext>) => {
    const opened = await openExtension(built, c.env);
    return opened.ok ? route.handler(c) : failureResponse(closedFailure(built.passport, opened));
  },
});

/** What the caller is told of an error the extension's code threw, its secrets hidden; one the caller is not told about is logged, its secrets hidden too. */
export function extensionFailure(passport: ExtensionPassport, secrets: ReadonlyMap<string, string>, error: unknown, where: string): ExtensionFailure {
  const shaped = failureOf(error);
  if (shaped.status >= 500) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ""}` : String(error);
    console.error(`[extension ${passport.key}] ${where} failed: ${redactSecrets(secrets, detail)}`);
  }
  return { ...shaped, message: redactSecrets(secrets, shaped.message) };
}

async function readBody(c: Context<AppContext>, mode: BodyMode, limit: number): Promise<{ ok: true; body: unknown } | { ok: false; failure: ExtensionFailure }> {
  if (mode === "none") return { ok: true, body: null };
  const declared = Number(c.req.header("content-length") ?? "0");
  const tooLarge = failure(413, ERROR_CODES.EXTENSION_REQUEST_TOO_LARGE, ERROR_CATEGORIES.VALIDATION, `The body is larger than ${limit} bytes`);
  if (Number.isFinite(declared) && declared > limit) return { ok: false, failure: tooLarge };
  const stream = c.req.raw.body;
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (stream) {
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return { ok: false, failure: tooLarge };
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (mode === "bytes") return { ok: true, body: bytes };
  if (size === 0) return { ok: true, body: null };
  if (!/^application\/json\b/i.test(c.req.header("content-type") ?? "")) {
    return { ok: false, failure: failure(415, ERROR_CODES.EXTENSION_UNSUPPORTED_BODY, ERROR_CATEGORIES.VALIDATION, "The body must be application/json") };
  }
  try {
    return { ok: true, body: JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)) };
  } catch {
    return { ok: false, failure: failure(400, ERROR_CODES.EXTENSION_INVALID_JSON, ERROR_CATEGORIES.VALIDATION, "The body is not JSON") };
  }
}

const failureResponse = ({ status, code, category, message }: ExtensionFailure): Response =>
  new Response(JSON.stringify({ error: message, code, category }), { status, headers: { "content-type": "application/json" } });

function replyOf(reply: ExtensionReply | Response): Response {
  if (reply instanceof Response) return reply;
  if (!reply || typeof reply !== "object") throw new Error("A route answers { status, body } or a Response");
  const status = reply.status ?? 200;
  if (!Number.isInteger(status) || status < 200 || status > 599) throw new Error(`A route answered status ${String(status)}`);
  const headers = new Headers(reply.headers ?? {});
  if (status === 204 || reply.body === undefined) return new Response(null, { status, headers });
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(reply.body), { status, headers });
}

/** One call of an extension's route, whoever makes it: the signed-in API or an agent's MCP tool. */
export interface RouteCall {
  readonly built: BuiltExtension;
  readonly route: ExtensionRoute;
  readonly env: Env;
  readonly member: ContextMember;
  readonly origin: Parameters<typeof extensionContext>[0]["origin"];
  readonly url: URL;
  readonly params: Readonly<Record<string, string>>;
  readonly headers: Headers;
  /** Already read within the route's limit. */
  readonly body: unknown;
  readonly fetch?: typeof fetch;
}

/** Whatever signs the caller in stays with the platform: with it, an extension could call the store's API as the member, past its own scopes. */
const SIGN_IN_HEADERS = ["authorization", "cookie", "x-api-key", "proxy-authorization", "cf-access-jwt-assertion"] as const;

function headersFor(given: Headers): Headers {
  const headers = new Headers(given);
  for (const name of SIGN_IN_HEADERS) headers.delete(name);
  return headers;
}

/**
 * Runs a route the platform has already let the caller reach: the extension
 * opened (`gate.ts`), its `ctx` for
 * the member, the route's `handle`, its answer checked, and any error shaped
 * and its secrets hidden. The one path every caller of a route takes.
 */
export async function runRoute(call: RouteCall): Promise<Response> {
  const { built, route, env, url } = call;
  const { passport } = built;
  const opened = await openExtension(built, env);
  if (!opened.ok) return failureResponse(closedFailure(passport, opened));
  const { values } = opened;
  try {
    const ctx = await extensionContext({ passport, env, member: call.member, origin: call.origin, values, holdsDatabase: built.holdsDatabase, ...(call.fetch ? { fetch: call.fetch } : {}) });
    const reply = await route.handle(
      Object.freeze({
        method: route.method,
        url,
        params: Object.freeze({ ...call.params }),
        query: Object.freeze(Object.fromEntries([...url.searchParams].reverse())),
        headers: headersFor(call.headers),
        body: call.body,
      }),
      ctx,
    );
    return replyOf(reply);
  } catch (error) {
    return failureResponse(extensionFailure(passport, values.secrets, error, `${route.method} ${route.path}`));
  }
}

/** The byte limit of a route's body. */
export const bodyLimit = (route: ExtensionRoute): number => {
  const mode = route.body ?? "none";
  return mode === "none" ? 0 : (route.maxBytes ?? BODY_LIMITS[mode].default);
};

/** The platform's route for one of an extension's: signed in, permission checked, body read, errors shaped and redacted. */
export function platformRoute(built: BuiltExtension, route: ExtensionRoute, options: { fetch?: typeof fetch } = {}): RouteDefinition {
  const { passport } = built;
  const mode = route.body ?? "none";
  const limit = bodyLimit(route);
  return {
    method: route.method.toLowerCase() as RouteDefinition["method"],
    path: route.path.replace(/:([a-zA-Z0-9]+)/g, "{$1}"),
    auth: { scope: route.permission },
    summary: route.summary ?? `${route.method} ${route.path}`,
    operationId: `ext_${passport.key}_${route.method}_${route.path}`.replace(/[^a-zA-Z0-9]+/g, "_").replace(/_+$/, ""),
    tags: [passport.name],
    params: route.path.includes(":")
      ? z.object(Object.fromEntries(route.path.split("/").filter((part) => part.startsWith(":")).map((part) => [part.slice(1), z.string()])))
      : undefined,
    bodyContent: mode === "json" ? { "application/json": { schema: {} } } : mode === "bytes" ? { "application/octet-stream": { schema: { type: "string", format: "binary" } } } : undefined,
    responses: {
      200: { description: "The extension's answer", content: { "application/json": { schema: z.unknown() } } },
      400: { description: "The request was refused" },
      403: { description: "The member may not use this route" },
      409: { description: "The extension is off in this store (EXTENSION_OFF)" },
      413: { description: "The body is too large" },
      500: { description: "The extension failed" },
      503: { description: "The extension is not set up: a secret it needs is missing, or its data could not be prepared" },
    },
    handler: async (c: Context<AppContext>) => {
      const read = await readBody(c, mode, limit);
      if (!read.ok) return failureResponse(read.failure);
      const user = c.get("user");
      return runRoute({
        built,
        route,
        env: c.env,
        member: { id: user.id, name: user.name, email: user.email, role: user.role, scopes: user.scopes },
        origin: c.get("author").origin,
        url: new URL(c.req.url),
        params: c.req.param(),
        headers: c.req.raw.headers,
        body: read.body,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      });
    },
  };
}
