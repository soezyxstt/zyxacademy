import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import {
  SETTINGS_AUTH_SECTIONS,
  SETTINGS_NOTIFICATION_SECTIONS,
  buildScopedMessages,
} from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const catalogs = await getAppMessages(locale, ["auth", "notifications"]);
  const messages = buildScopedMessages(catalogs, {
    auth: SETTINGS_AUTH_SECTIONS,
    notifications: SETTINGS_NOTIFICATION_SECTIONS,
  });
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
