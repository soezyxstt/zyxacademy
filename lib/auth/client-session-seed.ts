import type { InitialSessionData } from "@/components/providers/initial-session-provider";

type SessionUserLike = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  roles?: unknown;
};

/**
 * Extract only safe public user identity fields for SSR hydration seeding.
 * Never serialize session tokens or credentials into client HTML.
 */
export function toInitialSessionSeed(
  session: { user?: SessionUserLike | null } | null | undefined,
): InitialSessionData | null {
  const user = session?.user;
  if (!user?.id) return null;
  const roles = Array.isArray(user.roles)
    ? user.roles.filter((role): role is string => typeof role === "string")
    : null;
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      role: typeof user.role === "string" ? user.role : null,
      roles,
    },
  };
}
