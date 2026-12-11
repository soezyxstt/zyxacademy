import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { Button } from "@/components/ui/button";
import { MessageSquareText } from "lucide-react";
import { getAuthSession } from "@/lib/auth-session";
import { getStudentDiscussionListScope, requireDiscussionCourse, resolveDiscussionCourses } from "@/lib/discussions/access";
import { getSessionDiscussionActor } from "@/lib/discussions/session";
import { getEquippedZyraAppearance } from "@/lib/gamification/queries";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";
import { DiscussionClient, DiscussionWorkspaceShell } from "./discussion-client";

export function DiscussionPage({ courseId, surface }: { courseId?: string; surface: "student" | "tutor" | "admin" }) {
  const pageClassName = surface === "admin"
    ? "-mx-(--page-gutter) w-auto max-w-none px-0 pb-2 pt-0 md:mx-auto md:w-full md:max-w-full md:px-0 md:pb-2 md:pt-0"
    : "px-0 pb-2 pt-2 md:px-(--page-gutter) md:pb-3 md:pt-3";
  const backHref = courseId ? surface === "tutor" ? `/tutor/${encodeURIComponent(courseId)}` : `/courses/${encodeURIComponent(courseId)}` : undefined;
  // The actor is not known in the synchronous shell, so the fallback uses an empty viewer. The empty id keeps draft persistence inert until the async child resolves with the real viewer.
  const loadingViewer = { id: "", name: "", role: surface, skinId: null };
  return <ApplicationPage data-discussion-page spacing="space-y-(--compact-gap)" className={pageClassName}>
    <PageHeader title={<TranslatedText namespace="discussions" messageKey="title" />} backHref={backHref} className={backHref ? "px-3 md:px-0" : undefined} />
    <Suspense fallback={<DiscussionWorkspaceShell viewer={loadingViewer} label={<TranslatedText namespace="discussions" messageKey="loadingThread" />} channelLocked={Boolean(courseId)} />}>
      <DiscussionPageContent courseId={courseId} surface={surface} />
    </Suspense>
  </ApplicationPage>;
}

async function DiscussionPageContent({ courseId, surface }: { courseId?: string; surface: "student" | "tutor" | "admin" }) {
  const session = await getAuthSession();
  if (!session?.user?.id) redirect("/sign-in");
  const t = await getTranslations("discussions");
  let actor;
  let courseKey: string | undefined;
  try {
    actor = await getSessionDiscussionActor();
    if ((surface === "admin" && actor.role !== "admin") || (surface === "tutor" && actor.role !== "tutor" && actor.role !== "admin")) throw new Error();
    if (courseId) {
      const access = (await resolveDiscussionCourses(actor, [courseId])).get(courseId);
      if (!access?.hasFullContentAccess || access.reason) throw new Error();
      await requireDiscussionCourse(actor, access.canonicalCourseId, access.legacyCourseId);
      courseKey = access.canonicalCourseId ?? access.legacyCourseId ?? undefined;
      if (!courseKey) throw new Error();
    }
  } catch {
    return <AdminEmptyState icon={MessageSquareText} title={t("pageUnavailable")} description={t("accessChanged")} action={<Button asChild variant="outline"><Link href={surface === "student" ? "/dashboard" : surface === "tutor" ? "/tutor" : "/admin"}>{t("backDashboard")}</Link></Button>} />;
  }
  const [appearance, listAccess] = await Promise.all([
    getEquippedZyraAppearance(actor.id).catch(() => ({ skinId: null })),
    surface === "student" && actor.role === "student" && !courseId
      ? getStudentDiscussionListScope(actor).catch(() => null)
      : null,
  ]);
  const listScope = listAccess && session.session?.id ? { ...listAccess, sessionId: session.session.id } : undefined;
  const viewer = { id: actor.id, name: session.user.name || t("unknownUser"), role: actor.role, skinId: appearance.skinId };
  return <Suspense fallback={<DiscussionWorkspaceShell viewer={viewer} label={t("loadingThread")} channelLocked={Boolean(courseId)} />}>
    <DiscussionClient key={`${actor.id}:${courseKey ?? "all"}:${surface}`} viewer={viewer} courseId={courseKey} listScope={listScope} />
  </Suspense>;
}
