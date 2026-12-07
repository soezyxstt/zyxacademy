"use server";

import { cookies } from "next/headers";
import { LOCALE_COOKIE_MAX_AGE, LOCALE_COOKIE_NAME } from "@zyx/lib/i18n/shared";
import { normalizeLocale, type Locale } from "@zyx/lib/i18n/locale";

function writeLocaleCookie(cookieStore: Awaited<ReturnType<typeof cookies>>, locale: Locale) {
  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
  });
}

export async function saveLocaleSelection(value: unknown): Promise<{ success: boolean }> {
  const locale = normalizeLocale(value);
  if (!locale) return { success: false };
  try {
    writeLocaleCookie(await cookies(), locale);
    return { success: true };
  } catch {
    return { success: false };
  }
}

export async function mirrorLocalePreferenceCookie(): Promise<{ success: boolean; locale?: Locale }> {
  return { success: false };
}

export async function inheritLocalePreferenceForNewAccount(): Promise<{ success: boolean; locale?: Locale }> {
  return { success: false };
}

export async function mirrorResolvedAccountLocaleCookie(value: unknown): Promise<{ success: boolean }> {
  const locale = normalizeLocale(value);
  if (!locale) return { success: false };
  try {
    writeLocaleCookie(await cookies(), locale);
    return { success: true };
  } catch {
    return { success: false };
  }
}
