/** Google Sheets, with a service account's key and `ctx.fetch`: only the calls the extension makes. */
import type { ExtensionContext } from "@wocart/extension";

/** Something the merchant can put right: its message says how. */
export class SheetProblem extends Error {
  constructor(
    readonly code: "KEY" | "LINK" | "SHARE" | "TAB" | "GOOGLE",
    message: string,
  ) {
    super(message);
    this.name = "SheetProblem";
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TIMEOUT_MS = 8000;

const base64url = (bytes: ArrayBuffer | Uint8Array<ArrayBuffer> | string): string => {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
  return btoa(Array.from(raw, (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

interface ServiceAccount {
  email: string;
  key: CryptoKey;
}

async function serviceAccount(json: string): Promise<ServiceAccount> {
  try {
    const { client_email: email, private_key: pem } = JSON.parse(json) as Record<string, unknown>;
    if (typeof email !== "string" || typeof pem !== "string") throw new Error();
    const der = Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")), (character) => character.charCodeAt(0));
    return { email, key: await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]) };
  } catch {
    throw new SheetProblem("KEY", "The key is not a Google service account's: paste the whole JSON file Google gave you");
  }
}

/** The file's id, from its link or on its own. */
export function spreadsheetId(link: string): string {
  const id = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(link)?.[1] ?? link.trim();
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(id)) throw new SheetProblem("LINK", "The link is not one of a Google Sheets file");
  return id;
}

export type Cell = string | number;
export interface Sheet {
  /** The account to share the file with. */
  readonly email: string;
  /** The first column, one text for each line, from the first line. */
  firstColumn(): Promise<string[]>;
  /** Writes whole lines over what they hold: `line` counts from 1. */
  write(lines: readonly { line: number; cells: readonly Cell[] }[]): Promise<void>;
  /** Adds lines under the last one that holds something. */
  append(lines: readonly (readonly Cell[])[]): Promise<void>;
}

export async function openSheet(ctx: ExtensionContext, file: string, tab: string, now: Date = new Date()): Promise<Sheet> {
  const account = await serviceAccount(ctx.secret!("SERVICE_ACCOUNT"));
  const signal = () => AbortSignal.timeout(TIMEOUT_MS);
  const seconds = Math.floor(now.getTime() / 1000);
  const claims = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(JSON.stringify({ iss: account.email, scope: SCOPE, aud: TOKEN_URL, iat: seconds, exp: seconds + 3600 }))}`;
  const signature = base64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", account.key, new TextEncoder().encode(claims)));
  const signedIn = await ctx.fetch!(TOKEN_URL, { method: "POST", signal: signal(), body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${claims}.${signature}` }) });
  if (signedIn.status === 400 || signedIn.status === 401) throw new SheetProblem("KEY", "Google does not accept this key any more: make a new one and paste it");
  if (!signedIn.ok) throw new SheetProblem("GOOGLE", `Google did not answer the sign-in (${signedIn.status})`);
  const { access_token: token } = (await signedIn.json()) as { access_token: string };

  const range = (cells: string) => `'${tab.replace(/'/g, "''")}'!${cells}`;
  const call = async <T>(path: string, body?: unknown): Promise<T> => {
    const response = await ctx.fetch!(`https://sheets.googleapis.com/v4/spreadsheets/${file}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      signal: signal(),
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 403) throw new SheetProblem("SHARE", `Share the file with ${account.email}, as an editor`);
    if (response.status === 404) throw new SheetProblem("LINK", "Google finds no file at this link");
    if (response.status === 400) throw new SheetProblem("TAB", `The file has no tab named "${tab}"`);
    if (!response.ok) throw new SheetProblem("GOOGLE", `Google Sheets did not answer (${response.status})`);
    return (await response.json()) as T;
  };
  return {
    email: account.email,
    async firstColumn() {
      const { values = [] } = await call<{ values?: unknown[][] }>(`values/${encodeURIComponent(range("A:A"))}?majorDimension=ROWS`);
      return values.map(([cell]) => String(cell ?? ""));
    },
    async write(lines) {
      if (lines.length === 0) return;
      await call("values:batchUpdate", { valueInputOption: "RAW", data: lines.map(({ line, cells }) => ({ range: range(`A${line}`), values: [cells] })) });
    },
    async append(lines) {
      if (lines.length === 0) return;
      await call(`values/${encodeURIComponent(range("A1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: lines });
    },
  };
}
