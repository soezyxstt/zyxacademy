import { and, asc, eq, ilike, or } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import {
  artikel,
  artikelIde,
  bagianArtikel,
  blokArtikel,
  blokArtikelIde,
} from "@/db/schema";
import { articlePartsSchema, type ArticlePart } from "@/lib/materials/article-parts";
import { visualSpecSchema } from "@/lib/materials/visual-contract";
import {
  applyTextReplace,
  assertExpectedRevision,
  assertStatusTransitionScope,
  computeRevisionToken,
  DirectAuthoringError,
  generateDirectId,
  recordDirectAudit,
  resolveChapter,
  resolveCourse,
  resolvePublishTarget,
  sha256Hex,
  slugifyText,
  type DirectDb,
  type TextReplaceSpec,
} from "./shared";

const ARTICLE_VISUALS_RE = /<!--__ZYX_V3_ARTICLE_VISUALS__:([A-Za-z0-9_-]+)-->/;
const SECTION_PEDAGOGY_RE = /<!--__ZYX_V3_SECTION_PEDAGOGY__:([A-Za-z0-9_-]+)-->/;
const BLOCK_PAYLOAD_RE = /<!--__ZYX_V([34])_BLOCK_PAYLOAD__:([A-Za-z0-9_-]+)-->/;

export interface DecodedBlockPayload {
  payloadVersion: "3" | "4" | null;
  cleanContent: string;
  workedExamplePayload?: unknown;
  formativeCheckPayload?: unknown;
  visualIds?: string[];
  parts?: ArticlePart[];
}

export function decodeArticleVisuals(contentMarkdown: string): { cleanMarkdown: string; visuals: unknown[] } {
  const match = contentMarkdown.match(ARTICLE_VISUALS_RE);
  if (!match) {
    return { cleanMarkdown: contentMarkdown, visuals: [] };
  }
  try {
    const visuals = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    const cleanMarkdown = contentMarkdown.replace(ARTICLE_VISUALS_RE, "").trim();
    return { cleanMarkdown, visuals: Array.isArray(visuals) ? visuals : [] };
  } catch {
    return { cleanMarkdown: contentMarkdown, visuals: [] };
  }
}

export function encodeArticleVisuals(cleanMarkdown: string, visuals: unknown[]): string {
  const base = cleanMarkdown.replace(ARTICLE_VISUALS_RE, "").trim();
  if (!visuals || visuals.length === 0) return base;
  const encoded = Buffer.from(JSON.stringify(visuals), "utf8").toString("base64url");
  return `${base}\n\n<!--__ZYX_V3_ARTICLE_VISUALS__:${encoded}-->`.trim();
}

export function decodeSectionPedagogy(learningObjective: string): { cleanObjective: string; pedagogy?: unknown } {
  const match = learningObjective.match(SECTION_PEDAGOGY_RE);
  if (!match) return { cleanObjective: learningObjective };
  try {
    const pedagogy = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    return {
      cleanObjective: learningObjective.replace(SECTION_PEDAGOGY_RE, "").trim(),
      pedagogy,
    };
  } catch {
    return { cleanObjective: learningObjective };
  }
}

export function encodeSectionPedagogy(cleanObjective: string, pedagogy?: unknown): string {
  const base = cleanObjective.replace(SECTION_PEDAGOGY_RE, "").trim();
  if (pedagogy === undefined || pedagogy === null) return base;
  const encoded = Buffer.from(JSON.stringify(pedagogy), "utf8").toString("base64url");
  return `${base}\n<!--__ZYX_V3_SECTION_PEDAGOGY__:${encoded}-->`.trim();
}

export function decodeBlockContent(rawContent: string): DecodedBlockPayload {
  const match = rawContent.match(BLOCK_PAYLOAD_RE);
  if (!match) {
    return { payloadVersion: null, cleanContent: rawContent };
  }
  const payloadVersion = match[1] as "3" | "4";
  try {
    const parsed = JSON.parse(Buffer.from(match[2], "base64url").toString("utf8")) as Record<string, unknown>;
    return {
      payloadVersion,
      cleanContent: rawContent.replace(BLOCK_PAYLOAD_RE, "").trim(),
      workedExamplePayload: parsed.workedExamplePayload,
      formativeCheckPayload: parsed.formativeCheckPayload,
      visualIds: Array.isArray(parsed.visualIds) ? (parsed.visualIds as string[]) : undefined,
      parts: Array.isArray(parsed.parts) ? (parsed.parts as ArticlePart[]) : undefined,
    };
  } catch {
    return { payloadVersion, cleanContent: rawContent };
  }
}

