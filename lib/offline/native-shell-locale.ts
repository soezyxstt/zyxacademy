import { resolveLocale, type Locale } from "../i18n/locale";

export function savedNativeShellLocale(origin: string): Locale | null {
  try {
    const saved = localStorage.getItem(`zyx:offline-language:${origin}`);
    return saved === "id" || saved === "en" ? saved : null;
  } catch {
    return null;
  }
}

export function saveNativeShellLocale(origin: string, locale: Locale): void {
  try { localStorage.setItem(`zyx:offline-language:${origin}`, locale); }
  catch { /* Keep the current selection if the host blocks storage. */ }
}

export function nativeShellLocale(origin: string, acceptLanguage: string | undefined): Locale {
  return savedNativeShellLocale(origin) ?? resolveLocale({ acceptLanguage });
}

/** Native list summaries may omit locale, but authorized records have a scope key. */
export function matchesNativeShellLocale(record: { scopeKey?: unknown; locale?: unknown }, origin: string, locale: Locale): boolean {
  if (record.locale !== undefined && record.locale !== locale) return false;
  if (typeof record.scopeKey !== "string") return false;
  try {
    const scope: unknown = JSON.parse(record.scopeKey);
    return Array.isArray(scope) && scope.length === 3 && scope[0] === origin
      && typeof scope[1] === "string" && scope[1].length > 0 && scope[2] === locale;
  } catch {
    return false;
  }
}
