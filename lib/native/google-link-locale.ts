import type { NextRequest } from "next/server";
import { resolveLocale } from "@/lib/i18n/locale";
import { LOCALE_COOKIE_NAME } from "@/lib/i18n/shared";

export async function getNativeGoogleLinkMessages(request: NextRequest) {
  const locale = resolveLocale({
    explicitUrlLocale: request.nextUrl.searchParams.get("locale"),
    cookieLocale: request.cookies.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  const { default: messages } = locale === "en"
    ? await import("@/messages/en/auth.json")
    : await import("@/messages/id/auth.json");
  return { locale, copy: messages.native.calendarLink, openApp: messages.native.openApp, returnTitle: messages.native.returnTitle };
}
