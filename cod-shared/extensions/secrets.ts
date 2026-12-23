/**
 * The secrets an owner types in an extension's form, encrypted in the store's
 * database (AES-GCM). The key is derived from the store's own sign-in secret,
 * which lives in the server's configuration, so a copy of the database alone
 * opens none of them. Each is bound to its extension and its name: moved to
 * another row, it does not decrypt. When the sign-in secret changes they no
 * longer open and count as not set: the owner types them again.
 */
export interface SealedSecret {
  readonly v: 1;
  readonly iv: string;
  readonly data: string;
}

export const SECRET_MAX_CHARS = 4096;

const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

async function keyFrom(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("wocart"), info: encoder.encode("extension-secrets-v1") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const boundTo = (extension: string, name: string) => encoder.encode(`${extension}\n${name}`);

export async function sealSecret(storeSecret: string, extension: string, name: string, value: string): Promise<SealedSecret> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: boundTo(extension, name) }, await keyFrom(storeSecret), encoder.encode(value));
  return { v: 1, iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

/** The secrets that open, by name; one that does not open is left out. */
export async function openSecrets(storeSecret: string | undefined, extension: string, sealed: Readonly<Record<string, unknown>>): Promise<Map<string, string>> {
  const opened = new Map<string, string>();
  const entries = Object.entries(sealed);
  if (!storeSecret || entries.length === 0) return opened;
  const key = await keyFrom(storeSecret);
  await Promise.all(
    entries.map(async ([name, stored]) => {
      const { v, iv, data } = (stored ?? {}) as Partial<SealedSecret>;
      if (v !== 1 || typeof iv !== "string" || typeof data !== "string") return;
      try {
        const value = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: boundTo(extension, name) }, key, fromBase64(data));
        opened.set(name, new TextDecoder().decode(value));
      } catch {
        return;
      }
    }),
  );
  return opened;
}
