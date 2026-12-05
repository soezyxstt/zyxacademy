import { isNativeIntake } from "@/lib/native/academic/intake-scope";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { recordOfflineChange } from "@/lib/offline/server-events";
import { db } from "@/db";
import { courseMaterials } from "@/db/schema";
import { auth } from "@/lib/auth";
import { hasPeran } from "@/lib/auth/authorization";
import { headers } from "next/headers";
import { storage } from "@/lib/storage";
import { enqueuePdfThumbnail } from "@/lib/thumbnail";
import {
  isValidSubcategory,
  normalizeLevel1Category,
  type CourseMaterialSubcategory,
} from "@/lib/course-materials";
import { assertSafeKey, joinKey, slugifySegment } from "@/lib/storage/keys";

const MAX_BATCH_FILES = 200;

const ItemSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["create", "overwrite"]),
  targetId: z.string().optional(),
  key: z.string().min(1),
  title: z.string().trim().min(1).max(255),
  type: z.enum(["materi", "soal", "pembahasan_soal", "materi_kelas", "contoh_soal"]),
  subcategory: z.string().nullable().optional(),
  year: z.number().int().min(1900).max(2100).nullable().optional(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  size: z.number().int().nonnegative(),
  chapterIds: z.array(z.string().min(1)).min(1).optional(),
});

const BodySchema = z.object({
  courseId: z.string().min(1),
  chapterIds: z.array(z.string().min(1)).optional(),
  items: z.array(ItemSchema).min(1).max(MAX_BATCH_FILES),
});

export async function POST(req: NextRequest) {
  if (isNativeIntake(req)) {
    const { handleNativeCoursePdfIntake } = await import("@/lib/native/academic/course-pdf-intake");
    return handleNativeCoursePdfIntake(req, "commit");
  }
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user || !(await hasPeran(session.user.id, "admin"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { courseId, chapterIds, items } = parsed.data;
  const prefix = joinKey("courses", slugifySegment(courseId), "materials");

  const seenKeys = new Set<string>();
  for (const item of items) {
    if (!item.key.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { error: `Key bukan PDF: ${item.id}` },
        { status: 400 }
      );
    }
    try {
      assertSafeKey(item.key);
    } catch {
      return NextResponse.json({ error: `Key tidak aman: ${item.id}` }, { status: 400 });
    }
    if (!item.key.startsWith(`${prefix}/`)) {
      return NextResponse.json(
        { error: `Key di luar folder mata kuliah: ${item.id}` },
        { status: 400 }
      );
    }
    if (seenKeys.has(item.key)) {
      return NextResponse.json(
        { error: `Key duplikat dalam batch: ${item.id}` },
        { status: 400 }
      );
    }
    seenKeys.add(item.key);

    const type = normalizeLevel1Category(item.type);
    if (
      item.subcategory &&
      !isValidSubcategory(type, item.subcategory)
    ) {
      return NextResponse.json(
        { error: `Sub-kategori tidak sesuai untuk item ${item.id}` },
        { status: 400 }
      );
    }

    const itemChapterIds =
      item.chapterIds && item.chapterIds.length > 0
        ? item.chapterIds
        : chapterIds ?? [];

    if (itemChapterIds.length === 0) {
      return NextResponse.json(
        { error: `Dokumen belum dikaitkan dengan bab: ${item.title}` },
        { status: 400 }
      );
    }

    if (item.action === "overwrite" && !item.targetId) {
      return NextResponse.json(
        { error: `Timpa memerlukan ID dokumen sasaran: ${item.id}` },
        { status: 400 }
      );
    }
  }

  const overwriteTargets = items
    .filter((i) => i.action === "overwrite" && i.targetId)
    .map((i) => i.targetId as string);

  const existingRows = overwriteTargets.length
    ? await db
        .select({ id: courseMaterials.id, fileUrl: courseMaterials.fileUrl })
        .from(courseMaterials)
        .where(
          and(
            eq(courseMaterials.courseId, courseId),
            inArray(courseMaterials.id, overwriteTargets)
          )
        )
    : [];

  const existingById = new Map(existingRows.map((row) => [row.id, row]));
  for (const item of items) {
    if (item.action !== "overwrite" || !item.targetId) continue;
    const target = existingById.get(item.targetId);
    if (!target) {
      return NextResponse.json(
        { error: `Dokumen sasaran timpa tidak ditemukan: ${item.targetId}` },
        { status: 404 }
      );
    }
  }

  let created = 0;
  let updated = 0;
  const replacedKeys = new Set<string>();
  const thumbnailTargets: Array<{ materialId: string; fileKey: string }> = [];

  await db.transaction(async (tx) => {
    for (const item of items) {
      const type = normalizeLevel1Category(item.type);
      const subcategory =
        typeof item.subcategory === "string" && item.subcategory.trim()
          ? (item.subcategory.trim() as CourseMaterialSubcategory)
          : null;

      const itemChapterIds =
        item.chapterIds && item.chapterIds.length > 0
          ? item.chapterIds
          : chapterIds ?? [];

      if (item.action === "overwrite" && item.targetId) {
        const target = existingById.get(item.targetId)!;
        replacedKeys.add(target.fileUrl);
        await tx
          .update(courseMaterials)
          .set({
            title: item.title,
            type,
            subcategory,
            year: item.year ?? null,
            fileUrl: item.key,
            checksum: item.checksum ?? null,
            thumbnailUrl: null,
            ...(itemChapterIds.length > 0 ? { chapterIds: itemChapterIds } : {}),
            updatedAt: new Date(),
          })
          .where(eq(courseMaterials.id, item.targetId));
        thumbnailTargets.push({ materialId: item.targetId, fileKey: item.key });
        updated += 1;
      } else {
        const materialId = randomUUID();
        await tx.insert(courseMaterials).values({
          id: materialId,
          courseId,
          title: item.title,
          type,
          subcategory,
          year: item.year ?? null,
          fileUrl: item.key,
          checksum: item.checksum ?? null,
          chapterIds: itemChapterIds,
        });
        thumbnailTargets.push({ materialId, fileKey: item.key });
        created += 1;
      }
    }
    await recordOfflineChange(tx, { kind: "course", courseId, action: "invalidate" });
  });

  for (const key of replacedKeys) {
    if (!key) continue;
    await storage.delete(key).catch((err) => {
      console.error("Failed to clean up overwritten course material:", err);
    });
  }

  // Enqueue thumbnail renders after commit so the worker always finds the row.
  // Relayed concurrently with bounded retries; a queue failure only logs and
  // never fails the commit, while the on-demand thumbnail GET requeues.
  await Promise.all(
    thumbnailTargets.map((target) =>
      enqueuePdfThumbnail({
        materialId: target.materialId,
        sourceType: "course_material",
        sourceVersion: target.fileKey,
      }),
    ),
  );

  revalidatePath("/admin/courses");
  revalidatePath(`/admin/courses/${courseId}`);
  revalidatePath(`/courses/${courseId}/material`);

  return NextResponse.json({ created, updated }, { status: 201 });
}
