import type { ProductEntity } from "./product-validator";
import type { CanonicalLock } from "@/lib/vectorize/canonical-locks";

/** Serialize all editions of the same reader, including a different import root
 * or a draft claiming the next version. Product IDs are already globally scoped. */
export function chapterReadingLocks(products: readonly ProductEntity[]): CanonicalLock[] {
  return products
    .filter((p) => p.productType === "article" || p.productType === "diktat")
    .map((p) => ({ domain: "product", entityType: "chapter_reading_lineage_" + p.productType, entityId: p.id }));
}
