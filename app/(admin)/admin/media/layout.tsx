import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { ADMIN_MEDIA_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function AdminMediaLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ADMIN_MEDIA_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
