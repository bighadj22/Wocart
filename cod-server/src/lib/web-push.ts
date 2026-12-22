/**
 * The Web Push protocol: one encrypted message to one browser subscription.
 * RFC 8291 (encryption), RFC 8292 (VAPID, who is sending) and RFC 8030 (the
 * request). What a message says and who receives it are decided elsewhere.
 */

import { base64Url, fromBase64Url } from "../../../cod-shared/push/base64url";
import type { PushKeys, PushSubscriptionKeys } from "../../../cod-shared/push/model";

type Bytes = Uint8Array<ArrayBuffer>;

/** The most a push service must accept (RFC 8291 §4). */
export const PUSH_PLAINTEXT_MAX_BYTES = 3993;
/** A signature is good for at most 24 hours (RFC 8292 §2); half leaves room for a clock that is off. */
const SIGNED_FOR_SECONDS = 12 * 60 * 60;
/** A signature is made again once less than this is left of it. */
const RENEWED_BEFORE_SECONDS = 60 * 60;
const RECORD_SIZE = 4096;
const TIMEOUT_MS = 10_000;

const encoder = new TextEncoder();
const EC = { name: "ECDH", namedCurve: "P-256" } as const;
const SIGNING = { name: "ECDSA", namedCurve: "P-256" } as const;

function joined(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

async function hkdf(salt: BufferSource, secret: BufferSource, info: BufferSource, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** What is random in each message; given only to reproduce the RFC's example. */
export interface MessageSecrets {
  keys: CryptoKeyPair;
  salt: Bytes;
}

const freshSecrets = async (): Promise<MessageSecrets> => ({
  keys: (await crypto.subtle.generateKey(EC, true, ["deriveBits"])) as CryptoKeyPair,
  salt: crypto.getRandomValues(new Uint8Array(16)),
});

/** `plaintext` as the `aes128gcm` body only this subscription's browser can read. */
export async function encryptMessage(plaintext: string, to: PushSubscriptionKeys, secrets?: MessageSecrets): Promise<Bytes> {
  const content = encoder.encode(plaintext);
  if (content.byteLength > PUSH_PLAINTEXT_MAX_BYTES) throw new Error(`A push message holds at most ${PUSH_PLAINTEXT_MAX_BYTES} bytes`);
  const { keys, salt } = secrets ?? (await freshSecrets());
  const theirs = fromBase64Url(to.p256dh);
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey } as SubtleCryptoDeriveKeyAlgorithm, keys.privateKey, 256));
  const secret = await hkdf(fromBase64Url(to.auth), shared, joined(encoder.encode("WebPush: info\0"), theirs, ours), 32);
  const contentKey = await crypto.subtle.importKey("raw", await hkdf(salt, secret, encoder.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const nonce = await hkdf(salt, secret, encoder.encode("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, contentKey, joined(content, Uint8Array.of(2))));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE);
  return joined(salt, recordSize, Uint8Array.of(ours.byteLength), ours, sealed);
}

/** A store's own sending key: the public half as browsers take it, the private half as it is kept. */
export async function newPushKeys(): Promise<PushKeys> {
  const pair = (await crypto.subtle.generateKey(SIGNING, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: base64Url(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer)),
    privateKey: base64Url(new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer)),
  };
}

/** Signatures still good, by key, push service and contact: one serves every device of a service (RFC 8292 §2). */
const signed = new Map<string, { header: string; until: number }>();
const SIGNED_KEPT = 50;

/** The `Authorization` header that says which store is sending, to the push service at `endpoint`. */
export async function vapidHeader(endpoint: string, keys: PushKeys, contact: string, now: Date): Promise<string> {
  const audience = new URL(endpoint).origin;
  const seconds = Math.floor(now.getTime() / 1000);
  const id = `${keys.publicKey} ${audience} ${contact}`;
  const kept = signed.get(id);
  if (kept && kept.until - seconds > RENEWED_BEFORE_SECONDS && kept.until - seconds <= SIGNED_FOR_SECONDS) return kept.header;

  const until = seconds + SIGNED_FOR_SECONDS;
  const json = (value: unknown) => base64Url(encoder.encode(JSON.stringify(value)));
  const claims = `${json({ typ: "JWT", alg: "ES256" })}.${json({ aud: audience, exp: until, sub: contact })}`;
  const key = await crypto.subtle.importKey("pkcs8", fromBase64Url(keys.privateKey), SIGNING, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(claims)));
  const header = `vapid t=${claims}.${base64Url(signature)}, k=${keys.publicKey}`;
  if (signed.size >= SIGNED_KEPT) signed.clear();
  signed.set(id, { header, until });
  return header;
}

export interface PushMessage {
  subscription: PushSubscriptionKeys & { endpoint: string };
  keys: PushKeys;
  /** An `https:` or `mailto:` address for the push service to reach whoever runs the store. */
  contact: string;
  body: string;
  /** How long the push service keeps it for a device that is off. */
  ttlSeconds: number;
  now: Date;
}

/** Send one message. A push service's answer is returned as it is; a redirect is never followed. */
export async function sendPush(message: PushMessage, fetch: typeof globalThis.fetch): Promise<Response> {
  const [authorization, body] = await Promise.all([
    vapidHeader(message.subscription.endpoint, message.keys, message.contact, message.now),
    encryptMessage(message.body, message.subscription),
  ]);
  return fetch(message.subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(message.ttlSeconds),
      Urgency: "high",
    },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}
