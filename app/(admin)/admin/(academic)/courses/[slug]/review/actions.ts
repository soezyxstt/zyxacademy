"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { imporBundle } from "@/db/schema";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { matchesCourseIdentity, resolveCourseIdentity } from "@/lib/admin/course-identity";
import { loadCourseReviewDetail } from "@/lib/admin/course-review";
import { setDirectArticleStatus } from "@/lib/authoring/direct/article-service";
import { migrateBundleDraftToDirect } from "@/lib/authoring/direct/bundle-migration-service";
import { setDirectDiktatStatus } from "@/lib/authoring/direct/diktat-service";
import { setDirectFlashcardStatus } from "@/lib/authoring/direct/flashcard-service";
import { setDirectIdeaStatus } from "@/lib/authoring/direct/idea-service";
import { setDirectSolutionStatus } from "@/lib/authoring/direct/solution-service";
import { DirectAuthoringError } from "@/lib/authoring/direct/shared";
import { COURSE_REVIEW_KINDS, type CourseReviewKind } from "@/lib/admin/course-review-shared";

export type CourseReviewActionResult =
  | { success: true }
  | { success: false; code: "REVISION_CONFLICT" | "NOT_FOUND" | "FAILED" };

type TargetStatus = "draft" | "published" | "withdrawn";

export async function setCourseReviewItemStatusAction(input: {
  slug: string;
  kind: CourseReviewKind;
  id: string;
  revision: string;
  status: TargetStatus;
}): Promise<CourseReviewActionResult> {
  if (
    typeof input?.slug !== "string" ||
    !input.slug.trim() ||
    typeof input.id !== "string" ||
    !input.id.trim() ||
    typeof input.revision !== "string" ||
    !input.revision.trim() ||
    !(COURSE_REVIEW_KINDS as readonly string[]).includes(input.kind) ||
    (input.status !== "draft" && input.status !== "published" && input.status !== "withdrawn")
  ) {
    return { success: false, code: "FAILED" };
  }
  try {
    const { user } = await assertAdmin();
    const identity = await resolveCourseIdentity(input.slug);
    if (!identity) return { success: false, code: "NOT_FOUND" };

    const detail = await loadCourseReviewDetail(identity, input.kind, input.id);
    if (!detail) return { success: false, code: "NOT_FOUND" };

    const actor = { actorId: user.id, canPublish: true, canWithdraw: true, expectedRevision: input.revision };
    if (input.kind === "idea") {
      await setDirectIdeaStatus(db, { ...actor, id: detail.id, status: input.status });
    } else if (input.kind === "article") {
      await setDirectArticleStatus(db, { ...actor, id: detail.id, status: input.status });
    } else if (input.kind === "diktat") {
      await setDirectDiktatStatus(db, { ...actor, id: detail.id, status: input.status });
    } else if (input.kind === "flashcard") {
      await setDirectFlashcardStatus(db, {
        ...actor,
        targetType: "set",
        id: detail.id,
        status: input.status === "withdrawn" ? "retired" : input.status,
      });
    } else {
      await setDirectSolutionStatus(db, { ...actor, id: detail.id, status: input.status });
    }

    revalidatePath(`/admin/courses/${encodeURIComponent(identity.slug)}/review`);
    return { success: true };
  } catch (error) {
    if (error instanceof DirectAuthoringError && error.code === "REVISION_CONFLICT") {
      return { success: false, code: "REVISION_CONFLICT" };
    }
    if (error instanceof DirectAuthoringError && error.code.endsWith("_NOT_FOUND")) {
      return { success: false, code: "NOT_FOUND" };
    }
    return { success: false, code: "FAILED" };
  }
}

export async function migrateLegacyBundleAction(input: {
  slug: string;
  importId: string;
}): Promise<CourseReviewActionResult> {
  if (
    typeof input?.slug !== "string" ||
    !input.slug.trim() ||
    typeof input.importId !== "string" ||
    !input.importId.trim()
  ) {
    return { success: false, code: "FAILED" };
  }
  try {
    const { user } = await assertAdmin();
    const identity = await resolveCourseIdentity(input.slug);
    if (!identity) return { success: false, code: "NOT_FOUND" };

    const [bundle] = await db
      .select({ courseId: imporBundle.courseId })
      .from(imporBundle)
      .where(eq(imporBundle.id, input.importId))
      .limit(1);
    if (!bundle || !matchesCourseIdentity(bundle.courseId, identity)) {
      return { success: false, code: "NOT_FOUND" };
    }

    await migrateBundleDraftToDirect(db, { actorId: user.id, importId: input.importId });
    revalidatePath(`/admin/courses/${encodeURIComponent(identity.slug)}/review`);
    return { success: true };
  } catch {
    return { success: false, code: "FAILED" };
  }
}
