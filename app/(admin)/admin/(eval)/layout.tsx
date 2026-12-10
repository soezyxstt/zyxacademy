import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { ADMIN_EVAL_NAMESPACES } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminEval");
  return {
    title: pageTitle(t("metadata.title")),
    description: t("metadata.description"),
  };
}

export default async function EvalLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ADMIN_EVAL_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}

