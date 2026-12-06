import type { ReactNode } from "react";
import { StudentTabReuse } from "@/components/navigation/student/student-tab-reuse";
import { StudentApplicationShell } from "@/components/student-application-shell";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { CelebrationListener } from "@/components/gamification/celebration-listener";
import { AppDownloadReminder } from "@/components/native/app-download-reminder";
import { getDownloadChannel } from "@/lib/native/published-release";
import { PushPermissionInit } from "@/components/notifications/push-permission-init";
import { STUDENT_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, STUDENT_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      <StudentTabReuse>
        <StudentApplicationShell personalizeTypographyAndSpacing showLive={isFeatureFlagActive(env.FEATURE_LIVE)} overlays={<><PushPermissionInit /><CelebrationListener /><AppDownloadReminder channel={getDownloadChannel()} /></>}>
          {children}
        </StudentApplicationShell>
      </StudentTabReuse>
    </LocaleMessagesScope>
  );
}
