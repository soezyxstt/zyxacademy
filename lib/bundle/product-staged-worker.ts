import { eq } from "drizzle-orm";
import { db } from "@/db";
import { imporBundle } from "@/db/schema";
import { storage } from "@/lib/storage";
import { parseProductBundle, type ProductBundleValidation, type ProductValidationIssue } from "./product-validator";
import { readSecureZip, ZipSecurityError } from "./zip-reader";

function stagedProductValidationError(issues: readonly ProductValidationIssue[]) {
  return Object.assign(new Error(`PRODUCT_BUNDLE_VALIDATION_FAILED:${issues.map(item => item.code).join(",")}`), { issues });
}

// Staging fully admits assets before writing; the stored checksum binds every archive member.
export function parseAdmittedProductBundle(bytes: Uint8Array, row: { bundleId: string; checksum: string }): Extract<ProductBundleValidation, { success: true }>["data"] {
  let result: ProductBundleValidation;
  try {
    result = parseProductBundle(readSecureZip(bytes, {}, { allowInteractiveDocuments: true }), { allowHistoricalRenderer: true });
  } catch (error) {
    throw stagedProductValidationError([error instanceof ZipSecurityError
      ? { code: error.code, message: error.message, path: error.path }
      : { code: "PRODUCT_ZIP_INVALID", message: "The stored Product ZIP could not be read." }]);
  }
  if (!result.success) throw stagedProductValidationError(result.issues);
  if (result.data.manifest.bundleId !== row.bundleId || result.data.checksum !== row.checksum) throw new Error("PRODUCT_BUNDLE_CHECKSUM_MISMATCH");
  return result.data;
}

export async function readProductBundleForDiktat(importId: string) {
  const [row] = await db.select().from(imporBundle).where(eq(imporBundle.id, importId)).limit(1);
  if (!row || row.bundleType !== "product") throw new Error("PRODUCT_BUNDLE_NOT_FOUND");
  if (row.validationReport.valid !== true) throw new Error("PRODUCT_BUNDLE_ADMISSION_REQUIRED");
  if (!storage.download) throw new Error("PRODUCT_BUNDLE_STORAGE_DOWNLOAD_UNAVAILABLE");
  return parseAdmittedProductBundle(await storage.download(row.sourceUriOrKey), row);
}
