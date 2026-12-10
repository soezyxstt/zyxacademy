import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { ADMIN_ACADEMIC_NAMESPACES } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  return {
    title: pageTitle(t("metadata.academic.title")),
    description: t("metadata.academic.description"),
  };
}

export default async function AcademicLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ADMIN_ACADEMIC_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}

