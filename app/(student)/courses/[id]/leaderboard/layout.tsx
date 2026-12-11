import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { buildScopedMessages, studentCourseTabSpec } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function CourseLeaderboardLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const spec = studentCourseTabSpec("leaderboard");
  const catalogs = await getAppMessages(locale, Object.keys(spec));
  const messages = buildScopedMessages(catalogs, spec);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
