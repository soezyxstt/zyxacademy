import { and, desc, eq, exists, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { buktiPdfBundle, diktatMateri, imporBundle, itemImporBundle, publikasiBundle } from "@/db/schema";
import { PRODUCT_DIKTAT_ENGLISH_PROFILE, PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE } from "@/lib/materials/diktat-renderer-policy";

function englishPdfPublication(courseIds: string[]) {
  return and(
    inArray(imporBundle.courseId, courseIds), eq(imporBundle.bundleType, "product"),
    eq(imporBundle.status, "published"), inArray(imporBundle.version, [4, 5]),
    sql`(${imporBundle.validationReport} -> 'productV4PdfEvidence') is not null`,
    eq(publikasiBundle.status, "published"), eq(itemImporBundle.status, "published"), eq(itemImporBundle.entityType, "diktat"),
    eq(itemImporBundle.entityVersion, diktatMateri.version),
    eq(diktatMateri.id, sql`case when ${itemImporBundle.entityVersion} = 1 then ${itemImporBundle.entityId}
      else ${itemImporBundle.entityId} || ':v' || ${itemImporBundle.entityVersion}::text end`),
    eq(buktiPdfBundle.productId, itemImporBundle.entityId),
    eq(buktiPdfBundle.diktatHash, diktatMateri.generationHash),
    eq(buktiPdfBundle.printProfile, sql`case when ${diktatMateri.examScope} is null then ${PRODUCT_DIKTAT_ENGLISH_PROFILE} else ${PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE} end`),
    eq(buktiPdfBundle.status, "ready"), isNull(buktiPdfBundle.failureCode),
    isNotNull(buktiPdfBundle.pageCount), ne(buktiPdfBundle.storageKey, diktatMateri.fileKey),
  );
}

/** Correlated metadata for the current published Diktat, with no object-store requests. */
export function hasPublishedEnglishDiktatPdf(courseIds: string[]) {
  return exists(db.select({ id: buktiPdfBundle.id }).from(itemImporBundle)
    .innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId))
    .innerJoin(publikasiBundle, eq(publikasiBundle.imporBundleId, imporBundle.id))
    .innerJoin(buktiPdfBundle, eq(buktiPdfBundle.imporBundleId, imporBundle.id))
    .where(englishPdfPublication(courseIds))).mapWith(Boolean);
}

type PublishedEnglishDiktat = {
  id: string;
  courseId: string;
  courseIds: string[];
  fileKey: string;
  version: number;
  generationHash: string;
};

/** This reader is called only after the requested edition's course permission checks. */
export async function readPublishedEnglishDiktatPdf(input: PublishedEnglishDiktat) {
  const [owner] = await db.select({ row: imporBundle, productId: itemImporBundle.entityId }).from(diktatMateri)
    .innerJoin(itemImporBundle, eq(itemImporBundle.entityVersion, diktatMateri.version))
    .innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId))
    .innerJoin(publikasiBundle, eq(publikasiBundle.imporBundleId, imporBundle.id))
    .innerJoin(buktiPdfBundle, eq(buktiPdfBundle.imporBundleId, imporBundle.id))
    .where(and(
      eq(diktatMateri.id, input.id), eq(diktatMateri.mataKuliahId, input.courseId),
      eq(diktatMateri.status, "published"), eq(diktatMateri.version, input.version),
      eq(diktatMateri.fileKey, input.fileKey), eq(diktatMateri.generationHash, input.generationHash),
      englishPdfPublication(input.courseIds),
    )).orderBy(desc(publikasiBundle.publishedAt), imporBundle.id).limit(1);
  if (!owner) return null;

  const [{ readProductBundleForDiktat }, { readPublishedDiktatReceipt, publishedDiktatPreviewBindings }, { verifyCanonicalProductPdf }, { storage }] = await Promise.all([
    import("@/lib/bundle/product-staged-worker"), import("@/lib/bundle/product-diktat-evidence"),
    import("@/lib/bundle/product-pdf-selection"), import("@/lib/storage"),
  ]);
  const [bundle, receipt] = await Promise.all([readProductBundleForDiktat(owner.row.id), readPublishedDiktatReceipt(owner.row)]);
  if (!receipt || bundle.checksum !== owner.row.checksum) return null;
  const edition = { ...input, language: "en" as const, productId: owner.productId };
  const readBinding = () => db.transaction(async tx => {
    const [locked] = await tx.select().from(imporBundle).where(and(eq(imporBundle.id, owner.row.id),
      eq(imporBundle.checksum, owner.row.checksum), eq(imporBundle.sourceUriOrKey, owner.row.sourceUriOrKey),
      eq(imporBundle.validationReport, owner.row.validationReport))).limit(1).for("share");
    if (!locked) return null;
    const rows = await tx.select().from(buktiPdfBundle).where(and(eq(buktiPdfBundle.imporBundleId, locked.id),
      eq(buktiPdfBundle.productId, owner.productId))).for("share");
    return (await publishedDiktatPreviewBindings(tx, locked, bundle, rows, receipt, edition)).get(owner.productId) ?? null;
  });
  const binding = await readBinding();
  if (!binding) return null;
  if (!storage.download) throw new Error("DIKTAT_ENGLISH_PDF_STORAGE_UNAVAILABLE");
  let bytes: Uint8Array | undefined;
  const valid = await verifyCanonicalProductPdf({ existingKey: binding.storageKey, binding, read: async key => {
    bytes = await storage.download!(key);
    return bytes;
  } });
  if (!valid || !bytes || JSON.stringify(await readBinding()) !== JSON.stringify(binding)) throw new Error("DIKTAT_ENGLISH_PDF_STALE");
  const product = bundle.products.find(product => product.productType === "diktat" && product.id === owner.productId);
  if (!product || product.productType !== "diktat") return null;
  return { bytes, title: product.translations?.en.title ?? product.title };
}
