import { studyMarkdown } from "@/lib/study/presentation";
import { getTranslations } from "@/lib/i18n/server";
import { formativeCheckResolutionErrors, getFormativeCheckLocale } from "@/lib/materials/formative-check-messages";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canAccessCourseContent, resolveCourseAccess } from "@/lib/student/course-access";
import {
  formativeCheckLocatorSchema,
  resolvePublishedFormativeCheck,
} from "@/lib/materials/formative-check-server";
import { formativeAnswerForReveal } from "@/lib/materials/formative-check-answer";
import { interactiveDocumentsInMarkdown } from "@/lib/materials/interactive-document-authorization";
import { mintInteractiveDocumentGrant } from "@/lib/materials/interactive-document-grant";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const locale = await getFormativeCheckLocale(request);
  const t = await getTranslations("learning.formative.api", locale);
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: t("sessionRequired") }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
  }

  const parsed = formativeCheckLocatorSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: t("invalidLocator") }, { status: 400 });

  try {
    const resolved = await resolvePublishedFormativeCheck(parsed.data);
    if (!resolved.ok) {
      const failure = formativeCheckResolutionErrors[resolved.code];
      return NextResponse.json({ error: t(failure?.message ?? "revealUnavailable") }, { status: failure?.status ?? 500 });
    }

    const access = await resolveCourseAccess({ courseId: resolved.context.article.courseId, userId: session.user.id });
    if (!canAccessCourseContent(access, "article", resolved.context.article.examScope?.chapterIds ?? [resolved.context.article.chapterId])) {
      return NextResponse.json({ error: t("accessDenied") }, { status: 403 });
    }

    const formativeCheck = resolved.context.formativeCheck;
    const answer = formativeAnswerForReveal({
      ...formativeCheck,
      options: formativeCheck.options?.map(option => ({
        ...option,
        text: studyMarkdown(locale, option.text, option.translations, "text"),
      })),
    });
    const explanation = studyMarkdown(locale, formativeCheck.explanation, formativeCheck.translations, "explanation");
    const visualAccess = Object.fromEntries(([ ["answer", answer], ["explanation", explanation] ] as const).flatMap(([field, text]) => interactiveDocumentsInMarkdown(text).length ? [[field, mintInteractiveDocumentGrant({ userId: session.user.id, ...parsed.data, field }, process.env.BETTER_AUTH_SECRET ?? "")]] : []));
    return NextResponse.json({ answer, explanation, visualAccess }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error(
      "POST /api/materials/formative-check/reveal failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return NextResponse.json({ error: t("revealFailed") }, { status: 500 });
  }
}
