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
import { ExtensionAccessError, extensionContext, redactSecrets, type ExtensionContext } from "./context";
import { ExtensionDataError } from "./data";

export const ROUTE_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type RouteMethod = (typeof ROUTE_METHODS)[number];
export const BODY_MODES = ["none", "json", "bytes"] as const;
export type BodyMode = (typeof BODY_MODES)[number];

/** Bytes a request body may have: by default, and at most. */
export const BODY_LIMITS = { json: { default: 256 * 1024, max: 1024 * 1024 }, bytes: { default: 1024 * 1024, max: 10 * 1024 * 1024 } } as const;

export interface ExtensionRequest {
  readonly method: RouteMethod;
  readonly url: URL;
  /** The path's `:name` parts. */
  readonly params: Readonly<Record<string, string>>;
  /** The query string, first value of each name. */
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Headers;
  /** The JSON value (`body: "json"`), the bytes (`"bytes"`), or null (`"none"`). */
  readonly body: unknown;
}

export interface ExtensionReply {
  /** 200 when left out. */
  readonly status?: number;
  /** Sent as JSON; nothing for 204. */
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface ExtensionRoute {
  readonly method: RouteMethod;
  /** Under `/api/ext/<key>`: lowercase segments and `:name` parameters, e.g. `/partners/:id`. */
  readonly path: string;
  /** What a member needs: a platform scope, or `<key>:<action>` from the passport. */
  readonly permission: string;
  /** `none` unless said; GET and DELETE take none. */
  readonly body?: BodyMode;
  /** Bytes the body may have, within the platform's limit for its mode. */
  readonly maxBytes?: number;
  readonly summary?: string;
  handle(request: ExtensionRequest, ctx: ExtensionContext): ExtensionReply | Response | Promise<ExtensionReply | Response>;
}

/** An answer an extension gives on purpose: its status, code and message reach the caller as they are. */
export class ExtensionError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 422 | 429,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionError";
  }
}

const PATH = /^\/$|^(?:\/(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[a-z][a-zA-Z0-9]*))+$/;
const CODE = /^[A-Z][A-Z0-9_]{2,63}$/;

/** Every reason these routes are refused; empty when the server accepts them. */
export function checkRoutes(passport: ExtensionPassport, routes: readonly ExtensionRoute[], allowed: ReadonlySet<string>): string[] {
  const refusals: string[] = [];
  const seen = new Set<string>();
  for (const route of routes) {
    const name = `Extension "${passport.key}", ${String(route.method)} ${String(route.path)}`;
    const refuse = (problem: string) => refusals.push(`${name}: ${problem}`);
    if (!(ROUTE_METHODS as readonly unknown[]).includes(route.method)) refuse(`its method must be one of ${ROUTE_METHODS.join(", ")}`);
    if (typeof route.path !== "string" || !PATH.test(route.path)) refuse('its path must be lowercase segments and ":name" parameters, starting with "/"');
    else {
      const params = route.path.split("/").filter((part) => part.startsWith(":"));
      if (new Set(params).size !== params.length) refuse("it names a parameter twice");
    }
    const shape = typeof route.path === "string" ? route.path.replace(/:[a-zA-Z0-9]+/g, ":") : "";
    if (seen.has(`${route.method} ${shape}`)) refuse("another route has this method and path");
    seen.add(`${route.method} ${shape}`);
    if (typeof route.permission !== "string" || route.permission === "") refuse("it must require a permission");
    else if (!allowed.has(route.permission)) refuse(`"${route.permission}" is neither the platform's nor one this extension declares`);
    const body = route.body ?? "none";
    if (!(BODY_MODES as readonly unknown[]).includes(body)) refuse(`its body must be one of ${BODY_MODES.join(", ")}`);
    else if (body !== "none" && (route.method === "GET" || route.method === "DELETE")) refuse(`a ${route.method} takes no body`);
    if (route.maxBytes !== undefined) {
      if (body === "none") refuse("maxBytes is for a route that takes a body");
      else if (body === "json" || body === "bytes") {
        const max = BODY_LIMITS[body].max;
        if (!Number.isSafeInteger(route.maxBytes) || route.maxBytes < 1 || route.maxBytes > max) refuse(`its maxBytes must be 1 to ${max}`);
      }
    }
    if (typeof route.handle !== "function") refuse("it has no handle function");
  }
  return refusals;
}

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

