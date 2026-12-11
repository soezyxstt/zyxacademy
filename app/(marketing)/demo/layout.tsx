import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { MARKETING_NAMESPACES, MARKETING_ROUTE_SECTIONS, STUDENT_NAMESPACES, buildScopedMessages } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function DemoLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const [studentMessages, marketingCatalogs] = await Promise.all([
    getAppMessages(locale, [...STUDENT_NAMESPACES, "notifications"]),
    getAppMessages(locale, MARKETING_NAMESPACES),
  ]);
  const messages = {
    ...studentMessages,
    ...buildScopedMessages(marketingCatalogs, { marketing: MARKETING_ROUTE_SECTIONS.demo }),
  };
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
