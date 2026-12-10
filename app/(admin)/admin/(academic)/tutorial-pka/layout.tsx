import type { ReactNode } from "react";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function AdminTutorialPkaLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, ["adminOps", "learning", "studentCourse", "zyra"]);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      {children}
    </LocaleMessagesScope>
  );
}
