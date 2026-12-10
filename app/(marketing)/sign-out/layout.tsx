import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { MARKETING_NAMESPACES, MARKETING_ROUTE_SECTIONS, buildScopedMessages } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("marketing");
  return {
    title: pageTitle(t("signOut.title")),
    description: t("signOut.description"),
    robots: { index: false, follow: false },
  };
}

export default async function SignOutLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const catalogs = await getAppMessages(locale, MARKETING_NAMESPACES);
  const messages = buildScopedMessages(catalogs, { marketing: MARKETING_ROUTE_SECTIONS.signOut });
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