export function encodeBlockContent(decoded: DecodedBlockPayload): string {
  const base = decoded.cleanContent.replace(BLOCK_PAYLOAD_RE, "").trim();
  const hasPayload =
    decoded.parts !== undefined ||
    decoded.visualIds !== undefined ||
    decoded.workedExamplePayload !== undefined ||
    decoded.formativeCheckPayload !== undefined;

  if (!hasPayload) return base;

  const payloadVersion = decoded.parts !== undefined ? "4" : "3";
  const payload: Record<string, unknown> = {};
  if (decoded.workedExamplePayload !== undefined) payload.workedExamplePayload = decoded.workedExamplePayload;
  if (decoded.formativeCheckPayload !== undefined) payload.formativeCheckPayload = decoded.formativeCheckPayload;
  if (decoded.visualIds !== undefined) payload.visualIds = decoded.visualIds;
  if (decoded.parts !== undefined) payload.parts = decoded.parts;

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${base}\n\n<!--__ZYX_V${payloadVersion}_BLOCK_PAYLOAD__:${encoded}-->`.trim();
}

function articleRevision(row: {
  id: string;
  version: number;
  status: string;
  generationHash: string;
}): string {
  return computeRevisionToken([row.id, row.version, row.status, row.generationHash]);
}

function blockPreview(decoded: DecodedBlockPayload): string {
  if (decoded.parts && decoded.parts.length > 0) {
    const firstMd = decoded.parts.find((p) => p.kind === "markdown");
    if (firstMd && firstMd.kind === "markdown") {
      return firstMd.markdown.slice(0, 140);
    }
    return `[${decoded.parts.map((p) => p.kind).join(", ")}]`;
  }
  return decoded.cleanContent.replace(/\s+/g, " ").slice(0, 140);
}

export async function listDirectArticles(
  db: DirectDb = defaultDb,
  input: {
    courseId: string;
    chapterId?: string;
    status?: "draft" | "in_review" | "published" | "withdrawn";
    query?: string;
    limit?: number;
  },
) {
  const course = await resolveCourse(db, input.courseId);
  const chapter = input.chapterId ? await resolveChapter(db, course.id, input.chapterId) : null;
  const conditions = [eq(artikel.mataKuliahId, course.id)];
  if (chapter) conditions.push(eq(artikel.babId, chapter.id));
  if (input.status) conditions.push(eq(artikel.status, input.status));
  if (input.query?.trim()) {
    const pattern = `%${input.query.trim()}%`;
    conditions.push(or(ilike(artikel.title, pattern), ilike(artikel.slug, pattern))!);
  }

  const rows = await db
    .select({
      id: artikel.id,
      mataKuliahId: artikel.mataKuliahId,
      babId: artikel.babId,
      slug: artikel.slug,
      title: artikel.title,
      structureStatus: artikel.structureStatus,
      version: artikel.version,
      status: artikel.status,
      generationHash: artikel.generationHash,
      publishedAt: artikel.publishedAt,
      updatedAt: artikel.updatedAt,
    })
    .from(artikel)
    .where(and(...conditions))
    .orderBy(asc(artikel.title), asc(artikel.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));

  return {
    courseId: course.id,
    chapterId: chapter?.id ?? null,
    items: rows.map((row) => ({
      id: row.id,
      chapterId: row.babId,
      slug: row.slug,
      title: row.title,
      structureStatus: row.structureStatus,
      version: row.version,
      status: row.status,
      revision: articleRevision(row),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function getDirectArticleOutline(db: DirectDb = defaultDb, articleIdOrSlug: string) {
  const [articleRow] = await db
    .select()
    .from(artikel)
    .where(or(eq(artikel.id, articleIdOrSlug), eq(artikel.slug, articleIdOrSlug)))
    .limit(1);
  if (!articleRow) {
    throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${articleIdOrSlug}' was not found.`);
  }

  const [sections, blocks, ideas] = await Promise.all([
    db
      .select()
      .from(bagianArtikel)
      .where(and(eq(bagianArtikel.artikelId, articleRow.id), eq(bagianArtikel.version, articleRow.version)))
      .orderBy(asc(bagianArtikel.orderIndex)),
    db
      .select()
      .from(blokArtikel)
      .where(and(eq(blokArtikel.artikelId, articleRow.id), eq(blokArtikel.version, articleRow.version)))
      .orderBy(asc(blokArtikel.orderIndex)),
    db
      .select({ ideId: artikelIde.ideId, weight: artikelIde.weight })
      .from(artikelIde)
      .where(eq(artikelIde.artikelId, articleRow.id)),
  ]);

  const { visuals } = decodeArticleVisuals(articleRow.contentMarkdown);
  const blocksBySection = new Map<string | null, typeof blocks>();
  for (const block of blocks) {
    const key = block.bagianArtikelId ?? null;
    const list = blocksBySection.get(key) ?? [];
    list.push(block);
    blocksBySection.set(key, list);
  }

  const formatBlockSummary = (b: (typeof blocks)[number]) => {
    const decoded = decodeBlockContent(b.content);
    return {
      id: b.id,
      blockKey: b.blockKey,
      blockType: b.blockType,
      title: b.title,
      orderIndex: b.orderIndex,
      status: b.status,
      hasParts: Boolean(decoded.parts && decoded.parts.length > 0),
      partIds: decoded.parts?.map((p) => ({ id: p.id, kind: p.kind })) ?? [],
      preview: blockPreview(decoded),
    };
  };

  return {
    id: articleRow.id,
    courseId: articleRow.mataKuliahId,
    chapterId: articleRow.babId,
    slug: articleRow.slug,
    title: articleRow.title,
    translations: articleRow.translations ?? null,
    structureStatus: articleRow.structureStatus,
    version: articleRow.version,
    status: articleRow.status,
    revision: articleRevision(articleRow),
    visualIds: visuals
      .map((v) => (v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : null))
      .filter((id): id is string => Boolean(id)),
    ideaLinks: ideas.map((i) => ({ ideaId: i.ideId, weight: i.weight })),
    sections: sections.map((s) => {
      const { cleanObjective } = decodeSectionPedagogy(s.learningObjective);
      return {
        id: s.id,
        sectionKey: s.sectionKey,
        sectionKind: s.sectionKind,
        slug: s.slug,
        title: s.title,
        learningObjective: cleanObjective,
        orderIndex: s.orderIndex,
        estimatedReadingMinutes: s.estimatedReadingMinutes,
        status: s.status,
        blocks: (blocksBySection.get(s.id) ?? []).map(formatBlockSummary),
      };
    }),
    unsectionedBlocks: (blocksBySection.get(null) ?? []).map(formatBlockSummary),
    updatedAt: articleRow.updatedAt.toISOString(),
  };
}

