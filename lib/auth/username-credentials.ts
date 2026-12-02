import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { account, pengguna, user } from "@/db/schema";
import { hasDatabaseErrorCode } from "@/lib/database-retry";
import type { AppDatabase } from "@/lib/db";

export async function createUsernameCredential(
  db: AppDatabase,
  { userId, displayUsername, passwordHash }: { userId: string; displayUsername: string; passwordHash: string },
) {
  const username = displayUsername.toLowerCase();
  try {
    return await db.transaction(async (tx) => {
      const [identity] = await tx.select({ username: user.username, emailVerified: user.emailVerified, status: pengguna.status })
        .from(user).innerJoin(pengguna, eq(pengguna.id, user.id)).where(eq(user.id, userId)).for("update", { of: user });
      if (!identity || !identity.emailVerified || identity.status !== "active") return { status: "unavailable" } as const;
      if (identity.username) return { status: "alreadySet", username: identity.username } as const;

      const [credential] = await tx.select({ id: account.id, password: account.password }).from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, "credential"))).limit(1);
      if (credential?.password) return { status: "unavailable" } as const;

      // Claim the unique username and write its hash in the same transaction.
      await tx.update(user).set({ username, displayUsername }).where(eq(user.id, userId));
      if (credential) {
        await tx.update(account).set({ password: passwordHash }).where(eq(account.id, credential.id));
      } else {
        await tx.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: "credential", password: passwordHash });
      }
      return { status: "saved", username } as const;
    });
  } catch (error) {
    if (hasDatabaseErrorCode(error, ["23505"])) return { status: "usernameTaken" } as const;
    throw error;
  }
}
