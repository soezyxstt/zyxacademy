import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthUser, type AuthUser } from "@/lib/auth-session";
import { getEmailNotificationPreferences } from "@/lib/email-preferences/repository";
import { hasPeran } from "@/lib/auth/authorization";
import { getActivityNotificationPreferences } from "@/lib/notifications/activity-preferences";
import { getTranslations } from "@/lib/i18n/server";
import { createMetadata } from "@/lib/site";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UsernameCredentials } from "@/components/settings/username-credentials";
import { getProfileEditorData, ProfileEditor } from "../profile/edit/profile-editor";
import { NotificationPreferencesForm } from "./notifications/notification-preferences-form";
import { SettingsClient } from "./settings-client";
import { resolveSettingsTab } from "@/lib/settings-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const [common, student] = await Promise.all([getTranslations("common"), getTranslations("student")]);
  return createMetadata({ title: common("preferences"), description: student("settings.metadataDescription"), path: "/settings" });
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [account, query] = await Promise.all([getAuthUser(), searchParams]);
  const initialTab = resolveSettingsTab(query.tab);
  if (!account?.id) {
    const next = initialTab === "general" ? "/settings" : `/settings?tab=${initialTab}`;
    redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  }

  return (
    <SettingsClient
      initialTab={initialTab}
      credentials={<UsernameCredentials key={account.id} accountId={account.id} initialUsername={account.username} verified={account.emailVerified} />}
      profile={(
        <Suspense fallback={<SettingsProfilePanelSkeleton />}>
          <AccountProfile account={account} />
        </Suspense>
      )}
      email={(
        <Suspense fallback={<SettingsEmailPanelSkeleton />}>
          <AccountEmailPreferences account={account} />
        </Suspense>
      )}
    />
  );
}

async function AccountProfile({ account }: { account: AuthUser }) {
  const [editorData, t] = await Promise.all([getProfileEditorData(account), getTranslations("student")]);
  return (
    <ProfileEditor
      {...editorData}
      stayOnPage
      headerAction={(
        <Button asChild variant="outline" size="sm">
          <Link href="/profile">{t("settings.viewProfile")}</Link>
        </Button>
      )}
    />
  );
}

async function AccountEmailPreferences({ account }: { account: AuthUser }) {
  const [preferences, activityPreferences] = await Promise.all([
    getEmailNotificationPreferences(account.id), getActivityNotificationPreferences(account.id),
  ]);
  return <NotificationPreferencesForm accountEmail={account.email} initialPreferences={preferences} initialActivityPreferences={activityPreferences} isTutor={await hasPeran(account.id, "tutor")} />;
}

function SettingsProfilePanelSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-3xl space-y-(--group-gap)">
      <div aria-hidden="true" className="space-y-(--group-gap)">
        <div className="space-y-1 border-b border-border/40 pb-3">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        {[1, 2, 3].map((field) => (
          <div key={field} className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SettingsEmailPanelSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-3xl space-y-(--section-gap)">
      <div aria-hidden="true" className="space-y-(--section-gap)">
        <div className="space-y-1 border-b border-border/40 pb-3">
          <Skeleton className="h-6 w-44 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <div className="divide-y divide-border/25">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 rounded-lg py-(--row-padding)">
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="mt-0.5 h-4 w-56 max-w-full" />
              </div>
              <Skeleton className="h-6 w-11 shrink-0 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