export async function getDirectArticleBlock(
  db: DirectDb = defaultDb,
  input: { articleId: string; blockId?: string; blockKey?: string },
) {
  if (!input.blockId && !input.blockKey) {
    throw new DirectAuthoringError("BLOCK_SELECTOR_REQUIRED", "Provide blockId or blockKey.");
  }
  const [articleRow] = await db.select().from(artikel).where(eq(artikel.id, input.articleId)).limit(1);
  if (!articleRow) {
    throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${input.articleId}' was not found.`);
  }

  const selector = input.blockId
    ? eq(blokArtikel.id, input.blockId)
    : and(
        eq(blokArtikel.artikelId, articleRow.id),
        eq(blokArtikel.version, articleRow.version),
        eq(blokArtikel.blockKey, input.blockKey!),
      );

  const [block] = await db.select().from(blokArtikel).where(selector).limit(1);
  if (!block || block.artikelId !== articleRow.id) {
    throw new DirectAuthoringError("BLOCK_NOT_FOUND", "Article block was not found.");
  }

  const decoded = decodeBlockContent(block.content);
  const blockIdeas = await db
    .select({ ideId: blokArtikelIde.ideId })
    .from(blokArtikelIde)
    .where(eq(blokArtikelIde.blokArtikelId, block.id));

  return {
    articleId: articleRow.id,
    articleStatus: articleRow.status,
    articleRevision: articleRevision(articleRow),
    id: block.id,
    sectionId: block.bagianArtikelId,
    blockKey: block.blockKey,
    blockType: block.blockType,
    title: block.title,
    translations: block.translations ?? null,
    orderIndex: block.orderIndex,
    status: block.status,
    content: decoded.cleanContent,
    parts: decoded.parts ?? null,
    visualIds: decoded.visualIds ?? null,
    workedExamplePayload: decoded.workedExamplePayload ?? null,
    formativeCheckPayload: decoded.formativeCheckPayload ?? null,
    ideaIds: blockIdeas.map((i) => i.ideId),
    updatedAt: block.updatedAt.toISOString(),
  };
}

