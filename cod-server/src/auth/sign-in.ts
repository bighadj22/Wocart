/**
 * The store's sign-in: Better Auth on the store's own D1, reached only
 * through the dashboard's forwarder (`./routes.ts`). The browser sees it at
 * the dashboard's address, so the cookies are first-party there and the
 * dashboard holds no secret, binding or database of its own.
 *
 * - Sessions live in D1 only, read on every check: sign-out and turning a
 *   member off take effect at once.
 * - Rate limits are counted in D1 per client address (the forwarder signs it).
 * - The API key is never returned, and a JWT is issued only together with an
 *   identity the session check accepted, its role read from D1.
 * - A member's photo is answered by its URL, and set at /api/profile/photo only.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { customSession, getJwtToken, jwt, type JwtOptions } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import type { AppDb } from "@/db";
import { users, userScopes } from "@/db/schema";
import { getStore } from "../../../cod-shared/queries/stores";
import { renderPasswordResetEmail } from "../../../cod-shared/lib/email-templates";
import { sendTransactionalEmail } from "../../../cod-shared/lib/transactional-email";
import { FORWARDED_CLIENT_IP_HEADER } from "../../../cod-shared/lib/forwarded-request";
import type { SignInConfig } from "./config";

export function createSignIn(db: AppDb, config: SignInConfig, photoUrl: (image: string | null | undefined) => string | null) {
  const jwtOptions = {
    disableSettingJwtHeader: true,
    jwt: {
      issuer: config.dashboardOrigin,
      audience: config.apiOrigin,
      definePayload: ({ user }: { user: { id: string; email: string; role?: string | null } }) => ({
        id: user.id,
        email: user.email,
        role: user.role ?? "staff",
      }),
    },
  } satisfies JwtOptions;

  return betterAuth({
    baseURL: config.dashboardOrigin,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: "sqlite", usePlural: true, transaction: false }),
    trustedOrigins: config.trustedOrigins,
    disabledPaths: ["/token"],
    databaseHooks: {
      user: {
        update: {
          before: async (change) => {
            if (change.image !== undefined) throw APIError.from("BAD_REQUEST", { message: "Send a photo to /api/profile/photo", code: "PHOTO_NOT_SET_HERE" });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const account = await db.select({ status: users.status }).from(users).where(eq(users.id, session.userId)).get();
            if (account?.status !== "active") throw APIError.from("FORBIDDEN", { message: "This account is turned off", code: "USER_INACTIVE" });
          },
        },
      },
    },
    session: {
      storeSessionInDatabase: true,
    },
    advanced: {
      disableOriginCheck: false,
      disableCSRFCheck: false,
      ipAddress: {
        ipAddressHeaders: [FORWARDED_CLIENT_IP_HEADER],
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/request-password-reset": { window: 3600, max: 3 },
        "/sign-in/magic-link": { window: 3600, max: 5 },
        "/get-session": { window: 60, max: 600 },
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      disableSignUp: true,
      /**
       * Runs only for a member who exists, while Better Auth answers an unknown
       * email the same way: it never throws and never changes the answer, so
       * the reply cannot tell whether an email is a member's. The provider's
       * extra time for a real member is bounded by the 3-per-hour limit.
       */
      sendResetPassword: async ({ user, url, token }) => {
        try {
          const store = await getStore(db);
          const language = (user as { language?: string }).language === "ar" ? "ar" : "en";
          const email = renderPasswordResetEmail({ storeName: store?.name ?? "CodFlow", userName: user.name, resetUrl: url, language });
          const outcome = await sendTransactionalEmail(db, {
            to: user.email,
            subject: email.subject,
            html: email.html,
            text: email.text,
            idempotencyKey: `reset-${user.id}-${token.slice(0, 12)}`,
          });
          if (!outcome.sent && outcome.error) console.error("[auth] password-reset email failed:", outcome.error);
        } catch (err) {
          console.error("[auth] password-reset email error:", err);
        }
      },
    },
    user: {
      additionalFields: {
        /** `input: false`: a member can never set these through Better Auth; admins change them through PATCH /api/users/:id. */
        role: { type: "string", defaultValue: "staff", required: false, input: false },
        status: { type: "string", defaultValue: "active", required: false, input: false },
        apiKey: { type: "string", required: false, input: false, returned: false },
        language: { type: "string", defaultValue: "en", required: false },
      },
    },
    plugins: [
      customSession(async ({ user, session }, ctx) => {
        const [account, rows] = await db.batch([
          db.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, user.id)),
          db.select({ scope: userScopes.scope }).from(userScopes).where(eq(userScopes.userId, user.id)),
        ]);
        const current = account[0];
        if (current?.status !== "active") {
          await ctx.context.internalAdapter.deleteUserSessions(user.id);
          throw APIError.from("UNAUTHORIZED", { message: "This account is turned off", code: "USER_INACTIVE" });
        }

        const { apiKey: _apiKey, ...safeUser } = user as typeof user & { apiKey?: string };
        const identity = { ...safeUser, role: current.role, status: current.status, image: photoUrl(user.image) };
        ctx.setHeader(
          "set-auth-jwt",
          await getJwtToken({ ...ctx, context: { ...ctx.context, session: { session, user: identity } } }, jwtOptions),
        );
        return {
          user: identity,
          session,
          scopes: current.role === "admin" ? ["*"] : rows.map((r) => r.scope),
        };
      }),
      jwt(jwtOptions),
    ],
  });
}

export type SignIn = ReturnType<typeof createSignIn>;
