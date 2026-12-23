/**
 * An extension's server routes, framework-free (experimental). A route says
 * its method, path, the permission a member needs and the body it takes; its
 * `handle` gets the request and the extension's `ctx`, and answers
 * `{ status, body }` or a `Response`. The platform does the rest: sign-in,
 * the permission, reading the body within its limit, the error shape, the
 * OpenAPI listing, and keeping the extension's secrets out of every error.
 */
import type { ExtensionContext } from "./context.js";
import { type ExtensionPassport } from "./passport.js";
export declare const ROUTE_METHODS: readonly ["GET", "POST", "PUT", "PATCH", "DELETE"];
export type RouteMethod = (typeof ROUTE_METHODS)[number];
export declare const BODY_MODES: readonly ["none", "json", "bytes"];
export type BodyMode = (typeof BODY_MODES)[number];
/** Bytes a request body may have: by default, and at most. */
export declare const BODY_LIMITS: {
    readonly json: {
        readonly default: number;
        readonly max: number;
    };
    readonly bytes: {
        readonly default: number;
        readonly max: number;
    };
};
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
export declare const EXTENSION_ERROR_STATUSES: readonly [400, 403, 404, 409, 422, 429];
export type ExtensionErrorStatus = (typeof EXTENSION_ERROR_STATUSES)[number];
/**
 * An answer an extension gives on purpose: its status, code and message reach
 * the caller as they are, filed as the platform files its own (400 and 422
 * VALIDATION, 403 AUTHENTICATION, the rest BUSINESS_LOGIC). Any other error
 * the route throws reaches the caller
 * only as "The extension failed". The platform knows it by a mark it carries,
 * not by its class, so one from another copy of this package counts the same.
 */
export declare class ExtensionError extends Error {
    readonly status: ExtensionErrorStatus;
    readonly code: string;
    constructor(status: ExtensionErrorStatus, code: string, message: string);
}
/** Whether an error is an `ExtensionError`, from any copy of this package, with a status and code the platform passes on. */
export declare function isExtensionError(error: unknown): error is ExtensionError;
/**
 * Every reason these routes are refused, each naming the extension and the
 * route; empty when they are accepted. With the platform's scopes, a route's
 * permission must be one of them or one the passport declares.
 */
export declare function checkRoutes(passport: ExtensionPassport, routes: readonly ExtensionRoute[], platformScopes?: readonly string[]): string[];
