import "server-only";
import { asc, desc, eq, or } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  artikel,
  diktatMateri,
  ide,
  imporBundle,
  itemImporBundle,
  setFlashcard,
  solutionCollections,
} from "@/db/schema";
import { matchesCourseIdentity, type ResolvedCourseIdentity } from "@/lib/admin/course-identity";
import {
  resolveLegacyBundleTarget,
  type CourseReviewKind,
  type LegacyBundleTarget,
} from "@/lib/admin/course-review-shared";

export { resolveFirstLegacyBundleTarget, resolveLegacyBundleTarget } from "@/lib/admin/course-review-shared";
export type { LegacyBundleTarget } from "@/lib/admin/course-review-shared";

async function verifyLegacyTarget(
  identity: ResolvedCourseIdentity,
  target: LegacyBundleTarget,
  entityId: string,
  bundleId: string,
): Promise<boolean> {
  if (target.kind === "idea") {
    const [row] = await db
      .select({ courseId: ide.mataKuliahId })
      .from(ide)
      .where(eq(ide.id, entityId))
      .limit(1);
    return Boolean(row && matchesCourseIdentity(row.courseId, identity));
  }
  if (target.kind === "article") {
    const [row] = await db
      .select({ courseId: artikel.mataKuliahId })
      .from(artikel)
      .where(or(eq(artikel.id, target.itemId), eq(artikel.slug, target.itemId)))
      .orderBy(desc(artikel.version))
      .limit(1);
    return Boolean(row && matchesCourseIdentity(row.courseId, identity));
  }
  if (target.kind === "diktat") {
    const [row] = await db
      .select({ courseId: diktatMateri.mataKuliahId })
      .from(diktatMateri)
      .where(eq(diktatMateri.id, target.itemId))
      .limit(1);
    return Boolean(row && matchesCourseIdentity(row.courseId, identity));
  }
  if (target.kind === "flashcard") {
    const [row] = await db
      .select({ courseId: setFlashcard.mataKuliahId })
      .from(setFlashcard)
      .where(eq(setFlashcard.id, target.itemId))
      .limit(1);
    return Boolean(row && matchesCourseIdentity(row.courseId, identity));
  }
  const [row] = await db
    .select({ courseId: solutionCollections.courseId })
    .from(solutionCollections)
    .where(
      or(
        eq(solutionCollections.importId, bundleId),
        eq(solutionCollections.id, bundleId),
        eq(solutionCollections.id, target.itemId),
        eq(solutionCollections.productId, target.itemId),
        eq(solutionCollections.productId, entityId),
      ),
    )
    .orderBy(desc(solutionCollections.version), desc(solutionCollections.updatedAt))
    .limit(1);
  return Boolean(row && matchesCourseIdentity(row.courseId, identity));
}

/**
 * Old bundle detail URLs redirect into the entity-first review workspace.
 * Solutions resolve through the bundle import id itself so every linked
 * collection version stays reachable.
 * Each target is verified in its entity table (course included) before an
 * item link is emitted; the first verifiable mappable item wins, and when
 * none verifies the redirect falls back to the first mappable kind list.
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
    .select({
      entityType: itemImporBundle.entityType,
      entityId: itemImporBundle.entityId,
      entityVersion: itemImporBundle.entityVersion,
    })
    .from(itemImporBundle)
    .where(eq(itemImporBundle.imporBundleId, bundle.id))
    .orderBy(asc(itemImporBundle.createdAt), asc(itemImporBundle.id));

  let firstMappableKind: CourseReviewKind | null = null;
  for (const item of items) {
    const target = resolveLegacyBundleTarget(item.entityType, item.entityId, item.entityVersion, bundle.id);
    if (!target) continue;
    if (!firstMappableKind) firstMappableKind = target.kind;
    const verified = await verifyLegacyTarget(identity, target, item.entityId, bundle.id);
    if (verified) {
      return `${base}?kind=${target.kind}&item=${encodeURIComponent(target.itemId)}`;
    }
  }

  return `${base}?kind=${firstMappableKind ?? fallbackKind}`;
}
