import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import * as t from "@/db/schema";
import { authenticateProductFixturePdf, signFixtureEvidence } from "./chapter-migration-signed-evidence";
import type { createPostgresTestDb } from "./postgres";
import type { chapterMigrationArchives } from "./chapter-migration-writer-archives";
import type { checkChapterMigrationCutover } from "@/lib/authoring/chapter-migration-cutover";

type Local = Awaited<ReturnType<typeof createPostgresTestDb>>;
type Archive = ReturnType<typeof chapterMigrationArchives>["old"];
type Binding = Awaited<ReturnType<typeof checkChapterMigrationCutover>>;
function stableId(prefix: string, value: string) {
  return prefix + "-" + createHash("sha256").update(prefix + ":" + value).digest("hex").slice(0,32);
}
export async function seedLiveDependencies(db: Local["testDb"], src: Archive["bundle"], actor: string, course: string, ch: string) {
  const a = src.products.find((p) => p.productType === "article")!;
  const set = src.products.find((p) => p.productType === "flashcard_set")!;
  for (const idea of a.ideaLinks) await db.insert(t.ide).values({id: idea.id, mataKuliahId: course, babId: ch, stableKey: idea.id, code: idea.id, canonicalStatement: "Limit", conciseExplanation: "Limit", semanticHash: idea.semanticHash, generationHash: "1".repeat(64), version: idea.version, status: "published", creatorId: actor});
  for (const source of a.sourceRefs) {
    await db.insert(t.sumberMateri).values({id: source.sourceId, mataKuliahId: course, babId: ch, title: "Sumber sintetis", canonicalUriOrR2Key: "fixture/" + source.sourceId, checksum: source.checksum, version: source.version, status: "active", creatorId: actor});
    for (const [index, id] of source.excerptIds.entries()) await db.insert(t.potonganSumber).values({id, sumberMateriId: source.sourceId, sourceVersion: source.version, content: "Limit", startOffset: index * 20, endOffset: index * 20 + 5, checksum: source.checksum});
  }
  for (const [orderIndex, section] of a.sections.entries()) if (section.learningSectionId) await db.insert(t.bagianPembelajaran).values({id: section.learningSectionId, mataKuliahId: course, babId: ch, stableKey: section.learningSectionId, title: section.title, slug: section.slug, orderIndex, learningObjective: section.learningObjective, status: "published"});
  await db.insert(t.setFlashcard).values({id: set.id, mataKuliahId: course, babId: ch, title: set.title, version: set.version, status: "published", generationHash: set.generationHash, creatorId: actor});
  for (const p of src.products) if (p.productType === "flashcard") {
    await db.insert(t.flashcard).values({id: p.id, setFlashcardId: set.id, front:p.front, back:p.back, explanation:p.explanation, version:p.version, status:"published", generationHash:p.generationHash});
    for (const l of p.ideaLinks) await db.insert(t.flashcardIde).values({id:stableId("flashcard-ide", p.id + ":" + l.id), flashcardId:p.id, ideId:l.id, weight:l.weight});
  }
}

