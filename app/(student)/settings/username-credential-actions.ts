"use server";

import { headers } from "next/headers";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import { CREDENTIAL_SETUP_MAX_AGE, newPasswordSchema, usernameSchema } from "@/lib/auth/username-credential-policy";
import { createUsernameCredential } from "@/lib/auth/username-credentials";

export async function setUsernameCredential(expectedAccountId: string, formData: FormData) {
  const username = usernameSchema.safeParse(formData.get("username"));
  if (!username.success) return { status: "invalidUsername" } as const;
  const password = newPasswordSchema.safeParse(formData.get("password"));
  if (!password.success) return { status: "invalidPassword" } as const;

  try {
    const active = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true, disableRefresh: true } });
    if (!active?.user || active.user.id !== expectedAccountId) return { status: "accountChanged" } as const;
    if (active.user.username) return { status: "alreadySet", username: active.user.username } as const;
    if (!active.user.emailVerified) return { status: "unavailable" } as const;
    if (Date.now() - active.session.createdAt.getTime() >= CREDENTIAL_SETUP_MAX_AGE) return { status: "freshSignInRequired" } as const;

    const { password: { hash } } = await auth.$context;
    const passwordHash = await hash(password.data);
    return await createUsernameCredential(db, { userId: active.user.id, displayUsername: username.data, passwordHash });
  } catch {
    return { status: "saveFailed" } as const;
  }
}