export async function upsertDirectArticle(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id?: string;
    expectedRevision?: string;
    courseId?: string;
    chapterId?: string | null;
    slug?: string;
    title?: string;
    contentMarkdown?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown"> | null;
    visuals?: unknown[];
    ideaLinks?: Array<{ ideaId: string; weight?: number }>;
    publish?: boolean;
    reason?: string;
  },
) {
  if (input.visuals !== undefined) {
    for (const visual of input.visuals) {
      const parsed = visualSpecSchema.safeParse(visual);
      if (!parsed.success) {
        throw new DirectAuthoringError("ARTICLE_VISUAL_INVALID", parsed.error.issues[0]?.message ?? "Invalid visual spec.");
      }
    }
  }

  return db.transaction(async (tx) => {
    const now = new Date();
    if (input.id) {
      const [existing] = await tx.select().from(artikel).where(eq(artikel.id, input.id)).limit(1);
      if (!existing) {
        throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${input.id}' was not found.`);
      }
      assertExpectedRevision(articleRevision(existing), input.expectedRevision);

      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });

      const currentDecoded = decodeArticleVisuals(existing.contentMarkdown);
      const nextCleanMd = input.contentMarkdown !== undefined ? input.contentMarkdown : currentDecoded.cleanMarkdown;
      const nextVisuals = input.visuals !== undefined ? input.visuals : currentDecoded.visuals;
      const encodedMd = encodeArticleVisuals(nextCleanMd, nextVisuals);
      const nextTitle = input.title?.trim() ?? existing.title;
      const nextSlug = input.slug?.trim() ?? existing.slug;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextGenHash = sha256Hex(JSON.stringify({ nextTitle, nextSlug, encodedMd, nextTranslations, t: now.getTime() }));

      const [updated] = await tx
        .update(artikel)
        .set({
          title: nextTitle,
          slug: nextSlug,
          contentMarkdown: encodedMd,
          translations: nextTranslations,
          status: nextStatus,
          generationHash: nextGenHash,
          curatorId: input.actorId,
          publishedAt: nextStatus === "published" ? existing.publishedAt ?? now : existing.publishedAt,
        })
        .where(eq(artikel.id, existing.id))
        .returning();

      if (input.ideaLinks !== undefined) {
        await tx.delete(artikelIde).where(eq(artikelIde.artikelId, existing.id));
        if (input.ideaLinks.length > 0) {
          await tx.insert(artikelIde).values(
            input.ideaLinks.map((link) => ({
              id: generateDirectId("art-ide"),
              artikelId: existing.id,
              ideId: link.ideaId,
              weight: link.weight ?? 1 / input.ideaLinks!.length,
            })),
          );
        }
      }

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "article",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: updated.mataKuliahId,
        beforeSnapshot: { title: existing.title, slug: existing.slug, status: existing.status, generationHash: existing.generationHash },
        afterSnapshot: { title: updated.title, slug: updated.slug, status: updated.status, generationHash: updated.generationHash },
        reason: input.reason ?? "Direct article metadata update",
      });

      return {
        id: updated.id,
        slug: updated.slug,
        title: updated.title,
        status: updated.status,
        version: updated.version,
        revision: articleRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    // Create new Article
    if (!input.courseId || !input.title?.trim()) {
      throw new DirectAuthoringError("ARTICLE_FIELDS_REQUIRED", "courseId and title are required when creating an Article.");
    }
    const course = await resolveCourse(tx, input.courseId);
    const chapter = input.chapterId ? await resolveChapter(tx, course.id, input.chapterId) : null;
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish,
      canPublish: input.canPublish,
    });

    const newId = generateDirectId("art");
    const title = input.title.trim();
    const baseSlug = input.slug?.trim() || slugifyText(title, "artikel");
    const [slugConflict] = await tx.select({ id: artikel.id }).from(artikel).where(eq(artikel.slug, baseSlug)).limit(1);
    const slug = slugConflict ? `${baseSlug}-${newId.slice(-6)}` : baseSlug;
    const encodedMd = encodeArticleVisuals(input.contentMarkdown ?? `# ${title}`, input.visuals ?? []);
    const sourceHash = sha256Hex(`direct:${course.id}:${chapter?.id ?? "course"}:${newId}`);
    const generationHash = sha256Hex(JSON.stringify({ newId, title, slug, encodedMd }));

    const [created] = await tx
      .insert(artikel)
      .values({
        id: newId,
        mataKuliahId: course.id,
        babId: chapter?.id ?? null,
        slug,
        title,
        translations: input.translations ?? null,
        contentMarkdown: encodedMd,
        structureStatus: "structured",
        version: 1,
        status,
        sourceHash,
        generationHash,
        creatorId: input.actorId,
        curatorId: input.actorId,
        publishedAt: status === "published" ? now : null,
      })
      .returning();

    if (input.ideaLinks && input.ideaLinks.length > 0) {
      await tx.insert(artikelIde).values(
        input.ideaLinks.map((link) => ({
          id: generateDirectId("art-ide"),
          artikelId: created.id,
          ideId: link.ideaId,
          weight: link.weight ?? 1 / input.ideaLinks!.length,
        })),
      );
    }

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "article",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: course.id,
      beforeSnapshot: null,
      afterSnapshot: { title: created.title, slug: created.slug, status: created.status },
      reason: input.reason ?? "Direct article creation",
    });

    return {
      id: created.id,
      slug: created.slug,
      title: created.title,
      status: created.status,
      version: created.version,
      revision: articleRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function upsertDirectArticleSection(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    articleId: string;
    expectedRevision?: string;
    sectionId?: string;
    sectionKey?: string;
    sectionKind?: "overview" | "topic" | "summary";
    title?: string;
    learningObjective?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title" | "learningObjective"> | null;
    pedagogy?: unknown;
    orderIndex?: number;
    estimatedReadingMinutes?: number;
    slug?: string;
    remove?: boolean;
  },
) {
  return db.transaction(async (tx) => {
    const [articleRow] = await tx.select().from(artikel).where(eq(artikel.id, input.articleId)).limit(1);
    if (!articleRow) {
      throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${input.articleId}' was not found.`);
    }
    assertExpectedRevision(articleRevision(articleRow), input.expectedRevision);
    if (articleRow.status === "published" && !input.canPublish) {
      throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
    }

    const existing = input.sectionId
      ? (await tx.select().from(bagianArtikel).where(eq(bagianArtikel.id, input.sectionId)).limit(1))[0]
      : input.sectionKey
        ? (
            await tx
              .select()
              .from(bagianArtikel)
              .where(
                and(
                  eq(bagianArtikel.artikelId, articleRow.id),
                  eq(bagianArtikel.version, articleRow.version),
                  eq(bagianArtikel.sectionKey, input.sectionKey),
                ),
              )
              .limit(1)
          )[0]
        : undefined;

    if (input.remove) {
      if (!existing || existing.artikelId !== articleRow.id) {
        throw new DirectAuthoringError("SECTION_NOT_FOUND", "Article section was not found.");
      }
      await tx.delete(bagianArtikel).where(eq(bagianArtikel.id, existing.id));
      const nextHash = sha256Hex(`${articleRow.generationHash}:del-sec:${existing.id}:${Date.now()}`);
      const [updatedArticle] = await tx
        .update(artikel)
        .set({ generationHash: nextHash, curatorId: input.actorId })
        .where(eq(artikel.id, articleRow.id))
        .returning();
      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "article_section",
        entityId: existing.id,
        action: "direct_delete",
        courseId: articleRow.mataKuliahId,
        beforeSnapshot: { title: existing.title, orderIndex: existing.orderIndex },
        afterSnapshot: null,
      });
      return { removed: true, sectionId: existing.id, articleRevision: articleRevision(updatedArticle) };
    }

    let sectionRecord: typeof bagianArtikel.$inferSelect;
    if (existing) {
      if (existing.artikelId !== articleRow.id) {
        throw new DirectAuthoringError("SECTION_NOT_FOUND", "Article section does not belong to the specified article.");
      }
      const currentPed = decodeSectionPedagogy(existing.learningObjective);
      const nextObj = encodeSectionPedagogy(
        input.learningObjective ?? currentPed.cleanObjective,
        input.pedagogy !== undefined ? input.pedagogy : currentPed.pedagogy,
      );
      const [updated] = await tx
        .update(bagianArtikel)
        .set({
          sectionKind: input.sectionKind ?? existing.sectionKind,
          title: input.title?.trim() ?? existing.title,
          learningObjective: nextObj,
          translations: input.translations === undefined ? existing.translations : input.translations,
          orderIndex: input.orderIndex ?? existing.orderIndex,
          estimatedReadingMinutes: input.estimatedReadingMinutes ?? existing.estimatedReadingMinutes,
          slug: input.slug?.trim() ?? existing.slug,
        })
        .where(eq(bagianArtikel.id, existing.id))
        .returning();
      sectionRecord = updated;
    } else {
      if (!input.title?.trim() || !input.learningObjective?.trim()) {
        throw new DirectAuthoringError("SECTION_FIELDS_REQUIRED", "title and learningObjective are required for a new section.");
      }
      const currentSections = await tx
        .select({ orderIndex: bagianArtikel.orderIndex })
        .from(bagianArtikel)
        .where(and(eq(bagianArtikel.artikelId, articleRow.id), eq(bagianArtikel.version, articleRow.version)));
      const nextOrder =
        input.orderIndex ?? (currentSections.length === 0 ? 0 : Math.max(...currentSections.map((s) => s.orderIndex)) + 1);
      const newSectionId = generateDirectId("sec");
      const sectionKey = input.sectionKey?.trim() || `sec-${nextOrder + 1}-${newSectionId.slice(-5)}`;
      const slug = input.slug?.trim() || `${slugifyText(input.title, "bagian")}-${newSectionId.slice(-4)}`;

      const [created] = await tx
        .insert(bagianArtikel)
        .values({
          id: newSectionId,
          artikelId: articleRow.id,
          sectionKey,
          sectionKind: input.sectionKind ?? "topic",
          slug,
          title: input.title.trim(),
          translations: input.translations ?? null,
          learningObjective: encodeSectionPedagogy(input.learningObjective.trim(), input.pedagogy),
          orderIndex: nextOrder,
          estimatedReadingMinutes: Math.max(1, input.estimatedReadingMinutes ?? 3),
          version: articleRow.version,
          status: "published",
        })
        .returning();
      sectionRecord = created;
    }

    const nextHash = sha256Hex(`${articleRow.generationHash}:sec:${sectionRecord.id}:${Date.now()}`);
    const [updatedArticle] = await tx
      .update(artikel)
      .set({ generationHash: nextHash, curatorId: input.actorId })
      .where(eq(artikel.id, articleRow.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "article_section",
      entityId: sectionRecord.id,
      action: existing ? "direct_update" : "direct_create",
      courseId: articleRow.mataKuliahId,
      beforeSnapshot: existing ? { title: existing.title, orderIndex: existing.orderIndex } : null,
      afterSnapshot: { title: sectionRecord.title, orderIndex: sectionRecord.orderIndex },
    });

    return {
      sectionId: sectionRecord.id,
      sectionKey: sectionRecord.sectionKey,
      orderIndex: sectionRecord.orderIndex,
      articleRevision: articleRevision(updatedArticle),
      liveUpdated: updatedArticle.status === "published",
    };
  });
}

