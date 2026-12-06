import { redirect } from "next/navigation";
import { pageTitle } from "@/lib/site";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { db } from "@/db";
import { courses } from "@/db/schema";
import { getEnrollmentTokens } from "./actions";
import { TokensDashboard } from "@/components/admin/tokens-dashboard";
import { AdminPageHeader } from "@/components/admin/page-header";
import { KeyRound } from "lucide-react";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("tokens.title")), description: t("tokens.description") };
}

export default async function AdminTokensPage() {
  try {
    await assertAdmin();
  } catch {
    redirect("/");
  }

  // Fetch the first token page and list of courses for dropdown selector.
  // The dashboard displays expired tokens with their status and delete action,
  // so it explicitly requests them instead of using the loader default.
  const [{ tokens: tokensList, total }, coursesList] = await Promise.all([
    getEnrollmentTokens({ includeExpired: true }),
    db.select({ id: courses.id, title: courses.title }).from(courses),
  ]);

  return (
    <div className="space-y-4">
      <AdminPageHeader
        icon={KeyRound}
        title={<TranslatedText namespace="adminOps" messageKey="tokens.title" />}
      />
      <TokensDashboard initialTokens={tokensList} initialTotal={total} coursesList={coursesList} />
    </div>
  );
}
