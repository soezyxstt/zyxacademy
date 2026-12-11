import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { ADMIN_FORMS_NAMESPACES } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("forms.title")), description: t("forms.description") };
}

export default async function AdminFormsLayout({
  children,
}: {
  children: ReactNode;
}) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ADMIN_FORMS_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