/** Only used by the PGlite contract suite. No hosted DB, storage, queues, auth or operator caller. */
export async function runSignedCutoverFixture({testDb, objects, old, next, actor, student, targetId, expectedBinding}: Local & {
  objects: Map<string, Uint8Array>; old: Archive; next: Archive; actor: string; student: string; targetId: string; expectedBinding: Binding;
}) {
  const { checkChapterMigrationCutover } = await import("@/lib/authoring/chapter-migration-cutover");
  const { installChapterReadingMigrationAliases, resolveChapterReadingAlias } = await import("@/lib/authoring/chapter-migration-aliases");
  const { computeChapterProgressEvidence } = await import("@/lib/authoring/chapter-progress-evidence");
  const { readChapterReadingHistory } = await import("@/lib/articles/chapter-reading-history");
  const { withRevisionPublication, revisionEntityKey } = await import("@/lib/authoring/revision-publication-context");
  const { publishProductBundle, withdrawProductBundle, productPublicationLockIdentities } = await import("@/lib/bundle/product-publication");
  const { lockCanonicalIdentities } = await import("@/lib/vectorize/canonical-locks");
  const { validateProductBundleAdmission } = await import("@/lib/bundle/product-admission");
  const [oldAdmission, nextAdmission] = await Promise.all([validateProductBundleAdmission(old.bytes), validateProductBundleAdmission(next.bytes)]);
  if (!oldAdmission.success || !nextAdmission.success) throw Error("REHEARSAL_ARCHIVES_MUST_BE_ADMITTED");
  const before = oldAdmission.data, after = nextAdmission.data;
  const [target] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id,targetId));
  if (!target?.validationReport.chapterReadingMigration) throw Error("REHEARSAL_REQUIRES_QUARANTINED_FIXTURE");
  const signed = await signFixtureEvidence(testDb, target, after, actor);
  objects.set(signed.binding.storageKey, signed.bytes);
  objects.set(signed.receiptKey, signed.receiptBytes);
  const immutableLearner = async (conn: Pick<Local["testDb"],"select">) => Promise.all([
    conn.select().from(t.kemajuanBacaArtikel).orderBy(t.kemajuanBacaArtikel.id),
    conn.select().from(t.studentFlashcardProgress).orderBy(t.studentFlashcardProgress.id),
    conn.select().from(t.flashcard).orderBy(t.flashcard.id),
    conn.select().from(t.flashcardIde).orderBy(t.flashcardIde.id),
    conn.select().from(t.setFlashcard).orderBy(t.setFlashcard.id),
    conn.select().from(t.ketergantunganProduk).where(eq(t.ketergantunganProduk.downstreamEntityType,"flashcard")).orderBy(t.ketergantunganProduk.id),
  ]);
  const baselineLearner = await immutableLearner(testDb);
  // Observe the exact current predecessor/target, then hold all changes inside the disposable DB.
  // Tested success is deliberately rolled back; this is NOT a release command.
  const tables = ["impor_bundle","item_impor_bundle","publikasi_bundle","audit_mutasi","artikel","bagian_artikel","blok_artikel","diktat_materi","ketergantungan_produk","set_flashcard","flashcard","flashcard_ide","kemajuan_baca_artikel","student_flashcard_progress","vector_sync_queue","offline_content_changes","offline_sync_state","bukti_pdf_bundle","review_bundle","review_item_bundle","review_pedagogi_bundle"] as const;
  const snapshot = () => Promise.all(tables.map(async name => [
    name, (await testDb.$client.query(`SELECT to_jsonb(row) state FROM "${name}" row ORDER BY 1`)).rows,
  ]));
  const baseline = await snapshot();
  const immutableBytes = [...objects.entries()].map(([key, value]) => [key, value.slice()] as const);
  const rollback = new Error("INTENTIONAL_REHEARSAL_ROLLBACK");
  const inputs = { importId:target.id, expectedRevision:target.checksum, publishedBy:actor };
  await expect(publishProductBundle(inputs)).rejects.toThrow("CHAPTER_MIGRATION_RELEASE_NOT_ENABLED");
  await expect(testDb.transaction(async (tx) => {
    // Test types use the PGlite driver. Queries and migrations are PostgreSQL.
    const connection = tx as unknown as Parameters<typeof checkChapterMigrationCutover>[0];
    const [source] = await tx.select().from(t.imporBundle).where(eq(t.imporBundle.id,expectedBinding.sourceImportId)).for("update");
    const [candidate] = await tx.select().from(t.imporBundle).where(eq(t.imporBundle.id,target.id)).for("update");
    await lockCanonicalIdentities(connection, [
      ...(await productPublicationLockIdentities(connection,before.products,before.dependencies)),
      ...(await productPublicationLockIdentities(connection,after.products,after.dependencies)),
    ]);
    const binding = await checkChapterMigrationCutover(connection,source,candidate,before,after,createHash("sha256").update(next.bytes).digest("hex"));
    expect(binding).toEqual(expectedBinding);
    const proof = computeChapterProgressEvidence(before, after);
    expect(proof.sections.map((s) => s.key)).toContain("sec-overview");
    expect(proof.sections.map((s) => s.key)).not.toContain("sec-epsilon-delta");
    const {chapterReadingMigration:_quarantine,...localFixtureOnly} = candidate.validationReport;
    // No application switch. Only the transactional test fixture simulates an approved handoff.
    await tx.update(t.imporBundle).set({validationReport:localFixtureOnly}).where(eq(t.imporBundle.id,target.id));
    const reused = new Set(after.products.filter(x=>x.productType.startsWith("flashcard")).map(p=>JSON.stringify([p.productType,p.id,p.version])));
    const prior = new Set(before.products.map(p=>revisionEntityKey(p.productType,p.id)));
    const dispatchCourses = new Set<string>();
    const afterCommit: Array<() => Promise<void>> = [];
    await withRevisionPublication({tx:connection,replacements:new Set(),verifications:new Map([[target.id,signed.logic]]),pdfVerifications:new Map([[target.id,signed.pdf]]),unchangedProducts:reused,previouslyPublishedProducts:prior,dispatchCourses,afterCommit}, async () => {
      await authenticateProductFixturePdf(signed, after, target.id, objects);
      expect(await publishProductBundle(inputs)).toMatchObject({published:true,productCount:17});
      await tx.update(t.imporBundle).set({validationReport:candidate.validationReport}).where(eq(t.imporBundle.id,target.id));
      expect(await withdrawProductBundle({importId:source.id, expectedRevision:source.checksum, withdrawnBy:actor})).toMatchObject({withdrawn:true,productCount:17});
      expect(await resolveChapterReadingAlias(binding.courseId,binding.pairs[0].oldId,()=>true,connection)).toBeNull();
      await installChapterReadingMigrationAliases(connection,{...binding,actorId:actor,progressEvidence:proof});
    });
    expect(await immutableLearner(tx as unknown as Local["testDb"])).toEqual(baselineLearner);
    const events = await tx.select().from(t.offlineContentChanges).orderBy(t.offlineContentChanges.cursor);
    expect(events.map(e=>[e.kind,e.action,e.resourceId])).toEqual([
      ["article","upsert",binding.pairs[0].newId],
      ["diktat","upsert",binding.pairs[1].newId],
      ["article","delete",binding.pairs[0].oldId],
      ["diktat","delete",binding.pairs[1].oldId],
    ]);
    expect(afterCommit).toHaveLength(0);
    expect(dispatchCourses.size).toBe(1);
    for (const p of binding.pairs) {
      const allows = (r: {kind:string;chapterId:string}) => r.kind===p.kind && r.chapterId===binding.chapterId;
      expect(await resolveChapterReadingAlias(binding.courseId,p.oldId,allows,connection)).toBe(p.newId);
      expect(await resolveChapterReadingAlias(binding.courseId,p.oldId,()=>false,connection)).toBeNull();
      if (p.oldSlug) expect(await resolveChapterReadingAlias(binding.courseId,p.oldSlug,allows,connection)).toBe(p.newId);
    }
    const pdfPair = binding.pairs[1];
    const [publishedPdf] = await tx.select().from(t.diktatMateri).where(eq(t.diktatMateri.id,pdfPair.newId));
    expect(publishedPdf).toMatchObject({fileKey:signed.binding.storageKey,generationHash:pdfPair.newHash,status:"published"});
    expect(objects.get(publishedPdf.fileKey!)).toEqual(signed.bytes);
    const historyPorts = {database:connection as unknown as typeof import("@/db").db,store:{download: async (key:string) => {
      const bytes = objects.get(key);
      if (!bytes) throw Error("ABSENT_FIXTURE_ARTIFACT");
      return bytes;
    }}};
    const historyTarget = {id:binding.pairs[0].newId,courseId:binding.courseId,chapterId:binding.chapterId,version:binding.pairs[0].newVersion};
    const allowedHistory = await readChapterReadingHistory(student,historyTarget,async()=>true,historyPorts);
    expect(allowedHistory).toMatchObject({sourceVersion:1,completedSections:15,unchangedCompletedSections:1});
    const sections = await tx.select().from(t.bagianArtikel).where(eq(t.bagianArtikel.artikelId,historyTarget.id));
    const sec = (key:string) => sections.find((s)=>s.sectionKey===key)!.id;
    expect(allowedHistory?.sections[sec("sec-overview")]).toMatchObject({relation:"unchanged",completed:true,timeSpentSeconds:180});
    expect(allowedHistory?.sections[sec("sec-epsilon-delta")]).toMatchObject({relation:"historic",completed:true,timeSpentSeconds:180});
    expect(await readChapterReadingHistory(student,historyTarget,async()=>false,historyPorts)).toBeUndefined();
    expect(await readChapterReadingHistory("different-student",historyTarget,async()=>true,historyPorts)).toBeUndefined();
    expect(await tx.select().from(t.kemajuanBacaArtikel).where(eq(t.kemajuanBacaArtikel.artikelId,historyTarget.id))).toHaveLength(0);
    expect(await tx.select().from(t.flashcard).where(eq(t.flashcard.status,"published"))).toHaveLength(14);
    expect(await tx.select().from(t.studentFlashcardProgress).where(eq(t.studentFlashcardProgress.studentId,student))).toHaveLength(14);
    expect(await tx.select().from(t.ketergantunganProduk).where(and(eq(t.ketergantunganProduk.downstreamEntityType,"flashcard"),eq(t.ketergantunganProduk.downstreamVersion,1)))).toHaveLength(14);
    throw rollback;
  })).rejects.toBe(rollback);
  expect(await snapshot()).toEqual(baseline);
  for (const [key, bytes] of immutableBytes) expect(objects.get(key)).toEqual(bytes);
  await expect(publishProductBundle(inputs)).rejects.toThrow("CHAPTER_MIGRATION_RELEASE_NOT_ENABLED");
}
