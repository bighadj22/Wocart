/**
 * Cloudflare Worker environment bindings.
 * Declared in wrangler.toml — keep this in sync.
 */

import type { DrainMessage } from "@/events/drain";
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  /** D1 database binding */
  DB: D1Database;
  /** The store's own R2 bucket, where its media is kept when MEDIA_HOST is `r2`; absent otherwise. */
  MEDIA_BUCKET?: R2Bucket;
  /** Where the store's media is kept: `imagekit` or `r2` (ADR 0021). Required. */
  MEDIA_HOST?: string;
  /** How browsers fetch the store's media: `imagekit`, `cloudflare` or `direct`. Required. */
  MEDIA_DELIVERY?: string;
  /** The URL a Media Key is appended to, e.g. `https://ik.imagekit.io/<id>/stores/<store>`. Required. */
  MEDIA_ORIGIN?: string;
  /** ImageKit's public key (MEDIA_HOST `imagekit`). */
  IMAGEKIT_PUBLIC_KEY?: string;
  /** ImageKit's private key (secret; MEDIA_HOST `imagekit`). */
  IMAGEKIT_PRIVATE_KEY?: string;
  /** The store's folder in the ImageKit account, e.g. `/stores/maysa` (MEDIA_HOST `imagekit`). */
  IMAGEKIT_FOLDER?: string;
  /**
   * Cloudflare Images binding: a review photo is re-encoded to WebP as it
   * arrives (which drops EXIF and GPS), and an AI agent's landing image too.
   * Without it reviews take no photos.
   */
  IMAGE_TRANSFORM?: ImagesBinding;
  /** Deployment environment: "development" | "production" */
  ENVIRONMENT: string;
  /** Worker URL for API documentation (e.g., "http://localhost:8787" or "https://api.yourdomain.com") */
  WORKER_URL?: string;
  /** Comma-separated list of allowed CORS origins (e.g., "http://localhost:3000,https://app.example.com") */
  ALLOWED_ORIGINS?: string;
  /**
   * Optional storefront fallback origin (e.g., "https://store.example.com").
   * Landing page share URLs prefer the store's own domain (stores.domain,
   * set by the merchant in Store Settings); this var is the fallback for
   * deployments without a custom domain yet.
   */
  STOREFRONT_URL?: string;

  // ─── MCP remote server (added MCP-8) ───────────────────────────────────────
  /**
   * Origin of the Better Auth OAuth Authorization Server (dashboard URL).
   * Used as the `iss` claim when verifying MCP bearer tokens AND to derive
   * the JWKS URL (`${BETTER_AUTH_URL}/api/auth/jwks`).
   */
  BETTER_AUTH_URL: string;
  /**
   * This Worker's own public origin. Used as the required `aud` claim when
   * verifying MCP bearer tokens — stops a token minted for tenant A from
   * being accepted against tenant B.
   */
  WORKER_SELF_URL: string;
  /**
   * Where Telegram sends the Telegram App's bot updates, when it is not
   * `WORKER_SELF_URL` — a tunnel to a local server, whose own URL Telegram
   * cannot reach. Optional; must be https.
   */
  TELEGRAM_UPDATES_ORIGIN?: string;
  /**
   * Where a carrier whose webhook Wocart registers itself (E-com Delivery)
   * sends it, when it is not `WORKER_SELF_URL` — a tunnel to a local server.
   * Optional; must be https.
   */
  CARRIER_WEBHOOKS_ORIGIN?: string;
  /**
   * Where payment providers send their webhooks, when it is not
   * `WORKER_SELF_URL` — a tunnel to a local server. Optional; must be https.
   */
  PAYMENT_WEBHOOKS_ORIGIN?: string;
  /**
   * A local fake of Meta's Graph API (`http://127.0.0.1:<port>`), for
   * developing ads reporting without a live token. Only a loopback address is
   * accepted; anything else is ignored and Meta itself is called.
   */
  META_GRAPH_URL?: string;
  /**
   * HMAC secret (>= 32 bytes) for the MCP OAuth login tickets: minted by the
   * sign-in relay after the dashboard session is confirmed, checked by
   * `/authorize`. Optional: when missing or too short, the MCP authorize flow
   * fails closed.
   */
  MCP_LOGIN_TICKET_SECRET?: string;

  // ─── Sign-in (Better Auth, reached through the dashboard's forwarder) ──────
  /**
   * Better Auth's secret (wrangler secret, >= 32 characters): signs the session
   * cookies and encrypts the signing keys in `jwkss`. A store that moves its
   * sign-in here keeps the value its dashboard had; another value signs every
   * member out and leaves the stored keys unreadable.
   */
  BETTER_AUTH_SECRET?: string;
  /**
   * Shared with the dashboard's host (wrangler secret, >= 32 bytes): proves a
   * sign-in request came through its forwarder, and for which client address
   * (`cod-shared/lib/forwarded-request.ts`). Can be changed at any time on
   * both sides together.
   */
  AUTH_FORWARD_SECRET?: string;
  /**
   * Comma-separated origins besides the dashboard's own (`BETTER_AUTH_URL`)
   * that may send sign-in requests, e.g. a `workers.dev` address used next to
   * the custom domain.
   */
  AUTH_TRUSTED_ORIGINS?: string;
  /** KV namespace for the MCP OAuth provider (clients, grants, tokens, props). */
  OAUTH_KV: KVNamespace;
  /**
   * KV namespace for rate limiting. Optional: the OTP send guards treat an
   * absent binding as "no local guard" (the provider's own limits remain the
   * hard bound) — a KV failure must never block a send.
   */
  RATE_LIMIT?: KVNamespace;
  /** OAuth helpers injected into `env` by the OAuthProvider before handlers run. */
  OAUTH_PROVIDER?: OAuthHelpers;
  /**
   * The events queue (ADR 0017). It carries only "work is due" and wakes the
   * drain (`src/events/drain.ts`), which processes the carriers' webhook inbox
   * and delivers Business Events. Required: every store's deployment
   * provisions it, with this Worker as its consumer.
   */
  EVENTS_QUEUE: Queue<DrainMessage>;
  /**
   * Signs review upload grants (wrangler secret). Without it the storefront
   * takes text reviews only.
   */
  REVIEW_UPLOAD_SECRET?: string;
  /**
   * Cloudflare rate-limit binding: review attempts per order number, so a
   * phone cannot be guessed for one order. Missing in local dev: no limit.
   */
  REVIEW_RATE_LIMITER?: RateLimit;
}
