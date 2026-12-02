import { and, eq, exists, inArray, notLike, or, sql } from "drizzle-orm";
import type { db } from "@/db";
import { aiMaterialInstances, artikel, courseMaterials, diktatMateri, diktats, imporBundle, itemImporBundle, websiteMaterials } from "@/db/schema";
import { revisionOf } from "@/lib/admin-mcp/revision";
import { validStudyMarkdownTranslation, type StudyTranslations } from "@/lib/study/presentation";
import { recordOfflineChange } from "@/lib/offline/server-events";
import { textDocumentSources, type TextDocumentDraft, type TextDocumentSource } from "@/packages/native-parity/academic/courses/text-document";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type TextDocumentChange = Omit<Extract<TextDocumentDraft, { action: "content" }>, "source" | "expectedRevision"> |
  Omit<Extract<TextDocumentDraft, { action: "status" }>, "source" | "expectedRevision">;

export function isTextDocumentSource(value: string): value is TextDocumentSource {
  return textDocumentSources.some(source => source === value);
}

/** Both native and web use these projections and enqueue the offline change in the same transaction. */
export async function writeCourseTextDocument(tx: Tx,
  target: { source: TextDocumentSource; id: string; courseIds?: readonly string[]; allowArticleSlug?: boolean },
  change: TextDocumentChange) {
  const { id, source, courseIds, allowArticleSlug } = target;
  const now = new Date();
  const canonicalFields = change.action === "status"
    ? { status: change.status, publishedAt: change.status === "published" ? now : null, updatedAt: now }
    : { title: change.title, contentMarkdown: change.markdown, babId: change.chapterId, updatedAt: now };
  const offlineAction = change.action === "status" && change.status === "draft" ? "delete" : "upsert";
  if (source === "canonical-article") {
    const rows = await tx.update(artikel).set(canonicalFields)
      .where(and(allowArticleSlug ? or(eq(artikel.id, id), eq(artikel.slug, id)) : eq(artikel.id, id),
        courseIds ? inArray(artikel.mataKuliahId, courseIds) : undefined))
      .returning({ id: artikel.id, courseId: artikel.mataKuliahId });
    for (const row of rows) await recordOfflineChange(tx, { kind: "article", resourceId: row.id, courseId: row.courseId, action: offlineAction });
    return rows;
  }
  if (source === "canonical-diktat") {
    const rows = await tx.update(diktatMateri).set(canonicalFields)
      .where(and(eq(diktatMateri.id, id), courseIds ? inArray(diktatMateri.mataKuliahId, courseIds) : undefined))
      .returning({ id: diktatMateri.id, courseId: diktatMateri.mataKuliahId });
    for (const row of rows) await recordOfflineChange(tx, { kind: "diktat", resourceId: row.id, courseId: row.courseId, action: offlineAction });
    return rows;
  }
  const fields = change.action === "status" ? { status: change.status }
    : { title: change.title, canonicalMarkdown: change.markdown, chapterId: change.chapterId ?? "" };
  const rows = await tx.update(websiteMaterials).set(fields)
    .where(and(eq(websiteMaterials.id, id), courseIds ? inArray(websiteMaterials.courseId, courseIds) : undefined))
    .returning({ id: websiteMaterials.id, courseId: websiteMaterials.courseId });
  for (const row of rows) await recordOfflineChange(tx, { kind: "course", courseId: row.courseId, action: "invalidate" });
  return rows;
}

type TranslationTarget = { id: string; source: string; courseIds: readonly string[] };
type DocumentTranslation = StudyTranslations<"title" | "contentMarkdown"> | null;

