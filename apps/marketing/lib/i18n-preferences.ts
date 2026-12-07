import type { Locale } from "@zyx/lib/i18n/locale";

/**
 * Marketing has no accounts or database. The stored preference lives on the
 * LMS origin, so these reads always resolve to no account preference and
 * writes are no-ops. The presentation cookie is handled client side.
 */
export async function getUserLocalePreference(_userId: string): Promise<Locale | null> {
  void _userId;
  return null;
}

export async function saveUserLocalePreference(_userId: string, _locale: Locale): Promise<void> {
  void _userId;
  void _locale;
}

export async function inheritUserLocalePreference(_userId: string, _locale: Locale): Promise<void> {
  void _userId;
  void _locale;
}
