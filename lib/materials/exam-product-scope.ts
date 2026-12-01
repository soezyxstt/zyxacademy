import { isV5Learning } from "@/lib/materials/article-v5";
import { z } from "zod";

const exam = z.enum(["uts", "uas"]);
const distinct = (ids: string[]) => new Set(ids).size === ids.length;
export const examProductScopeSchema = z.object({
  exam,
  chapterIds: z.array(z.string().trim().min(1).max(256)).min(2).max(32).refine(distinct),
}).strict();
export const examWorkflowSelectionSchema = z.object({
  exam,
  chapterKeys: z.array(z.string().min(1).max(4096)).min(2).max(32).refine(distinct),
}).strict();
export type ExamProductScope = z.infer<typeof examProductScopeSchema>;

export function sameExamProductScope(a: ExamProductScope | undefined, b: ExamProductScope | undefined): boolean {
  return a === undefined || b === undefined ? a === b
    : a.exam === b.exam && a.chapterIds.length === b.chapterIds.length && a.chapterIds.every((id, index) => id === b.chapterIds[index]);
}

export function productExamScope(product: { productType: string; examScope?: ExamProductScope }): ExamProductScope | undefined {
  return product.productType === "article" || product.productType === "diktat" ? product.examScope : undefined;
}

export function readExamProductScope(products: readonly ({ productType: string; chapterId?: string; examScope?: ExamProductScope })[], schemaVersion: string): ExamProductScope | undefined {
  const selected = products.map(productExamScope).find(scope => scope !== undefined);
  if (!selected) return undefined;
  if ((schemaVersion !== "product-bundle.v4" && !(schemaVersion === "product-bundle.v5" && isV5Learning(products))) || products.some(product => product.chapterId || !sameExamProductScope(productExamScope(product), selected))) {
    throw new Error("PRODUCT_EXAM_SCOPE_INVALID");
  }
  return selected;
}
