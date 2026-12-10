import type { ReactNode } from "react";
import { StudentTabReuse } from "@/components/navigation/student/student-tab-reuse";
import { StudentApplicationShell } from "@/components/student-application-shell";
import { InitialSessionProvider } from "@/components/providers/initial-session-provider";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { getAuthSession } from "@/lib/auth-session";
import { toInitialSessionSeed } from "@/lib/auth/client-session-seed";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { CelebrationListener } from "@/components/gamification/celebration-listener";
import { AppDownloadReminder } from "@/components/native/app-download-reminder";
import { getDownloadChannel } from "@/lib/native/published-release";
import { PushPermissionInit } from "@/components/notifications/push-permission-init";
import { STUDENT_SHELL_NAMESPACES, pickCatalogSections } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  const [session, locale] = await Promise.all([
    getAuthSession(),
    getAppLocale(),
  ]);
  const initialSession = toInitialSessionSeed(session);
  const [baseMessages, shellSlices] = await Promise.all([
    getAppMessages(locale, STUDENT_SHELL_NAMESPACES),
    getAppMessages(locale, ["studentCourse", "learning", "schedule"]),
  ]);
  const messages = {
    ...baseMessages,
    studentCourse: pickCatalogSections(shellSlices.studentCourse, ["tutorDrawer", "course"]),
    learning: pickCatalogSections(shellSlices.learning, ["courseCatalog", "catalog"]),
    schedule: pickCatalogSections(shellSlices.schedule, ["enrollment"]),
  };
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      <InitialSessionProvider session={initialSession}>
        <StudentTabReuse>
          <StudentApplicationShell personalizeTypographyAndSpacing showLive={isFeatureFlagActive(env.FEATURE_LIVE)} overlays={<><PushPermissionInit /><CelebrationListener /><AppDownloadReminder channel={getDownloadChannel()} /></>}>
            {children}
          </StudentApplicationShell>
        </StudentTabReuse>
      </InitialSessionProvider>
    </LocaleMessagesScope>
  );
}
