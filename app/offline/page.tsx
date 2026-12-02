import type { Metadata } from "next";
import { OfflineStudentShell } from "@/components/offline/offline-student-shell";
import { env } from "@/lib/env";
import { getTranslations } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("core.offlineMetadata");
  return { title: t("title"), description: t("description") };
}

export default function OfflinePage() {
  return <OfflineStudentShell showLive={env.FEATURE_LIVE === "1"} />;
}
