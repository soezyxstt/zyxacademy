import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { createTranslator } from "next-intl";
import type { getTranslations as nextGetTranslations } from "next-intl/server";
import { LOCALE_COOKIE_NAME } from "@zyx/lib/i18n/shared";
import { DEFAULT_NAMESPACES, loadCatalog } from "@zyx/lib/i18n/catalogs";
import { normalizeLocale, resolveLocale, type Locale } from "@zyx/lib/i18n/locale";

/**
 * Marketing locale resolution without any account or database read.
 * Priority mirrors the LMS app minus the stored account preference:
 * explicit URL locale header, cookie, Accept-Language, then default.
 */
const resolveRequestLocale = cache(async (): Promise<{ locale: Locale; accountPreference: Locale | null }> => {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const explicitUrlLocale = normalizeLocale(requestHeaders.get("x-app-locale"));
  if (explicitUrlLocale) return { locale: explicitUrlLocale, accountPreference: null };
  return {
    locale: resolveLocale({
      cookieLocale: cookieStore.get(LOCALE_COOKIE_NAME)?.value,
      acceptLanguage: requestHeaders.get("accept-language"),
    }),
    accountPreference: null,
  };
});

export async function getAppLocale(): Promise<Locale> {
  return (await resolveRequestLocale()).locale;
}

export async function getAppLocaleResolution() {
  return resolveRequestLocale();
}

const getRequestCatalog = cache(loadCatalog);

const getNamespaceTranslator = cache(async (locale: Locale, namespace: string) => {
  const rootNamespace = namespace.split(".")[0];
  const messages = { [rootNamespace]: await getRequestCatalog(locale, rootNamespace) };
  return createTranslator({
    locale,
    messages,
    namespace,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }) as unknown as Awaited<ReturnType<typeof nextGetTranslations>>;
});

export async function getTranslations(namespace: string, locale?: Locale) {
  return getNamespaceTranslator(locale ?? (await getAppLocale()), namespace);
}

const getRequestMessages = cache(async (locale: Locale, key: string) => {
  const namespaces = key ? key.split(",") : DEFAULT_NAMESPACES;
  return Object.fromEntries(
    await Promise.all(
      namespaces.map(async (namespace) => [namespace, await getRequestCatalog(locale, namespace)] as const),
    ),
  );
});

export async function getAppMessages(locale: Locale, namespaces?: readonly string[]) {
  return getRequestMessages(locale, namespaces ? namespaces.join(",") : "");
}
