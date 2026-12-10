import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { getCourse } from "@/lib/course-utils";
import { STUDENT_LIVE_NAMESPACES } from "@/lib/i18n/catalogs";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const [course, t] = await Promise.all([getCourse(id), getTranslations("studentExtras.live")]);
  const courseTitle = course?.title;
  return {
    title: pageTitle(courseTitle ? t("courseLiveTitle", { course: courseTitle }) : t("title")),
    description: courseTitle
      ? t("metadataDescription", { course: courseTitle })
      : t("metadataDescriptionFallback"),
  };
}

export default async function LiveLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, STUDENT_LIVE_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
