import "server-only";
import { asc, eq, or } from "drizzle-orm";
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
import type { CourseReviewKind } from "@/lib/admin/course-review-shared";
import { productVersionId } from "@/lib/bundle/product-identity";

export type LegacyBundleTarget = {
  kind: CourseReviewKind;
  itemId: string;
};

/**
 * Pure mapping from a legacy bundle item to a review workspace target.
 * Published product entities persist as productVersionId(id, version):
 * v1 keeps the raw id, v>=2 appends ":v{version}". Solutions keep using
 * the bundle id as the item; the detail loader resolves it via importId.
 */
export function resolveLegacyBundleTarget(
  entityType: string,
  entityId: string,
  entityVersion: number,
  bundleId: string,
): LegacyBundleTarget | null {
  switch (entityType) {
    case "idea":
      return { kind: "idea", itemId: entityId };
    case "article":
      return { kind: "article", itemId: productVersionId(entityId, entityVersion) };
    case "diktat":
      return { kind: "diktat", itemId: productVersionId(entityId, entityVersion) };
    case "flashcard_set":
      return { kind: "flashcard", itemId: productVersionId(entityId, entityVersion) };
    case "solution_collection":
    case "solution":
      return { kind: "solution", itemId: bundleId };
    default:
      return null;
  }
}

/** First mappable item wins; unmappable entity types are skipped. */
export function resolveFirstLegacyBundleTarget(
  items: readonly { entityType: string; entityId: string; entityVersion: number }[],
  bundleId: string,
): LegacyBundleTarget | null {
  for (const item of items) {
    const target = resolveLegacyBundleTarget(item.entityType, item.entityId, item.entityVersion, bundleId);
    if (target) return target;
  }
  return null;
}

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
