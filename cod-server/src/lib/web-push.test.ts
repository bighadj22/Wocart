import { describe, expect, it } from "vitest";
import { base64Url, fromBase64Url } from "../../../cod-shared/push/base64url";
import { openMessage, testBrowser } from "@/test-utils/push";
import { PUSH_PLAINTEXT_MAX_BYTES, encryptMessage, newPushKeys, sendPush, vapidHeader } from "./web-push";

const ENDPOINT = "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV";
const NOW = new Date("2026-12-22T10:00:00.000Z");
const CONTACT = "https://app.acme.dz";

describe("the RFC 8291 example (section 5)", () => {
  const publicKey = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const to = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };

  it("gives the RFC's own bytes from the RFC's own keys", async () => {
    const raw = fromBase64Url(publicKey);
    const jwk = { kty: "EC", crv: "P-256", x: base64Url(raw.slice(1, 33)), y: base64Url(raw.slice(33)), ext: true };
    const curve = { name: "ECDH", namedCurve: "P-256" };
    const keys = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, true, ["deriveBits"]),
    } as CryptoKeyPair;
    const body = await encryptMessage("When I grow up, I want to be a watermelon", to, { keys, salt: fromBase64Url("DGv6ra1nlYgDCS1FRnbzlw") });
    expect(base64Url(body)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });
});

describe("a message", () => {
  it("is read by the browser it is for, in any language, and by no other", async () => {
    const browser = await testBrowser(ENDPOINT);
    const other = await testBrowser(ENDPOINT);
    const body = await encryptMessage("🛒 طلب جديد رقم 1024", browser.subscription);
    expect(await openMessage(browser, body)).toBe("🛒 طلب جديد رقم 1024");
    await expect(openMessage(other, body)).rejects.toThrow();
  });

  it("never uses the same key or salt twice", async () => {
    const browser = await testBrowser(ENDPOINT);
    const [a, b] = await Promise.all([encryptMessage("same", browser.subscription), encryptMessage("same", browser.subscription)]);
    expect(base64Url(a.slice(0, 16))).not.toBe(base64Url(b.slice(0, 16)));
    expect(base64Url(a.slice(21, 86))).not.toBe(base64Url(b.slice(21, 86)));
  });

  it("holds as much as every push service must accept, and no more", async () => {
    const browser = await testBrowser(ENDPOINT);
    expect((await encryptMessage("a".repeat(PUSH_PLAINTEXT_MAX_BYTES), browser.subscription)).byteLength).toBe(4096);
    await expect(encryptMessage("a".repeat(PUSH_PLAINTEXT_MAX_BYTES + 1), browser.subscription)).rejects.toThrow(/3993/);
  });
});

describe("the store's signature", () => {
  const parts = (header: string) => {
    const [, token, key] = header.match(/^vapid t=(\S+), k=(\S+)$/)!;
    const [head, claims, signature] = token!.split(".");
    const read = (text: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(text)));
    return { key: key!, signedText: `${head}.${claims}`, signature: fromBase64Url(signature!), head: read(head!), claims: read(claims!) };
  };

  it("names the push service, ends within a day, and is proven by the key it carries", async () => {
    const keys = await newPushKeys();
    const { key, signedText, signature, head, claims } = parts(await vapidHeader(ENDPOINT, keys, CONTACT, NOW));
    expect(key).toBe(keys.publicKey);
    expect(head).toEqual({ typ: "JWT", alg: "ES256" });
    expect(claims).toEqual({ aud: "https://push.example.net", exp: NOW.getTime() / 1000 + 12 * 60 * 60, sub: CONTACT });
    const verifying = await crypto.subtle.importKey("raw", fromBase64Url(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifying, signature, new TextEncoder().encode(signedText))).toBe(true);
  });

  it("is made once for all of a service's devices, again before it ends, and apart for each service and store", async () => {
    const keys = await newPushKeys();
    const first = await vapidHeader(ENDPOINT, keys, CONTACT, NOW);
    expect(await vapidHeader("https://push.example.net/push/another", keys, CONTACT, new Date(NOW.getTime() + 10 * 3600_000))).toBe(first);
    expect(await vapidHeader(ENDPOINT, keys, CONTACT, new Date(NOW.getTime() + 11 * 3600_000))).not.toBe(first);
    expect(await vapidHeader("https://web.push.apple.com/x", keys, CONTACT, NOW)).not.toBe(first);
    expect(parts(await vapidHeader(ENDPOINT, await newPushKeys(), CONTACT, NOW)).key).not.toBe(keys.publicKey);
  });
});

describe("the request", () => {
  it("carries what RFC 8030 asks and never follows a redirect", async () => {
    const browser = await testBrowser(ENDPOINT);
    let seen: { url: string; init: RequestInit } | undefined;
    const answer = await sendPush(
      { subscription: browser.subscription, keys: await newPushKeys(), contact: CONTACT, body: "hello", ttlSeconds: 3600, now: NOW },
      (async (url: string, init: RequestInit) => ((seen = { url, init }), new Response(null, { status: 201 }))) as unknown as typeof fetch,
    );
    expect(answer.status).toBe(201);
    expect(seen!.url).toBe(ENDPOINT);
    expect(seen!.init).toMatchObject({ method: "POST", redirect: "manual", headers: { TTL: "3600", Urgency: "high", "Content-Encoding": "aes128gcm", Authorization: expect.stringMatching(/^vapid t=/) } });
    expect(await openMessage(browser, seen!.init.body as Uint8Array<ArrayBuffer>)).toBe("hello");
  });
});
