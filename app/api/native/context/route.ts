import type { NextRequest } from "next/server";
import { getAuthSession } from "@/lib/auth-session";
import { resolveRoleDashboardPath } from "@/lib/auth/dashboard-entry";
import { ensureLegacyIdentity } from "@/lib/auth/legacy-identity";
import { getPeranCodes } from "@/lib/auth/request-cache";
import { resolveLocale } from "@/lib/i18n/locale";
import { getUserLocalePreference } from "@/lib/i18n/preferences";
import { LOCALE_COOKIE_NAME } from "@/lib/i18n/shared";
import type { NativeAccountContext } from "@/packages/native-session/context";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const session = await getAuthSession();
  if (!session?.user?.id) return new Response(null, { status: 401, headers });
  await ensureLegacyIdentity(session.user.id);
  const roles = await getPeranCodes(session.user.id);
  if (!roles.length) return new Response(null, { status: 403, headers });
  const result: NativeAccountContext = {
    accountId: session.user.id,
    sessionId: session.session.id,
    roles,
    locale: resolveLocale({
      accountPreference: await getUserLocalePreference(session.user.id),
      cookieLocale: request.cookies.get(LOCALE_COOKIE_NAME)?.value,
      acceptLanguage: request.headers.get("accept-language"),
    }),
    dashboard: resolveRoleDashboardPath(roles),
    display: { name: session.user.name, email: session.user.email },
  };
  return Response.json(result, { headers });
}
