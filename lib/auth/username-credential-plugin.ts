import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, formCsrfMiddleware, getSessionFromCtx } from "better-auth/api";
import { username } from "better-auth/plugins/username";
import { CREDENTIAL_ACCOUNT_HEADER, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "./username-credential-policy";

export const usernameCredentialOptions = {
  disabledPaths: ["/sign-in/email", "/sign-up/email", "/is-username-available"],
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    requireEmailVerification: true,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
  },
};

export function usernameCredentialPlugin() {
  const plugin = username({ minUsernameLength: USERNAME_MIN_LENGTH, maxUsernameLength: USERNAME_MAX_LENGTH });
  return {
    ...plugin,
    hooks: {
      before: [{
        matcher: ctx => ctx.path === "/update-user",
        handler: createAuthMiddleware(async (ctx) => {
          if (ctx.body?.username !== undefined || ctx.body?.displayUsername !== undefined) {
            throw new APIError("BAD_REQUEST", { code: "CREDENTIAL_SETUP_REQUIRED" });
          }
        }),
      }, {
        matcher: ctx => ctx.path === "/unlink-account" && ctx.body?.providerId === "credential",
        handler: createAuthMiddleware(async () => {
          // Settings and username sign-in both rely on this provider staying linked.
          throw new APIError("BAD_REQUEST", { code: "CREDENTIAL_UNLINK_UNSUPPORTED" });
        }),
      }, {
        matcher: ctx => ctx.path === "/sign-in/username",
        handler: createAuthMiddleware({ use: [formCsrfMiddleware] }, async (ctx) => {
          if (typeof ctx.body?.password === "string" && ctx.body.password.length > PASSWORD_MAX_LENGTH) {
            throw new APIError("UNAUTHORIZED", { code: "INVALID_USERNAME_OR_PASSWORD" });
          }
        }),
      }, {
        matcher: ctx => ctx.path === "/change-password",
        handler: createAuthMiddleware(async (ctx) => {
          const expectedAccount = ctx.headers?.get(CREDENTIAL_ACCOUNT_HEADER);
          const active = await getSessionFromCtx(ctx, { disableCookieCache: true });
          if (!expectedAccount || active?.user.id !== expectedAccount) {
            throw new APIError("UNAUTHORIZED", { code: "CREDENTIAL_ACCOUNT_CHANGED" });
          }
          if (typeof ctx.body?.currentPassword === "string" && ctx.body.currentPassword.length > PASSWORD_MAX_LENGTH) {
            throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD" });
          }
        }),
      }, ...plugin.hooks.before],
    },
  } satisfies BetterAuthPlugin;
}
