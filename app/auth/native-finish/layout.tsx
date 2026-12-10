import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { NATIVE_AUTH_SECTIONS, buildScopedMessages } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function NativeFinishLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const catalogs = await getAppMessages(locale, ["auth"]);
  const messages = buildScopedMessages(catalogs, { auth: NATIVE_AUTH_SECTIONS });
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
