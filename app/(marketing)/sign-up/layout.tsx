import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { AUTH_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function SignUpLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, AUTH_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
