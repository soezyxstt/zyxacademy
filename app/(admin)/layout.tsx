import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth-session";
import { ensureLegacyIdentity } from "@/lib/auth/legacy-identity";
import { hasPeran } from "@/lib/auth/request-cache";
import { AdminSidebar } from "@/components/admin-sidebar";
import { ApplicationShell } from "@/components/application-shell";
import { OpsAiDrawer } from "@/components/admin/ops-ai/ops-ai-drawer";
import { OpsAiProvider } from "@/components/admin/ops-ai/ops-ai-context";
import { PushPermissionInit } from "@/components/notifications/push-permission-init";
import { CommandMenuProvider } from "@/components/command-menu";
import { ApplicationPage } from "@/components/application-page";
import {
  AdminMobileBottomNav,
  AdminMobileSubTabNav,
  AdminMobileTopNav,
} from "@/components/navigation/admin";
import { InitialSessionProvider } from "@/components/providers/initial-session-provider";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { toInitialSessionSeed } from "@/lib/auth/client-session-seed";
import { ADMIN_NAMESPACES, pickCatalogSections } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getAuthSession();
  if (!session?.user) redirect("/");
  await ensureLegacyIdentity(session.user.id);
  const [isAdmin, locale] = await Promise.all([
    hasPeran(session.user.id, "admin"),
    getAppLocale(),
  ]);
  if (!isAdmin) redirect("/");
  const [baseMessages, shellSlices] = await Promise.all([
    getAppMessages(locale, ADMIN_NAMESPACES),
    getAppMessages(locale, ["adminOps", "student", "learning"]),
  ]);
  const messages = {
    ...baseMessages,
    adminOps: pickCatalogSections(shellSlices.adminOps, ["opsAi", "opsUI", "analyticsSync", "links"]),
    student: pickCatalogSections(shellSlices.student, ["notificationPreferences"]),
    learning: pickCatalogSections(shellSlices.learning, ["catalog"]),
  };

  const initialSession = toInitialSessionSeed(session);

  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
    <InitialSessionProvider session={initialSession}>
    <CommandMenuProvider>
      <OpsAiProvider>
        <ApplicationShell
          showOrnaments={false}
          desktopSidebar={<AdminSidebar />}
          mobileTopNav={<AdminMobileTopNav />}
          mobileBottomNav={<AdminMobileBottomNav />}
          overlays={<><OpsAiDrawer accountId={session.user.id} /><PushPermissionInit /></>}
          mainClassName="transition-[width] duration-75"
        >
          <AdminMobileSubTabNav />
          <ApplicationPage>{children}</ApplicationPage>
        </ApplicationShell>
      </OpsAiProvider>
    </CommandMenuProvider>
    </InitialSessionProvider>
    </LocaleMessagesScope>
  );
}