function documentTranslationRow(tx: Pick<Tx, "select">, { id, source, courseIds }: TranslationTarget, lock: boolean) {
  switch (source) {
    case "canonical-article": {
      const rows = tx.select({ title: artikel.title, translations: artikel.translations, body: artikel.contentMarkdown, structured: artikel.structureStatus })
        .from(artikel).where(and(eq(artikel.id, id), inArray(artikel.mataKuliahId, courseIds), inArray(artikel.status, ["draft", "in_review", "published"]))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    case "canonical-diktat": {
      const structured = exists(tx.select({ id: itemImporBundle.id }).from(itemImporBundle)
        .innerJoin(imporBundle, eq(itemImporBundle.imporBundleId, imporBundle.id))
        .where(and(eq(itemImporBundle.entityType, "diktat"), eq(itemImporBundle.entityVersion, diktatMateri.version),
          eq(itemImporBundle.status, "published"), eq(imporBundle.bundleType, "product"), inArray(imporBundle.version, [4, 5]),
          inArray(imporBundle.courseId, courseIds),
          eq(diktatMateri.id, sql`case when ${itemImporBundle.entityVersion} = 1 then ${itemImporBundle.entityId} else concat(${itemImporBundle.entityId}, ':v', ${itemImporBundle.entityVersion}) end`))));
      const rows = tx.select({ title: diktatMateri.title, translations: diktatMateri.translations,
        body: sql<string | null>`case when ${structured} then null else ${diktatMateri.contentMarkdown} end` })
        .from(diktatMateri).where(and(eq(diktatMateri.id, id), inArray(diktatMateri.mataKuliahId, courseIds), inArray(diktatMateri.status, ["draft", "in_review", "published"]))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    case "legacy-article": {
      const rows = tx.select({ title: websiteMaterials.title, translations: websiteMaterials.translations, body: websiteMaterials.canonicalMarkdown })
        .from(websiteMaterials).where(and(eq(websiteMaterials.id, id), inArray(websiteMaterials.courseId, courseIds), inArray(websiteMaterials.status, ["draft", "published"]))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    case "legacy-diktat": {
      const rows = tx.select({ title: diktats.title, translations: diktats.translations })
        .from(diktats).where(and(eq(diktats.id, id), inArray(diktats.courseId, courseIds), eq(diktats.status, "ready"))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    case "legacy-pdf": {
      const rows = tx.select({ title: courseMaterials.title, translations: courseMaterials.translations })
        .from(courseMaterials).where(and(eq(courseMaterials.id, id), inArray(courseMaterials.courseId, courseIds))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    case "legacy-generated": {
      const rows = tx.select({ title: aiMaterialInstances.title, translations: aiMaterialInstances.translations })
        .from(aiMaterialInstances).where(and(eq(aiMaterialInstances.id, id), inArray(aiMaterialInstances.courseId, courseIds), notLike(aiMaterialInstances.title, "[DRAF]%"))).limit(1);
      return lock ? rows.for("update") : rows;
    }
    default:
      return [];
  }
}

type DocumentTranslationRow = Awaited<ReturnType<typeof documentTranslationRow>>[number];

function translatableBody(row: DocumentTranslationRow): string | null {
  return "body" in row && !("structured" in row && row.structured === "structured") ? row.body : null;
}

export async function readCourseDocumentTranslation(tx: Pick<Tx, "select">, target: TranslationTarget) {
  const [row] = await documentTranslationRow(tx, target, false);
  if (!row) return null;
  return { translations: row.translations as DocumentTranslation, canTranslateBody: translatableBody(row) !== null, revision: revisionOf(row) };
}

export async function writeCourseDocumentTranslation(tx: Tx, target: TranslationTarget, translations: DocumentTranslation, expectedRevision: string) {
  const [row] = await documentTranslationRow(tx, target, true);
  if (!row || revisionOf(row) !== expectedRevision) return false;
  const body = translatableBody(row);
  const englishBody = translations?.en.contentMarkdown;
  if (englishBody !== undefined && (body === null || !validStudyMarkdownTranslation(body, englishBody))) return false;

  const { id, source, courseIds } = target;
  const now = new Date();
  if (source === "canonical-article" || source === "canonical-diktat") {
    const table = source === "canonical-article" ? artikel : diktatMateri;
    let nextTranslations = translations;
    if (source === "canonical-article" && "structured" in row && row.structured === "structured") {
      const { title: _title, ...existingFields } = row.translations?.en ?? {};
      const en = { ...existingFields, ...translations?.en };
      nextTranslations = Object.keys(en).length ? { en } : null;
    }
    const [result] = await tx.update(table).set({ translations: nextTranslations, updatedAt: now })
      .where(and(eq(table.id, id), inArray(table.mataKuliahId, courseIds))).returning({ courseId: table.mataKuliahId });
    if (!result) return false;
    await recordOfflineChange(tx, { kind: source === "canonical-article" ? "article" : "diktat", courseId: result.courseId, resourceId: id, action: "upsert" });
    return true;
  }

  const table = source === "legacy-article" ? websiteMaterials : source === "legacy-diktat" ? diktats
    : source === "legacy-pdf" ? courseMaterials : aiMaterialInstances;
  const [result] = await tx.update(table).set({ translations, updatedAt: now })
    .where(and(eq(table.id, id), inArray(table.courseId, courseIds))).returning({ courseId: table.courseId });
  if (!result) return false;
  await recordOfflineChange(tx, { kind: "course", courseId: result.courseId, action: "invalidate" });
  return true;
}
