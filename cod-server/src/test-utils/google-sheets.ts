/** Google's two addresses an extension writing to Sheets calls, in memory: the sign-in checks the key's signature, and the file keeps cells as Google does with RAW values. */
import { generateKeyPairSync, verify } from "node:crypto";

export type Row = (string | number)[];

export function googleSheets(file: string, tab = "Orders") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const email = "orders@shop.iam.gserviceaccount.com";
  const state = {
    rows: [] as Row[],
    shared: true,
    calls: [] as string[],
    /** Runs before the answer of each call: returns one to answer in its place. */
    before: (_call: string): Response | void | Promise<Response | void> => undefined,
    /** Runs once the file changed: throwing loses the answer, not the change. */
    after: (_call: string): void => undefined,
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const signedIn = (body: string): boolean => {
    const [head, claims, signature] = (new URLSearchParams(body).get("assertion") ?? "").split(".");
    const said = JSON.parse(Buffer.from(claims ?? "", "base64url").toString() || "{}") as Record<string, unknown>;
    return said["iss"] === email && said["aud"] === "https://oauth2.googleapis.com/token" && verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature ?? "", "base64url"));
  };
  const answer = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    const call = url.hostname === "oauth2.googleapis.com" ? "token" : path.endsWith(":batchUpdate") ? "write" : path.endsWith(":append") ? "append" : "read";
    state.calls.push(call);
    const instead = await state.before(call);
    if (instead) return instead;
    if (call === "token") return signedIn(await request.text()) ? json({ access_token: "ya29.test" }) : json({ error: "invalid_grant" }, 400);
    if (request.headers.get("authorization") !== "Bearer ya29.test") return json({ error: {} }, 401);
    if (!path.startsWith(`/v4/spreadsheets/${file}/`)) return json({ error: {} }, 404);
    if (!state.shared) return json({ error: {} }, 403);
    if (call === "read") {
      if (!path.endsWith(`'${tab}'!A:A`)) return json({ error: {} }, 400);
      return json({ values: state.rows.map((row) => (row[0] === undefined || row[0] === "" ? [] : [String(row[0])])) });
    }
    const sent = (await request.json()) as { valueInputOption?: string; data?: { range: string; values: [Row] }[]; values?: Row[] };
    if ((sent.valueInputOption ?? url.searchParams.get("valueInputOption")) !== "RAW") throw new Error("Google would read a cell that begins with = as a formula");
    if (call === "append") state.rows.push(...sent.values!);
    else for (const { range, values } of sent.data!) state.rows[Number(/!A(\d+)$/.exec(range)![1]) - 1] = values[0];
    state.after(call);
    return json({});
  };
  return {
    ...{ email, state },
    key: JSON.stringify({ type: "service_account", client_email: email, private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }),
    fetch: ((input: RequestInfo | URL, init?: RequestInit) => answer(new Request(input, init))) as typeof fetch,
  };
}