/** What the caller is told for an error the handler threw. Only an `ExtensionError` or a platform refusal says more than "it failed". */
function failureOf(error: unknown): ExtensionFailure {
  if (error instanceof ExtensionError) return failure(error.status, CODE.test(error.code) ? error.code : ERROR_CODES.EXTENSION_FAILED, error.status === 403 ? ERROR_CATEGORIES.AUTHENTICATION : ERROR_CATEGORIES.BUSINESS_LOGIC, error.message);
  if (error instanceof ExtensionStorageError) {
    const status = STORAGE_STATUS[error.code] ?? 400;
    return failure(status, extensionCode(error.code), status >= 500 ? ERROR_CATEGORIES.SYSTEM : ERROR_CATEGORIES.VALIDATION, error.message);
  }
  if (error instanceof ExtensionDataError) return failure(400, extensionCode(error.code), ERROR_CATEGORIES.VALIDATION, error.message);
  if (error instanceof ExtensionAccessError) {
    const status = ACCESS_STATUS[error.code] ?? 500;
    return failure(status, status === 503 ? ERROR_CODES.EXTENSION_NOT_CONFIGURED : ERROR_CODES.EXTENSION_FAILED, ERROR_CATEGORIES.SYSTEM, status === 503 ? error.message : "The extension failed");
  }
  return failure(500, ERROR_CODES.EXTENSION_FAILED, ERROR_CATEGORIES.SYSTEM, "The extension failed");
}

/** What the caller is told of an error the extension's code threw, its secrets hidden; one the caller is not told about is logged, its secrets hidden too. */
export function extensionFailure(passport: ExtensionPassport, env: Env, error: unknown, where: string): ExtensionFailure {
  const shaped = failureOf(error);
  if (shaped.status >= 500) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ""}` : String(error);
    console.error(`[extension ${passport.key}] ${where} failed: ${redactSecrets(passport, env, detail)}`);
  }
  return { ...shaped, message: redactSecrets(passport, env, shaped.message) };
}

async function readBody(c: Context<AppContext>, mode: BodyMode, limit: number): Promise<{ ok: true; body: unknown } | { ok: false; failure: ExtensionFailure }> {
  if (mode === "none") return { ok: true, body: null };
  const declared = Number(c.req.header("content-length") ?? "0");
  const tooLarge = failure(413, ERROR_CODES.EXTENSION_REQUEST_TOO_LARGE, ERROR_CATEGORIES.VALIDATION, `The body is larger than ${limit} bytes`);
  if (Number.isFinite(declared) && declared > limit) return { ok: false, failure: tooLarge };
  if (mode === "json" && !/^application\/json\b/i.test(c.req.header("content-type") ?? "")) {
    return { ok: false, failure: failure(415, ERROR_CODES.EXTENSION_UNSUPPORTED_BODY, ERROR_CATEGORIES.VALIDATION, "The body must be application/json") };
  }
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
  try {
    return { ok: true, body: JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)) };
  } catch {
    return { ok: false, failure: failure(400, ERROR_CODES.EXTENSION_INVALID_JSON, ERROR_CATEGORIES.VALIDATION, "The body is not JSON") };
  }
}

const answer = (c: Context<AppContext>, { status, code, category, message }: ExtensionFailure) => c.json({ error: message, code, category }, status as 400);

function replyOf(c: Context<AppContext>, reply: ExtensionReply | Response): Response {
  if (reply instanceof Response) return reply;
  if (!reply || typeof reply !== "object") throw new Error("A route answers { status, body } or a Response");
  const status = reply.status ?? 200;
  if (!Number.isInteger(status) || status < 200 || status > 599) throw new Error(`A route answered status ${String(status)}`);
  const headers = new Headers(reply.headers ?? {});
  if (status === 204 || reply.body === undefined) return new Response(null, { status, headers });
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(reply.body), { status, headers });
}

/** The platform's route for one of an extension's: signed in, permission checked, body read, errors shaped and redacted. */
export function platformRoute(passport: ExtensionPassport, route: ExtensionRoute, options: { fetch?: typeof fetch } = {}): RouteDefinition {
  const mode = route.body ?? "none";
  const limit = mode === "none" ? 0 : (route.maxBytes ?? BODY_LIMITS[mode].default);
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
      413: { description: "The body is too large" },
      500: { description: "The extension failed" },
      503: { description: "The extension is not set up: a secret it needs is missing" },
    },
    handler: async (c: Context<AppContext>) => {
      const read = await readBody(c, mode, limit);
      if (!read.ok) return answer(c, read.failure);
      const user = c.get("user");
      const url = new URL(c.req.url);
      try {
        const ctx = await extensionContext({
          passport,
          env: c.env,
          member: { id: user.id, name: user.name, email: user.email, role: user.role, scopes: user.scopes },
          origin: c.get("author").origin,
          ...(options.fetch ? { fetch: options.fetch } : {}),
        });
        const reply = await route.handle(
          Object.freeze({
            method: route.method,
            url,
            params: Object.freeze({ ...c.req.param() }),
            query: Object.freeze(Object.fromEntries([...url.searchParams].reverse())),
            headers: new Headers(c.req.raw.headers),
            body: read.body,
          }),
          ctx,
        );
        return replyOf(c, reply);
      } catch (error) {
        return answer(c, extensionFailure(passport, c.env, error, `${route.method} ${route.path}`));
      }
    },
  };
}