export async function patchDirectArticleBlock(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    articleId: string;
    expectedRevision?: string;
    op?: "upsert" | "delete";
    sectionId?: string | null;
    blockId?: string;
    blockKey?: string;
    blockType?: string;
    title?: string | null;
    orderIndex?: number;
    content?: string;
    replaceText?: TextReplaceSpec;
    partId?: string;
    partMarkdown?: string;
    parts?: ArticlePart[];
    visualIds?: string[];
    translations?: import("@/lib/study/presentation").StudyTranslations<"title" | "content"> | null;
    ideaIds?: string[];
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [articleRow] = await tx.select().from(artikel).where(eq(artikel.id, input.articleId)).limit(1);
    if (!articleRow) {
      throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${input.articleId}' was not found.`);
    }
    assertExpectedRevision(articleRevision(articleRow), input.expectedRevision);
    if (articleRow.status === "published" && !input.canPublish) {
      throw new DirectAuthoringError(
        "AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish",
        "Editing a live article requires authoring:publish scope.",
      );
    }

    const existing = input.blockId
      ? (await tx.select().from(blokArtikel).where(eq(blokArtikel.id, input.blockId)).limit(1))[0]
      : input.blockKey
        ? (
            await tx
              .select()
              .from(blokArtikel)
              .where(
                and(
                  eq(blokArtikel.artikelId, articleRow.id),
                  eq(blokArtikel.version, articleRow.version),
                  eq(blokArtikel.blockKey, input.blockKey),
                ),
              )
              .limit(1)
          )[0]
        : undefined;

    if (input.op === "delete") {
      if (!existing || existing.artikelId !== articleRow.id) {
        throw new DirectAuthoringError("BLOCK_NOT_FOUND", "Article block was not found.");
      }
      await tx.delete(blokArtikel).where(eq(blokArtikel.id, existing.id));
      const nextHash = sha256Hex(`${articleRow.generationHash}:del-blk:${existing.id}:${Date.now()}`);
      const [updatedArticle] = await tx
        .update(artikel)
        .set({ generationHash: nextHash, curatorId: input.actorId })
        .where(eq(artikel.id, articleRow.id))
        .returning();

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "article_block",
        entityId: existing.id,
        action: "direct_delete",
        courseId: articleRow.mataKuliahId,
        beforeSnapshot: { blockKey: existing.blockKey, title: existing.title },
        afterSnapshot: null,
        reason: input.reason ?? "Direct block deletion",
      });

      return {
        deleted: true,
        blockId: existing.id,
        articleRevision: articleRevision(updatedArticle),
        liveUpdated: updatedArticle.status === "published",
      };
    }

    if (input.sectionId !== undefined && input.sectionId !== null) {
      const [targetSection] = await tx
        .select({ id: bagianArtikel.id })
        .from(bagianArtikel)
        .where(
          and(
            eq(bagianArtikel.id, input.sectionId),
            eq(bagianArtikel.artikelId, articleRow.id),
            eq(bagianArtikel.version, articleRow.version),
          ),
        )
        .limit(1);
      if (!targetSection) {
        throw new DirectAuthoringError("SECTION_NOT_FOUND", `Section '${input.sectionId}' does not belong to article '${articleRow.id}'.`);
      }
    }

    const blockStatus = articleRow.status === "published" ? ("published" as const) : ("draft" as const);

    if (existing) {
      if (existing.artikelId !== articleRow.id) {
        throw new DirectAuthoringError("BLOCK_NOT_FOUND", "Block does not belong to the specified article.");
      }
      const decoded = decodeBlockContent(existing.content);
      let nextCleanContent = decoded.cleanContent;
      let nextParts = decoded.parts;

      if (input.parts !== undefined) {
        const parsed = articlePartsSchema.safeParse(input.parts);
        if (!parsed.success) {
          throw new DirectAuthoringError("ARTICLE_PARTS_INVALID", parsed.error.issues[0]?.message ?? "Invalid article parts.");
        }
        nextParts = parsed.data;
      }

      if (input.partId) {
        if (!nextParts || nextParts.length === 0) {
          throw new DirectAuthoringError("PART_NOT_FOUND", `Block '${existing.id}' has no structured parts.`);
        }
        const partIdx = nextParts.findIndex((p) => p.id === input.partId);
        if (partIdx === -1) {
          throw new DirectAuthoringError("PART_NOT_FOUND", `Part '${input.partId}' was not found in block '${existing.id}'.`);
        }
        const targetPart = nextParts[partIdx];
        if (targetPart.kind !== "markdown") {
          throw new DirectAuthoringError(
            "PART_KIND_NOT_MARKDOWN",
            `Part '${input.partId}' has kind '${targetPart.kind}'. Pass full parts array to edit non-markdown parts.`,
          );
        }
        const updatedMarkdown = input.replaceText
          ? applyTextReplace(targetPart.markdown, input.replaceText)
          : input.partMarkdown !== undefined
            ? input.partMarkdown
            : targetPart.markdown;
        const nextPartsCopy = [...nextParts];
        nextPartsCopy[partIdx] = { ...targetPart, markdown: updatedMarkdown };
        const parsed = articlePartsSchema.safeParse(nextPartsCopy);
        if (!parsed.success) {
          throw new DirectAuthoringError("ARTICLE_PARTS_INVALID", parsed.error.issues[0]?.message ?? "Invalid article parts.");
        }
        nextParts = parsed.data;
      } else if (input.replaceText) {
        // For V4/V5 blocks with structured parts, target parts first (what students read), then fall back to cleanContent.
        const matchingIndices = nextParts && nextParts.length > 0
          ? nextParts
              .map((p, idx) => (p.kind === "markdown" && p.markdown.includes(input.replaceText!.find) ? idx : -1))
              .filter((idx) => idx >= 0)
          : [];
        if (matchingIndices.length > 0) {
          if (matchingIndices.length > 1 && !input.replaceText.replaceAll) {
            throw new DirectAuthoringError(
              "TEXT_TARGET_AMBIGUOUS",
              `Target text matched in ${matchingIndices.length} parts. Specify partId or provide more surrounding context.`,
            );
          }
          const nextPartsCopy = [...nextParts!];
          for (const idx of matchingIndices) {
            const p = nextPartsCopy[idx];
            if (p.kind === "markdown") {
              nextPartsCopy[idx] = { ...p, markdown: applyTextReplace(p.markdown, input.replaceText) };
            }
          }
          const parsed = articlePartsSchema.safeParse(nextPartsCopy);
          if (!parsed.success) {
            throw new DirectAuthoringError("ARTICLE_PARTS_INVALID", parsed.error.issues[0]?.message ?? "Invalid article parts.");
          }
          nextParts = parsed.data;
        } else if (nextCleanContent.includes(input.replaceText.find)) {
          nextCleanContent = applyTextReplace(nextCleanContent, input.replaceText);
        } else {
          throw new DirectAuthoringError("TEXT_TARGET_NOT_FOUND", "Target text was not found in block parts or content.");
        }
      } else if (input.content !== undefined) {
        nextCleanContent = input.content;
      }

      const encodedContent = encodeBlockContent({
        ...decoded,
        cleanContent: nextCleanContent,
        parts: nextParts,
        visualIds: input.visualIds !== undefined ? input.visualIds : decoded.visualIds,
      });

      const nextBlockHash = sha256Hex(`${existing.id}:${encodedContent}:${Date.now()}`);
      const [updatedBlock] = await tx
        .update(blokArtikel)
        .set({
          bagianArtikelId: input.sectionId === undefined ? existing.bagianArtikelId : input.sectionId,
          blockType: input.blockType ?? existing.blockType,
          title: input.title === undefined ? existing.title : input.title,
          translations: input.translations === undefined ? existing.translations : input.translations,
          orderIndex: input.orderIndex ?? existing.orderIndex,
          content: encodedContent,
          generationHash: nextBlockHash,
          status: blockStatus,
        })
        .where(eq(blokArtikel.id, existing.id))
        .returning();

      if (input.ideaIds !== undefined) {
        await tx.delete(blokArtikelIde).where(eq(blokArtikelIde.blokArtikelId, existing.id));
        if (input.ideaIds.length > 0) {
          await tx.insert(blokArtikelIde).values(
            input.ideaIds.map((ideaId) => ({
              id: generateDirectId("blk-ide"),
              blokArtikelId: existing.id,
              ideId: ideaId,
            })),
          );
        }
      }

      const nextArticleHash = sha256Hex(`${articleRow.generationHash}:blk:${updatedBlock.id}:${nextBlockHash}`);
      const [updatedArticle] = await tx
        .update(artikel)
        .set({ generationHash: nextArticleHash, curatorId: input.actorId })
        .where(eq(artikel.id, articleRow.id))
        .returning();

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "article_block",
        entityId: updatedBlock.id,
        action: updatedArticle.status === "published" ? "direct_patch_live" : "direct_patch_draft",
        courseId: articleRow.mataKuliahId,
        beforeSnapshot: { content: existing.content, title: existing.title, status: existing.status },
        afterSnapshot: { content: updatedBlock.content, title: updatedBlock.title, status: updatedBlock.status },
        reason: input.reason ?? "Direct article block edit",
      });

      return {
        blockId: updatedBlock.id,
        blockKey: updatedBlock.blockKey,
        status: updatedBlock.status,
        articleStatus: updatedArticle.status,
        articleRevision: articleRevision(updatedArticle),
        liveUpdated: updatedArticle.status === "published",
      };
    }

    // Create new block
    if (input.content === undefined && input.parts === undefined) {
      throw new DirectAuthoringError("BLOCK_CONTENT_REQUIRED", "Provide content or parts when creating a new block.");
    }
    if (input.parts !== undefined) {
      const parsed = articlePartsSchema.safeParse(input.parts);
      if (!parsed.success) {
        throw new DirectAuthoringError("ARTICLE_PARTS_INVALID", parsed.error.issues[0]?.message ?? "Invalid article parts.");
      }
    }

    const existingBlocks = await tx
      .select({ orderIndex: blokArtikel.orderIndex })
      .from(blokArtikel)
      .where(and(eq(blokArtikel.artikelId, articleRow.id), eq(blokArtikel.version, articleRow.version)));
    const nextOrder =
      input.orderIndex ?? (existingBlocks.length === 0 ? 0 : Math.max(...existingBlocks.map((b) => b.orderIndex)) + 1);
    const newBlockId = generateDirectId("blk");
    const blockKey = input.blockKey?.trim() || `blk-${nextOrder + 1}-${newBlockId.slice(-5)}`;
    const encodedContent = encodeBlockContent({
      payloadVersion: input.parts ? "4" : null,
      cleanContent: input.content ?? "",
      parts: input.parts,
      visualIds: input.visualIds,
    });
    const blockHash = sha256Hex(`${newBlockId}:${encodedContent}`);

    const [createdBlock] = await tx
      .insert(blokArtikel)
      .values({
        id: newBlockId,
        artikelId: articleRow.id,
        bagianArtikelId: input.sectionId ?? null,
        blockKey,
        blockType: input.blockType ?? "explanation",
        title: input.title ?? null,
        translations: input.translations ?? null,
        orderIndex: nextOrder,
        content: encodedContent,
        version: articleRow.version,
        generationHash: blockHash,
        status: blockStatus,
      })
      .returning();

    if (input.ideaIds && input.ideaIds.length > 0) {
      await tx.insert(blokArtikelIde).values(
        input.ideaIds.map((ideaId) => ({
          id: generateDirectId("blk-ide"),
          blokArtikelId: createdBlock.id,
          ideId: ideaId,
        })),
      );
    }

    const nextArticleHash = sha256Hex(`${articleRow.generationHash}:new-blk:${createdBlock.id}:${blockHash}`);
    const [updatedArticle] = await tx
      .update(artikel)
      .set({ generationHash: nextArticleHash, curatorId: input.actorId })
      .where(eq(artikel.id, articleRow.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "article_block",
      entityId: createdBlock.id,
      action: updatedArticle.status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: articleRow.mataKuliahId,
      beforeSnapshot: null,
      afterSnapshot: { blockKey: createdBlock.blockKey, title: createdBlock.title, status: createdBlock.status },
      reason: input.reason ?? "Direct article block creation",
    });

    return {
      blockId: createdBlock.id,
      blockKey: createdBlock.blockKey,
      status: createdBlock.status,
      articleStatus: updatedArticle.status,
      articleRevision: articleRevision(updatedArticle),
      liveUpdated: updatedArticle.status === "published",
    };
  });
}

