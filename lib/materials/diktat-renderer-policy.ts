/** Shared identity for legacy rendering and PDF evidence selection. */
export const PRODUCT_DIKTAT_RENDERER_VERSION = "zyx-diktat-worker-v7";
export const PRODUCT_DIKTAT_PRINT_PROFILE = "a4-self-study-readable-v3";

export const PRODUCT_EXAM_DIKTAT_PRINT_PROFILE = "a4-exam-review-v1";
export const PRODUCT_DIKTAT_ENGLISH_PROFILE = `${PRODUCT_DIKTAT_PRINT_PROFILE}-en`;
export const PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE = `${PRODUCT_EXAM_DIKTAT_PRINT_PROFILE}-en`;
export const CHAPTER_DIKTAT_MAX_PAGES = 4;
export const EXAM_DIKTAT_MAX_PAGES = 15;
export const EXAM_DIKTAT_TARGET_PAGES = { minPages: 10, maxPages: 12 } as const;

/** The extended budget is server-derived from a validated V4 product only. */
export function isExamDiktat(product: { productType: string; schemaVersion: string }): boolean {
  return product.productType === "diktat" && product.schemaVersion === "diktat.v4" && "examScope" in product && product.examScope != null;
}

export function diktatPdfPageLimit(printProfile: string): number {
  return printProfile === PRODUCT_EXAM_DIKTAT_PRINT_PROFILE || printProfile === PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE ? EXAM_DIKTAT_MAX_PAGES : CHAPTER_DIKTAT_MAX_PAGES;
}
