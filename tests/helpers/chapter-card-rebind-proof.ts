import { expect, mock } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { storage } from "@/lib/storage";
import { deterministicProductSerialization as serialize, type ProductDependency } from "@/lib/bundle/product-validator";
import { inspectChapterCardRebindSource, inspectChapterMigrationSource } from "@/lib/authoring/chapter-migration-source";
import { chapterMigrationArchives } from "./chapter-migration-writer-archives";
import type { createPostgresTestDb } from "./postgres";

const digest = (value: unknown) => createHash("sha256").update(serialize(value)).digest("hex");
const key = (e: ProductDependency) => "canonical-dependency-" + createHash("sha256").update("canonical-dependency:" +
  serialize([e.upstreamEntityType,e.upstreamEntityId,e.upstreamVersion,e.downstreamEntityType,e.downstreamEntityId,e.downstreamVersion])).digest("hex").slice(0,32);
type TestDb = Awaited<ReturnType<typeof createPostgresTestDb>>["testDb"];

/** Test-only CAS. There is intentionally NO production caller, migration flag or public writer. */
export async function runNinePinRebindProof(testDb: TestDb, objects: Map<string,Uint8Array>) {
  const {old, next} = chapterMigrationArchives({structuredLegacy:true,nineArticlePins:true});
  const sourcePins = old.bundle.dependencies.filter(e => e.upstreamEntityType === "product" && (e.downstreamEntityType === "flashcard" || e.downstreamEntityType === "flashcard_set"));
  const snapshot = async (tx: Pick<TestDb,"select">) => Promise.all([
    tx.select().from(t.flashcard).orderBy(t.flashcard.id), tx.select().from(t.flashcards).orderBy(t.flashcards.id),
    tx.select().from(t.setFlashcard).orderBy(t.setFlashcard.id), tx.select().from(t.flashcardIde).orderBy(t.flashcardIde.id),
    tx.select().from(t.studentFlashcardProgress).orderBy(t.studentFlashcardProgress.id),
    tx.select().from(t.kemajuanBacaArtikel).orderBy(t.kemajuanBacaArtikel.id),
  ]);
  const originalStudents = await snapshot(testDb);
  const originalEdges = await testDb.select().from(t.ketergantunganProduk).orderBy(t.ketergantunganProduk.id);
  const originalImport = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id,"live"));
  expect(sourcePins).toHaveLength(10);
  // Seed a different actually admitted archive inside this disposable transaction, then roll everything back.
  const rollback = Error("NINE_PIN_REHEARSAL_ROLLBACK");
  await expect(testDb.transaction(async (tx) => {
    await tx.update(t.imporBundle).set({checksum:old.bundle.checksum,sourceUriOrKey:"nine.zip"}).where(eq(t.imporBundle.id,"live"));
    await tx.update(t.imporBundle).set({status:"withdrawn"}).where(eq(t.imporBundle.id,"prior"));
    const receipt = digest({bundleChecksum:old.bundle.checksum, productIds:old.bundle.products.map(p => p.id+":"+p.version).sort()});
    await tx.update(t.publikasiBundle).set({publicationHash:receipt}).where(eq(t.publikasiBundle.id,"receipt"));
    // The surrounding MA fixture has 14 scheduled cards; place five in a second synthetic set
    // before taking the FI-shaped baseline. Their schedule rows remain exact throughout the rehearsal.
    const set = old.bundle.products.find(p=>p.productType==="flashcard_set")!;
    const [seedSet] = await tx.select().from(t.setFlashcard).where(eq(t.setFlashcard.id,set.id));
    await tx.insert(t.setFlashcard).values({...seedSet,id:"other-container"});
    const spare = await tx.select().from(t.flashcard).where(eq(t.flashcard.setFlashcardId,set.id));
    for (const c of spare.filter(c=>!set.cards.includes(c.id))) await tx.update(t.flashcard).set({setFlashcardId:"other-container"}).where(eq(t.flashcard.id,c.id));
    await tx.update(t.setFlashcard).set({generationHash:set.generationHash, curatorId: old.bundle.manifest.creatorId}).where(eq(t.setFlashcard.id,set.id));

    await tx.delete(t.itemImporBundle).where(eq(t.itemImporBundle.imporBundleId,"live"));
    const items = [...old.bundle.products.map(p=>({entityId:p.id,entityType:p.productType,entityVersion:p.version,entityHash:digest(p)})),
      ...old.bundle.dependencies.map(e=>({entityId:e.id,entityType:"dependency",entityVersion:e.downstreamVersion,entityHash:digest(e)}))];
    await tx.insert(t.itemImporBundle).values(items.map((v,i)=>({...v,id:"nine-item-"+i,imporBundleId:"live",status:"published" as const})));
    await tx.delete(t.ketergantunganProduk);
    await tx.insert(t.ketergantunganProduk).values(old.bundle.dependencies.map(e => ({...e,id:key(e)})));
    const ports = {database:tx as unknown as typeof db,store:{...storage,download:async (name:string) => {expect(name).toBe("nine.zip");return old.bytes;}}};
    const inspect = () => inspectChapterCardRebindSource("live",old.bundle.checksum,next.bytes,ports);
    const edgesBefore = await tx.select().from(t.ketergantunganProduk).orderBy(t.ketergantunganProduk.id);
    const p = await inspect();
    if (!("proposal" in p) || !p.proposal) throw Error("EXPECTED_NINE_PIN_PROPOSAL");
    expect(p.proposal.moves).toHaveLength(10);
    expect(p.proposal).toMatchObject({writeAuthorized:false,sourceReceipt:receipt});
    expect(p.publicationAuthorized).toBe(false);
    expect(await inspect()).toEqual(p);
    expect(await tx.select().from(t.ketergantunganProduk).orderBy(t.ketergantunganProduk.id)).toEqual(edgesBefore);
    await expect(inspectChapterMigrationSource("live",old.bundle.checksum,next.bytes,ports)).rejects.toThrow("DEPENDENT_PRODUCT_REBIND_REQUIRED");

    // Exercise the real writer against the same disposable transaction; no staging store or DB is contacted.
    objects.set("nine.zip",old.bytes);
    mock.module("@/db", () => ({db: tx}));
    try {
      const { stageChapterReadingMigration } = await import("@/lib/authoring/chapter-migration-writer");
      await expect(stageChapterReadingMigration({actorId:old.bundle.manifest.creatorId,sourceImportId:"live",
        sourceChecksum:old.bundle.checksum,expectedComparisonHash:p.comparisonHash,candidateBytes:next.bytes}))
        .rejects.toThrow("CHAPTER_MIGRATION_DEPENDENT_PRODUCT_REBIND_REQUIRED");
    } finally {
      mock.module("@/db", () => ({db:testDb}));
      objects.delete("nine.zip");
    }
    // A second draft owning an unchanged physical card is a blocker even when its logical root differs.
    const c = old.bundle.products.find(v=>v.productType==="flashcard")!;
    const [foreign] = await tx.insert(t.imporBundle).values({id:"alternate",bundleId:"alternate",bundleType:"product",version:3,courseId:"legacy",
      requestedBy:old.bundle.manifest.creatorId,sourceUriOrKey:"other.zip",status:"draft",checksum:"8".repeat(64),validationReport:{valid:true}}).returning();
    await tx.insert(t.itemImporBundle).values({id:"alternate-card",imporBundleId:foreign.id,entityType:"flashcard",entityId:c.id,entityVersion:c.version,entityHash:digest(c),status:"draft"});
    await expect(inspect()).rejects.toThrow("CARD_REBIND_OWNERSHIP");
    await tx.update(t.itemImporBundle).set({entityType:"flashcard_set",entityId:set.id,entityVersion:set.version,entityHash:digest(set)}).where(eq(t.itemImporBundle.id,"alternate-card"));
    await expect(inspect()).rejects.toThrow("CARD_REBIND_OWNERSHIP");
    await tx.update(t.itemImporBundle).set({entityVersion:set.version+1}).where(eq(t.itemImporBundle.id,"alternate-card"));
    await expect(inspect()).rejects.toThrow("CARD_REBIND_OWNERSHIP");
    await tx.update(t.imporBundle).set({status:"withdrawn"}).where(eq(t.imporBundle.id,foreign.id));
    await tx.update(t.setFlashcard).set({creatorId:"fixture-student"}).where(eq(t.setFlashcard.id,set.id));
    await expect(inspect()).rejects.toThrow("CARD_SET_DRIFT");
    await tx.update(t.setFlashcard).set({creatorId:seedSet.creatorId,curatorId:null}).where(eq(t.setFlashcard.id,set.id));
    await expect(inspect()).rejects.toThrow("CARD_SET_DRIFT");
    await tx.update(t.setFlashcard).set({curatorId:old.bundle.manifest.creatorId}).where(eq(t.setFlashcard.id,set.id));
    await tx.update(t.flashcard).set({setFlashcardId:"other-container"}).where(eq(t.flashcard.id,c.id));
    await expect(inspect()).rejects.toThrow("CARD_MEMBERSHIP_DRIFT");
    await tx.update(t.flashcard).set({setFlashcardId:set.id}).where(eq(t.flashcard.id,c.id));
    // The deliberate membership-drift probe changes updatedAt; establish the seeded post-probe baseline before CAS.

    await tx.update(t.publikasiBundle).set({publicationHash:"4".repeat(64)}).where(eq(t.publikasiBundle.id,"receipt"));
    await expect(inspect()).rejects.toThrow("PUBLICATION_RECEIPT");
    await tx.update(t.publikasiBundle).set({publicationHash:receipt}).where(eq(t.publikasiBundle.id,"receipt"));
    const edge = t.ketergantunganProduk;
    const apply = async (connection: typeof tx) => {
      for (const {from,to} of p.proposal!.moves) {
        const deleted = await connection.delete(edge).where(and(eq(edge.id,key(from)),
          eq(edge.upstreamEntityType,from.upstreamEntityType),eq(edge.upstreamEntityId,from.upstreamEntityId),
          eq(edge.upstreamHash,from.upstreamHash),eq(edge.upstreamVersion,from.upstreamVersion),
          eq(edge.downstreamEntityType,from.downstreamEntityType),eq(edge.downstreamEntityId,from.downstreamEntityId),
          eq(edge.downstreamHash,from.downstreamHash),eq(edge.downstreamVersion,from.downstreamVersion),
          eq(edge.freshness,from.freshness),isNull(edge.reason))).returning({id:edge.id});
        if (deleted.length !== 1) throw Error("NINE_PIN_CAS_CONFLICT");
        // PK + full canonical identity unique index reject a pre-existing new key.
        await connection.insert(edge).values({...to,id:key(to)});
      }
    };
    const [association] = await tx.select().from(t.flashcardIde).where(eq(t.flashcardIde.flashcardId,c.id));
    await tx.update(t.flashcardIde).set({weight:association.weight === 0.5 ? 0.25 : 0.5}).where(eq(t.flashcardIde.id,association.id));
    await expect(inspect()).rejects.toThrow("CARD_IDEA_DRIFT");
    await tx.delete(t.flashcardIde).where(eq(t.flashcardIde.id,association.id));
    await expect(inspect()).rejects.toThrow("CARD_IDEA_DRIFT");
    await tx.insert(t.flashcardIde).values(association);
    const [seedIdea] = await tx.select().from(t.ide).where(eq(t.ide.id,association.ideId));
    await tx.insert(t.ide).values({...seedIdea,id:"unrelated-rebind-fixture-idea",stableKey:"unrelated-rebind-fixture-key",code:"unrelated-rebind-fixture-code"});
    await tx.insert(t.flashcardIde).values({...association,id:"extra-fixture-association",ideId:"unrelated-rebind-fixture-idea"});
    await expect(inspect()).rejects.toThrow("CARD_IDEA_DRIFT");
    await tx.delete(t.flashcardIde).where(eq(t.flashcardIde.id,"extra-fixture-association"));
    const learnerBaseline = await snapshot(tx);
    const first = p.proposal.moves[0];
    const orphan = {...first.from,downstreamEntityId:"orphan"};
    await tx.insert(edge).values({...orphan,id:key(orphan)});
    await expect(inspect()).rejects.toThrow("CARD_CANONICAL_EDGE_DRIFT");
    await tx.delete(edge).where(eq(edge.id,key(orphan)));
    await tx.insert(edge).values({...first.to,id:key(first.to)});
    await expect(inspect()).rejects.toThrow();
    await tx.delete(edge).where(eq(edge.id,key(first.to)));
    const fanout = {...first.from,upstreamEntityId:first.from.downstreamEntityId,downstreamEntityId:"external"};
    await tx.insert(edge).values({...fanout,id:key(fanout)});
    await expect(inspect()).rejects.toThrow("CARD_FANOUT_UNSUPPORTED");
    await tx.delete(edge).where(eq(edge.id,key(fanout)));
    const stale = p.proposal.moves[p.proposal.moves.length-1].from;
    await tx.update(edge).set({upstreamHash:"3".repeat(64)}).where(eq(edge.id,key(stale)));
    const withConflict = await tx.select().from(edge).orderBy(edge.id);
    await expect(tx.transaction(async savepoint => apply(savepoint))).rejects.toThrow("NINE_PIN_CAS_CONFLICT");
    expect(await tx.select().from(edge).orderBy(edge.id)).toEqual(withConflict);
    await tx.update(edge).set({upstreamHash:stale.upstreamHash}).where(eq(edge.id,key(stale)));
    expect((await inspect())).toEqual(p);
    await apply(tx);
    const after = await tx.select().from(edge).orderBy(edge.id);
    const changedOld = new Set(p.proposal.moves.map(m=>key(m.from))), changedNew = new Set(p.proposal.moves.map(m=>key(m.to)));
    expect(after.filter(e=>!changedNew.has(e.id))).toEqual(edgesBefore.filter(e=>!changedOld.has(e.id)));
    for (const m of p.proposal.moves) {
      const {id:_archiveId,...fields} = m.to;
      expect(after.find(e=>e.id===key(m.to))).toMatchObject({...fields,reason:null});
      expect(after.some(e=>e.id===key(m.from))).toBe(false);
    }
    expect(await snapshot(tx)).toEqual(learnerBaseline);
    throw rollback;
  })).rejects.toBe(rollback);
  expect(await snapshot(testDb)).toEqual(originalStudents);
  expect(await testDb.select().from(t.ketergantunganProduk).orderBy(t.ketergantunganProduk.id)).toEqual(originalEdges);
  expect(await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id,"live"))).toEqual(originalImport);
}
