import authEn from "../../../messages/en/auth.json";
import authId from "../../../messages/id/auth.json";
import marketingEn from "../../../messages/en/marketing.json";
import marketingId from "../../../messages/id/marketing.json";
import type { NativeAuthLocale } from "./login-intent";
import { resolveLocale } from "../../../lib/i18n/locale";

export const authCopy = {
  id: { ...authId, signOut: marketingId.signOut },
  en: { ...authEn, signOut: marketingEn.signOut },
};

export function authLocale(requested?: string | string[], devicePreference?: NativeAuthLocale | null): NativeAuthLocale {
  return resolveLocale({
    explicitUrlLocale: requested,
    cookieLocale: devicePreference,
    acceptLanguage: Intl.DateTimeFormat().resolvedOptions().locale,
  });
}
