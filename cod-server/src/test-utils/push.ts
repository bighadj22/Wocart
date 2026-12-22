/** A browser's half of Web Push, for tests: it makes a subscription and reads what was encrypted for it (RFC 8291). */

import { base64Url } from "../../../cod-shared/push/base64url";
import type { DeviceSubscription } from "../../../cod-shared/push/model";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

export interface TestBrowser {
  subscription: DeviceSubscription;
  ecdh: ReturnType<typeof createECDH>;
  auth: Buffer;
}

export async function testBrowser(endpoint: string): Promise<TestBrowser> {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { subscription: { endpoint, p256dh: base64Url(ecdh.getPublicKey()), auth: base64Url(auth) }, ecdh, auth };
}

export async function openMessage({ ecdh, auth }: TestBrowser, body: Uint8Array): Promise<string> {
  const bytes = Buffer.from(body);
  const salt = bytes.subarray(0, 16);
  const keyLength = bytes[20]!;
  const sender = bytes.subarray(21, 21 + keyLength);
  const sealed = bytes.subarray(21 + keyLength);
  const secret = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), sender]), 32));
  const key = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: nonce\0", 12));
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  if (plain.at(-1) !== 2) throw new Error("Not the last record");
  return plain.subarray(0, -1).toString("utf8");
}
