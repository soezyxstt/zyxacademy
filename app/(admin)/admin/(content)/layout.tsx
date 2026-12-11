import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { ADMIN_CONTENT_NAMESPACES } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("contentSection.title")), description: t("contentSection.description") };
}

export default async function ContentLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ADMIN_CONTENT_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}

