/**
 * `/api/auth/*`: the store's sign-in, for the dashboard's forwarder only.
 *
 * Closed (503) until BETTER_AUTH_SECRET and AUTH_FORWARD_SECRET are set, and
 * refused (403) for any request the forwarder did not sign, so nobody can
 * reach sign-in around the dashboard or pick the address their attempts are
 * counted under. Better Auth answers everything else; the MCP sign-in relay
 * shares the same door.
 */
import { Hono } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ERROR_CODES } from "../../../cod-shared/errors/codes";
import { FORWARDED_SIGNATURE_HEADER, SIGN_IN_ANSWER_HEADER, verifyForwardedRequest } from "../../../cod-shared/lib/forwarded-request";
import { readSignInConfig } from "./config";
import { MCP_LOGIN_PATH, mcpLogin } from "./mcp-login";
import { photoUrls } from "@/lib/member-photo";
import { createSignIn } from "./sign-in";

export const signInRoutes = new Hono<AppContext>();

signInRoutes.use("*", async (c, next) => {
  await next();
  const marked = new Response(c.res.body, c.res);
  marked.headers.set(SIGN_IN_ANSWER_HEADER, "v1");
  c.res = marked;
});

signInRoutes.all("*", async (c) => {
  const config = readSignInConfig(c.env);
  if (!config) {
    return c.json(
      { error: "Sign-in is not configured on this server", code: ERROR_CODES.SIGN_IN_NOT_CONFIGURED, category: "AUTHENTICATION" },
      503,
    );
  }

  const forwarded = await verifyForwardedRequest({ secret: config.forwardSecret, request: c.req.raw });
  if (!forwarded.ok) {
    return c.json(
      { error: "Sign-in is reached through the dashboard", code: ERROR_CODES.SIGN_IN_NOT_FORWARDED, category: "AUTHENTICATION" },
      403,
    );
  }

  const headers = new Headers(c.req.raw.headers);
  headers.delete(FORWARDED_SIGNATURE_HEADER);
  const request = new Request(c.req.raw, { headers });
  const signIn = createSignIn(getDb(c.env.DB), config, photoUrls(c.env));
  if (new URL(request.url).pathname === MCP_LOGIN_PATH) return mcpLogin(request, signIn, config);
  return signIn.handler(request);
});