export async function setDirectArticleStatus(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish?: boolean;
    canWithdraw?: boolean;
    id: string;
    expectedRevision?: string;
    status: "draft" | "published" | "withdrawn";
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(artikel).where(eq(artikel.id, input.id)).limit(1);
    if (!existing) {
      throw new DirectAuthoringError("ARTICLE_NOT_FOUND", `Article '${input.id}' was not found.`);
    }
    assertExpectedRevision(articleRevision(existing), input.expectedRevision);
    assertStatusTransitionScope({
      currentStatus: existing.status,
      targetStatus: input.status,
      canPublish: input.canPublish ?? true,
      canWithdraw: input.canWithdraw ?? true,
    });

    const now = new Date();
    const [updated] = await tx
      .update(artikel)
      .set({
        status: input.status,
        curatorId: input.actorId,
        publishedAt: input.status === "published" ? existing.publishedAt ?? now : existing.publishedAt,
      })
      .where(eq(artikel.id, existing.id))
      .returning();

    const childBlockStatus = input.status === "published" ? "published" : input.status === "withdrawn" ? "withdrawn" : "draft";
    await tx
      .update(blokArtikel)
      .set({ status: childBlockStatus })
      .where(and(eq(blokArtikel.artikelId, existing.id), eq(blokArtikel.version, existing.version)));

    const childSectionStatus = input.status === "withdrawn" ? "withdrawn" : "published";
    await tx
      .update(bagianArtikel)
      .set({ status: childSectionStatus })
      .where(and(eq(bagianArtikel.artikelId, existing.id), eq(bagianArtikel.version, existing.version)));

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "article",
      entityId: updated.id,
      action: `direct_status_${input.status}`,
      courseId: updated.mataKuliahId,
      beforeSnapshot: { status: existing.status },
      afterSnapshot: { status: updated.status },
      reason: input.reason ?? null,
    });

    return {
      id: updated.id,
      slug: updated.slug,
      status: updated.status,
      revision: articleRevision(updated),
    };
  });
}
