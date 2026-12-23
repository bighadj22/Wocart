/**
 * An extension's server routes, framework-free (experimental). A route says
 * its method, path, the permission a member needs and the body it takes; its
 * `handle` gets the request and the extension's `ctx`, and answers
 * `{ status, body }` or a `Response`. The platform does the rest: sign-in,
 * the permission, reading the body within its limit, the error shape, the
 * OpenAPI listing, and keeping the extension's secrets out of every error.
 */
import type { ExtensionContext } from "./context.js";
import { permissionsOf, type ExtensionPassport } from "./passport.js";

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
  /** Without what signed the caller in: `ctx` is what the route may do. */
  readonly headers: Headers;
  /** The JSON value (`body: "json"`, null when the request has no body), the bytes (`"bytes"`), or null (`"none"`). */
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

export const EXTENSION_ERROR_STATUSES = [400, 403, 404, 409, 422, 429] as const;
export type ExtensionErrorStatus = (typeof EXTENSION_ERROR_STATUSES)[number];

const BRAND = Symbol.for("wocart.extension-error");

/**
 * An answer an extension gives on purpose: its status, code and message reach
 * the caller as they are, filed as the platform files its own (400 and 422
 * VALIDATION, 403 AUTHENTICATION, the rest BUSINESS_LOGIC). Any other error
 * the route throws reaches the caller
 * only as "The extension failed". The platform knows it by a mark it carries,
 * not by its class, so one from another copy of this package counts the same.
 */
export class ExtensionError extends Error {
  constructor(
    readonly status: ExtensionErrorStatus,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionError";
    Object.defineProperty(this, BRAND, { value: true });
  }
}

/** Whether an error is an `ExtensionError`, from any copy of this package, with a status and code the platform passes on. */
export function isExtensionError(error: unknown): error is ExtensionError {
  if (!(error instanceof Error) || (error as unknown as Record<symbol, unknown>)[BRAND] !== true) return false;
  const { status, code } = error as ExtensionError;
  return (EXTENSION_ERROR_STATUSES as readonly unknown[]).includes(status) && typeof code === "string";
}

const PATH = /^\/$|^(?:\/(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[a-z][a-zA-Z0-9]*))+$/;
const SCOPE = /^[a-z][a-z0-9_-]*:[a-z][a-z0-9_]*$/;

/**
 * Every reason these routes are refused, each naming the extension and the
 * route; empty when they are accepted. With the platform's scopes, a route's
 * permission must be one of them or one the passport declares.
 */
export function checkRoutes(passport: ExtensionPassport, routes: readonly ExtensionRoute[], platformScopes?: readonly string[]): string[] {
  const refusals: string[] = [];
  const own = new Set(permissionsOf(passport));
  const scopes = platformScopes ? new Set(platformScopes) : null;
  const allowed = (permission: string) => own.has(permission) || (scopes ? scopes.has(permission) : SCOPE.test(permission) && !permission.startsWith(`${passport.key}:`));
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
    else if (!allowed(route.permission)) refuse(`"${route.permission}" is neither the platform's nor one this extension declares`);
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
