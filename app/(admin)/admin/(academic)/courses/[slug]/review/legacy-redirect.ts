import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { imporBundle, itemImporBundle } from "@/db/schema";
import { matchesCourseIdentity, type ResolvedCourseIdentity } from "@/lib/admin/course-identity";
import type { CourseReviewKind } from "@/lib/admin/course-review-shared";

const ENTITY_KIND_MAP: Record<string, CourseReviewKind> = {
  idea: "idea",
  article: "article",
  diktat: "diktat",
  flashcard_set: "flashcard",
  solution_collection: "solution",
  solution: "solution",
};

/**
 * Old bundle detail URLs redirect into the entity-first review workspace.
 * The first mappable bundle item wins; solutions resolve through the bundle
 * import id itself so every linked collection version stays reachable.
 */
export async function resolveLegacyBundleReviewHref(
  identity: ResolvedCourseIdentity,
  bundleId: string,
  fallbackKind: CourseReviewKind,
): Promise<string> {
  const base = `/admin/courses/${encodeURIComponent(identity.slug)}/review`;
  const [bundle] = await db
    .select({ id: imporBundle.id, courseId: imporBundle.courseId })
    .from(imporBundle)
    .where(eq(imporBundle.id, bundleId))
    .limit(1);
  if (!bundle || !matchesCourseIdentity(bundle.courseId, identity)) {
    return `${base}?kind=${fallbackKind}`;
  }

  const items = await db
    .select({ entityType: itemImporBundle.entityType, entityId: itemImporBundle.entityId })
    .from(itemImporBundle)
    .where(eq(itemImporBundle.imporBundleId, bundle.id))
    .orderBy(asc(itemImporBundle.createdAt), asc(itemImporBundle.id));

  for (const item of items) {
    const kind = ENTITY_KIND_MAP[item.entityType];
    if (!kind) continue;
    const targetId = kind === "solution" ? bundle.id : item.entityId;
    return `${base}?kind=${kind}&item=${encodeURIComponent(targetId)}`;
  }

  return `${base}?kind=${fallbackKind}`;
}
