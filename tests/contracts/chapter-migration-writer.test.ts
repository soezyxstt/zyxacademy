import { afterAll, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import * as t from "@/db/schema";
import { deterministicProductSerialization as serialize } from "@/lib/bundle/product-validator";
import { seedLiveDependencies, runSignedCutoverFixture } from "../helpers/chapter-migration-cutover-fixture";
import { runNinePinRebindProof } from "../helpers/chapter-card-rebind-proof";
import { chapterMigrationArchives } from "../helpers/chapter-migration-writer-archives";
import { createPostgresTestDb } from "../helpers/postgres";
import { workerTarget } from "../../scripts/neon/worker-targets.mjs";

const { client, testDb } = await createPostgresTestDb();
const originalDb = { ...(await import("@/db")) },
  originalStore = { ...(await import("@/lib/storage")) };
const objects = new Map<string, Uint8Array>();
let afterUpload: (() => Promise<void>) | undefined;
let afterDownload: ((key:string) => Promise<void>) | undefined;
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/storage", () => ({
  storage: {
    download: async (key: string) => {
      const bytes = objects.get(key);
      if (!bytes) throw Error("Absent");
      await afterDownload?.(key);
      return bytes;
    },
    upload: async (bytes: Uint8Array, _name: string, _mime: string, options: { key: string }) => {
      objects.set(options.key, bytes.slice());
      await afterUpload?.();
      return { key: options.key, url: "", size: bytes.length };
    },
  },
}));
const flags: Record<string, string> = {
  ZYX_ENVIRONMENT: "staging",
  NEXT_PUBLIC_APP_URL: workerTarget("staging").appOrigin,
  DATABASE_URL: `postgresql://fixture:fixture@${workerTarget("staging").databaseHost}/neondb?sslmode=verify-full`,
  AWS_ENDPOINT_URL_S3: `https://${workerTarget("staging").branch}.storage.c-3.ap-southeast-1.aws.neon.tech`,
  STORAGE_PROVIDER_MODE: "neon",
  AWS_REGION: "ap-southeast-1",
  NEON_STORAGE_BUCKET: "zyx-staging",
  AWS_ACCESS_KEY_ID: "fixture",
  AWS_SECRET_ACCESS_KEY: "fixture",
};
const prior = Object.fromEntries(Object.keys(flags).map((k) => [k, process.env[k]]));
Object.assign(process.env, flags);
const { stageChapterReadingMigration } = await import("@/lib/authoring/chapter-migration-writer");
const { inspectChapterMigrationSource } = await import("@/lib/authoring/chapter-migration-source");
const { provisionPenggunaForNewUser } = await import("@/lib/auth/authorization");
const h = (v: unknown) => createHash("sha256").update(serialize(v)).digest("hex");
afterAll(async () => {
  for (const [k, v] of Object.entries(prior)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  mock.module("@/db", () => originalDb);
  mock.module("@/lib/storage", () => originalStore);
  await client.close();
});
test("real MA3-shaped V3 to V5/V4 stage: exact draft selection, stale-after-upload rollback, unchanged routes, 15 completions and 14 card schedules", async () => {
  const { old, next } = chapterMigrationArchives({ structuredLegacy:true }),
    src = old.bundle;
  const a = src.products.find((p) => p.productType === "article")!,
    d = src.products.find((p) => p.productType === "diktat")!;
  const actor = a.creatorId,
    course = a.courseId,
    ch = a.chapterId!;
  await testDb.insert(t.user).values({ id: actor, name: "Operator", email: "actor@example.test", role: "admin" });
  await provisionPenggunaForNewUser({ id: actor, role: "admin" });
  await testDb.insert(t.courses).values({ id: "legacy", title: "MA", category: "Matematika" });
  await testDb.insert(t.mataKuliah).values({ id: course, legacyCourseId: "legacy", title: "MA", code: "MA" });
  await testDb.insert(t.chapters).values({ id: "old-ch", courseId: "legacy", title: "Bab", orderIndex: 3 });
  await testDb
    .insert(t.bab)
    .values({ id: ch, mataKuliahId: course, legacyChapterId: "old-ch", code: "3", title: "Bab", orderIndex: 3 });
  await testDb
    .insert(t.masterTeachingDocuments)
    .values({ id: "mtd", courseId: "legacy", title: "Test", markdownContent: "Synthetic", createdById: actor });
  await testDb.insert(t.flashcardSets).values({
    id: "set",
    courseId: "legacy",
    chapterId: "old-ch",
    sourceMtdId: "mtd",
    sourceMtdVersion: 1,
    generationHash: "a".repeat(64),
    title: "Kartu",
    status: "published",
  });
  await seedLiveDependencies(testDb, src, actor, course, ch);
  const canon = { mataKuliahId: course, babId: ch, status: "published" as const, creatorId: actor, version: 1 };
  await testDb.insert(t.artikel).values({
    ...canon,
    id: a.id,
    sourceHash: a.sourceHash,
    generationHash: a.generationHash,
    slug: a.slug,
    title: a.title,
    contentMarkdown: "Semula",
  });
  await testDb.insert(t.diktatMateri).values({
    ...canon,
    id: d.id,
    sourceHash: d.sourceHash,
    generationHash: d.generationHash,
    fileKey: "old-pdf",
    title: d.title,
    contentMarkdown: "Cetak",
  });
  const student = "fixture-student";
  await testDb.insert(t.user).values({ id: student, name: "Pembaca uji", email: "student@example.test", role: "student" });
  await provisionPenggunaForNewUser({id: student, role: "student"});
  for (let n = 0; n < 15; n++) {
    await testDb.insert(t.bagianArtikel).values({
      id: "sec" + n,
      artikelId: a.id,
      sectionKey: a.sections[n]?.id ?? "key" + n,
      sectionKind: "topic",
      slug: a.sections[n]?.slug ?? "s" + n,
      title: "T",
      learningObjective: "Tujuan",
      orderIndex: n,
      estimatedReadingMinutes: 1,
    });
    await testDb.insert(t.kemajuanBacaArtikel).values({
      id: "read" + n,
      penggunaId: student,
      timeSpentSeconds: 180,
      artikelId: a.id,
      artikelVersion: 1,
      bagianArtikelId: "sec" + n,
      maxReadPercent: 100,
      completedAt: new Date("2026-01-01T00:00:00Z"),
    });
    if (n < 14) {
      await testDb.insert(t.flashcards).values({ id: "fc-" + n, setId: "set", front: "F" + n, back: "B" + n });
      await testDb.insert(t.studentFlashcardProgress).values({
        id: "sched" + n,
        studentId: student,
        flashcardId: "fc-" + n,
        repetitions: 5,
        intervalDays: 21,
        easeFactor: 2.4,
        dueDate: new Date("2026-12-07T00:00:00Z"),
      });
    }
  }
  const beforeData = async () =>
    Promise.all([
      testDb.select().from(t.kemajuanBacaArtikel).orderBy(t.kemajuanBacaArtikel.id),
      testDb.select().from(t.studentFlashcardProgress).orderBy(t.studentFlashcardProgress.id),
      testDb.select().from(t.artikel),
      testDb.select().from(t.diktatMateri),
      testDb.select().from(t.flashcards).orderBy(t.flashcards.id),
      testDb.select().from(t.flashcardSets),
      testDb.select().from(t.ketergantunganProduk).orderBy(t.ketergantunganProduk.id),
    ]);
  const base = {
    version: 3,
    bundleType: "product" as const,
    requestedBy: actor,
    courseId: "legacy",
    sourceUriOrKey: "source-zip",
  };
  objects.set("source-zip", old.bytes);
  objects.set("old-pdf", new TextEncoder().encode("prior-pdf"));
  const rootId = "retired-v3-root";
  const rootChecksum = "6".repeat(64);
  await testDb.insert(t.imporBundle).values({
    id: rootId, bundleId:"retired-bundle", ...base, status:"withdrawn", checksum:rootChecksum, validationReport:{valid:true},
  });
  await testDb.insert(t.imporBundle).values({
    id: "live",
    bundleId: src.manifest.bundleId,
    ...base,
    status: "published",
    checksum: src.checksum,
    validationReport: { valid:true, revisionLineage:{
      schema:"authoring-revision.v1", rootImportId:rootId, baseImportId:rootId, baseRevision:rootChecksum,
      previousImportId:rootId, previousRevision:rootChecksum, requestFingerprint:"2".repeat(64),
    }},
  });
  const oldDraftSha = "a".repeat(64);
  await testDb.insert(t.imporBundle).values({
    id: "prior",
    bundleId: "prior-bundle",
    ...base,
    status: "draft",
    checksum: oldDraftSha,
    validationReport: {
      valid: true,
      revisionLineage: {
        schema: "authoring-revision.v1",
        rootImportId: rootId,
        baseImportId: "live",
        baseRevision: src.checksum,
        previousImportId: "live",
        previousRevision: src.checksum,
        requestFingerprint: "7".repeat(64),
      },
    },
  });
  await testDb
    .insert(t.reviewBundle)
    .values({ id: "review", imporBundleId: "live", reviewerId: actor, status: "approved" });
  await testDb.insert(t.publikasiBundle).values({
    id: "receipt",
    imporBundleId: "live",
    approvedReviewId: "review",
    publishedBy: actor,
    status: "published",
    publicationHash: h({
      bundleChecksum: src.checksum,
      productIds: src.products.map((p) => p.id + ":" + p.version).sort(),
    }),
  });
  const items = [
    ...src.products.map((p) => ({
      entityType: p.productType,
      entityId: p.id,
      entityVersion: p.version,
      entityHash: h(p),
    })),
    ...src.dependencies.map((e) => ({
      entityType: "dependency",
      entityId: e.id,
      entityVersion: e.downstreamVersion,
      entityHash: h(e),
    })),
  ];
  await testDb
    .insert(t.itemImporBundle)
    .values(items.map((i, n) => ({ ...i, id: "inv" + n, imporBundleId: "live", status: "published" as const })));
  await testDb.insert(t.ketergantunganProduk).values(src.dependencies.map((e) => ({...e, id: "canonical-dependency-" + createHash("sha256").update("canonical-dependency:" + serialize([e.upstreamEntityType, e.upstreamEntityId, e.upstreamVersion, e.downstreamEntityType, e.downstreamEntityId, e.downstreamVersion])).digest("hex").slice(0,32) })));
  await runNinePinRebindProof(testDb, objects);
  const before = await beforeData();
  const plan = await inspectChapterMigrationSource("live", src.checksum, next.bytes);
  if (!("comparisonHash" in plan)) throw Error("comparison missing");
  const input = {
    actorId: actor,
    sourceImportId: "live",
    sourceChecksum: src.checksum,
    expectedComparisonHash: plan.comparisonHash as string,
    candidateBytes: next.bytes,
  };
  await expect(stageChapterReadingMigration(input)).rejects.toThrow("EXISTING_DRAFT_REQUIRES_EXACT_SELECTION");
  await expect(
    stageChapterReadingMigration({ ...input, supersede: { importId: "prior", checksum: "0".repeat(64) } }),
  ).rejects.toThrow("DRAFT_CONFLICT");
  const exact = { ...input, supersede: { importId: "prior", checksum: oldDraftSha } };
  const card = items.find((i) => i.entityType === "flashcard")!;
  afterUpload = async () => {
    afterUpload = undefined;
    await testDb
      .update(t.itemImporBundle)
      .set({ entityHash: "9".repeat(64) })
      .where(eq(t.itemImporBundle.entityId, card.entityId));
  };
  await expect(stageChapterReadingMigration(exact)).rejects.toThrow("INVENTORY_DRIFT");
  expect(await testDb.select().from(t.imporBundle)).toHaveLength(3);
  expect(await beforeData()).toEqual(before);
  expect(objects.size).toBeGreaterThan(2);
  await testDb
    .update(t.itemImporBundle)
    .set({ entityHash: card.entityHash })
    .where(eq(t.itemImporBundle.entityId, card.entityId));
  // Deterministic interleaving: a previously unrelated root is now the
  // learner-visible chapter edition between preflight and draft persistence.
  afterUpload = async () => {
    afterUpload = undefined;
    await testDb.insert(t.imporBundle).values({
      id: "shadow",
      bundleId: "s",
      ...base,
      status: "published",
      checksum: "3".repeat(64),
      validationReport: { valid: true },
    });
    await testDb
      .insert(t.reviewBundle)
      .values({ id: "s-review", imporBundleId: "shadow", reviewerId: actor, status: "approved" });
    await testDb.insert(t.publikasiBundle).values({
      id: "s-receipt",
      imporBundleId: "shadow",
      approvedReviewId: "s-review",
      publishedBy: actor,
      status: "published",
      publicationHash: "3".repeat(64),
    });
    await testDb.insert(t.itemImporBundle).values({
      id: "s-item",
      imporBundleId: "shadow",
      entityId: a.id,
      entityType: "article",
      entityVersion: 3,
      entityHash: "3".repeat(64),
      status: "published",
    });
    await testDb.insert(t.artikel).values({
      ...canon,
      id: a.id + ":v3",
      version: 3,
      sourceHash: a.sourceHash,
      generationHash: "3".repeat(64),
      slug: "alternate",
      title: "Alternate",
      contentMarkdown: "Newer",
    });
  };
  await expect(stageChapterReadingMigration(exact)).rejects.toThrow("CANONICAL_READING_DRIFT");
  expect((await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, "prior")))[0].status).toBe("draft");
  await testDb.delete(t.artikel).where(eq(t.artikel.id, a.id + ":v3"));
  await testDb.delete(t.itemImporBundle).where(eq(t.itemImporBundle.imporBundleId, "shadow"));
  await testDb.delete(t.publikasiBundle).where(eq(t.publikasiBundle.imporBundleId, "shadow"));
  await testDb.delete(t.reviewBundle).where(eq(t.reviewBundle.imporBundleId, "shadow"));
  await testDb.delete(t.imporBundle).where(eq(t.imporBundle.id, "shadow"));
  const staged = await stageChapterReadingMigration(exact);
  expect(staged.created).toBe(true);
  const { publishProductBundle } = await import("@/lib/bundle/product-publication");
  await expect(
    publishProductBundle({ importId: staged.importId, expectedRevision: staged.checksum, publishedBy: actor }),
  ).rejects.toThrow("CHAPTER_MIGRATION_RELEASE_NOT_ENABLED");
  const { createRevisionDraft } = await import("@/lib/authoring/revision-service");
  await expect(
    createRevisionDraft({
      actorId: actor,
      kind: "product",
      baseImportId: staged.importId,
      expectedRevision: staged.checksum,
    }),
  ).rejects.toThrow("CHAPTER_MIGRATION_RESTAGE_REQUIRED");
  expect(staged.publicationAuthorized).toBe(false);
  expect(await stageChapterReadingMigration(exact)).toEqual({ ...staged, created: false });
  const [created] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, staged.importId));
  const good = objects.get(created.sourceUriOrKey)!.slice();
  const unchanged = await testDb.select().from(t.imporBundle).orderBy(t.imporBundle.id);
  objects.delete(created.sourceUriOrKey);
  await expect(stageChapterReadingMigration(exact)).rejects.toThrow("STORED_ARTIFACT_UNAVAILABLE");
  expect(objects.has(created.sourceUriOrKey)).toBe(false);
  for (const wrong of [new Uint8Array([0, 1, 2]), old.bytes]) {
    objects.set(created.sourceUriOrKey, wrong);
    await expect(stageChapterReadingMigration(exact)).rejects.toThrow("STORED_ARTIFACT_MISMATCH");
    expect(objects.get(created.sourceUriOrKey)).toEqual(wrong);
  }
  expect(await testDb.select().from(t.imporBundle).orderBy(t.imporBundle.id)).toEqual(unchanged);
  objects.set(created.sourceUriOrKey, good);
  expect(await stageChapterReadingMigration(exact)).toEqual({ ...staged, created: false });
  const { rehearseChapterMigrationCutover } = await import("@/lib/authoring/chapter-migration-cutover");
  const rehearsal = await rehearseChapterMigrationCutover(staged.importId, staged.checksum);
  expect(rehearsal.publicationAuthorized).toBe(false);
  expect(rehearsal.binding).toMatchObject({
    sourceImportId: "live",
    targetImportId: staged.importId,
    rootId,
    courseId: course,
    chapterId: ch,
    pairs: [
      { kind: "article", oldId: a.id, newId: a.id + ":v2", oldSlug: a.slug },
      { kind: "diktat", oldId: d.id, newId: d.id + ":v2" },
    ],
  });
  const [targetItem] = await testDb
    .select()
    .from(t.itemImporBundle)
    .where(eq(t.itemImporBundle.imporBundleId, staged.importId));
  await testDb
    .update(t.itemImporBundle)
    .set({ entityHash: "e".repeat(64) })
    .where(eq(t.itemImporBundle.id, targetItem.id));
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow(
    "CANDIDATE_INVENTORY",
  );
  await testDb
    .update(t.itemImporBundle)
    .set({ entityHash: targetItem.entityHash })
    .where(eq(t.itemImporBundle.id, targetItem.id));
  await testDb
    .insert(t.imporBundle)
    .values({
      id: "competing",
      bundleId: "new-draft",
      ...base,
      status: "draft",
      checksum: "8".repeat(64),
      validationReport: { revisionLineage: { rootImportId: rootId } },
    });
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow("COMPETING_DRAFT");
  await testDb.delete(t.imporBundle).where(eq(t.imporBundle.id, "competing"));
  afterDownload = async (key) => {
    if (key !== created.sourceUriOrKey) return;
    afterDownload = undefined;
    const marker = created.validationReport.chapterReadingMigration as Record<string, unknown>;
    await testDb.update(t.imporBundle).set({validationReport:{...created.validationReport,chapterReadingMigration:{...marker,archiveSha256:"2".repeat(64)}}}).where(eq(t.imporBundle.id,created.id));
  };
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow("STORED_ARCHIVE");
  await testDb.update(t.imporBundle).set({validationReport:created.validationReport}).where(eq(t.imporBundle.id,created.id));
  await testDb.insert(t.auditMutasi).values({id:"conflicting-proof", entityType:"authoring_revision",entityId:"prior",action:"draft_superseded",correlationId:rootId,afterSnapshot:{successorImportId:"other",successorRevision:"4".repeat(64)}});
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow("PREDECESSOR_RECEIPT");
  await testDb.delete(t.auditMutasi).where(eq(t.auditMutasi.id,"conflicting-proof"));
  const [liveRow] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id,"live"));
  const sourceHistory=liveRow.validationReport.revisionLineage as Record<string,unknown>;
  await testDb.update(t.imporBundle).set({validationReport:{...liveRow.validationReport,revisionLineage:{...sourceHistory,previousRevision:"9".repeat(64)}}}).where(eq(t.imporBundle.id,liveRow.id));
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow("PUBLISHED_ANCESTRY");
  await testDb.update(t.imporBundle).set({validationReport:liveRow.validationReport}).where(eq(t.imporBundle.id,liveRow.id));
  const [priorRow] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, "prior"));
  const predecessor = priorRow.validationReport.revisionLineage as Record<string,unknown>;
  await testDb.update(t.imporBundle).set({validationReport:{...priorRow.validationReport,revisionLineage:{...predecessor,previousRevision:"1".repeat(64)}}}).where(eq(t.imporBundle.id,"prior"));
  await expect(rehearseChapterMigrationCutover(staged.importId, staged.checksum)).rejects.toThrow("PREDECESSOR_CHAIN");
  await testDb.update(t.imporBundle).set({validationReport:priorRow.validationReport}).where(eq(t.imporBundle.id,"prior"));
  expect(await rehearseChapterMigrationCutover(staged.importId, staged.checksum)).toEqual(rehearsal);
  expect(created).toMatchObject({
    status: "draft",
    version: 5,
    checksum: next.bundle.checksum,
    validationReport: {
      chapterReadingMigration: { sourceImportId: "live" },
      revisionLineage: { rootImportId: rootId, previousImportId: "prior", baseRevision: src.checksum },
    },
  });
  expect((await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, "prior")))[0].status).toBe("withdrawn");
  expect(await beforeData()).toEqual(before);
  expect(objects.get("old-pdf")).toEqual(new TextEncoder().encode("prior-pdf"));
  await runSignedCutoverFixture({ client, testDb, objects, old, next, actor, student, targetId: staged.importId, expectedBinding: rehearsal.binding });
  expect(await beforeData()).toEqual(before);
  await expect(publishProductBundle({ importId: staged.importId, expectedRevision: staged.checksum, publishedBy: actor })).rejects.toThrow("CHAPTER_MIGRATION_RELEASE_NOT_ENABLED");
}, 60000);
