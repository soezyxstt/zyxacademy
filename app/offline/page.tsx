import type { Metadata } from "next";
import { OfflineStudentShell } from "@/components/offline/offline-student-shell";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { STUDENT_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("core.offlineMetadata");
  return { title: t("title"), description: t("description") };
}

export default async function OfflinePage() {
  const locale = await getAppLocale();
  return (
    <LocaleMessagesScope initialLocale={locale} messages={await getAppMessages(locale, STUDENT_NAMESPACES)}>
      <OfflineStudentShell showLive={isFeatureFlagActive(env.FEATURE_LIVE)} />
    </LocaleMessagesScope>
  );
}
