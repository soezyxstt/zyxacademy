// V5 solution collections and V5 learning products are strictly separate profiles.
type Entity = { productType: string; schemaVersion?: string };
type Profile = { manifest: { schemaVersion: string }; products: readonly Entity[] };
export const isAuthoredArticle = (version: unknown) => version === "article.v4" || version === "article.v5";
export const isV5Learning = (products: readonly Entity[]) =>
  products.some(p => p.productType === "article" && p.schemaVersion === "article.v5") &&
  products.every(p => p.productType === "article" ? p.schemaVersion === "article.v5" :
    p.productType === "diktat" ? p.schemaVersion === "diktat.v4" : ["flashcard", "flashcard_set"].includes(p.productType));
export const isLearningBundle = (bundle: Profile) => bundle.manifest.schemaVersion === "product-bundle.v4" ||
  (bundle.manifest.schemaVersion === "product-bundle.v5" && isV5Learning(bundle.products));
export const isStandaloneSolutionBundle = (bundle: Profile) => bundle.manifest.schemaVersion === "product-bundle.v5" &&
  bundle.products.length === 1 && bundle.products[0]?.productType === "solution_collection";
export const investigationStages = ["predict", "explore", "explain", "verify"] as const;
type Part = { kind: string; markdown?: string };
export function validInvestigation(parts: readonly Part[] | undefined): boolean {
  return parts?.length === 4 && parts[0].kind === "markdown" && parts[1].kind === "visual_ref" &&
    parts[2].kind === "markdown" && Boolean(parts[0].markdown?.trim() && parts[2].markdown?.trim()) &&
    parts[0].markdown?.trim() !== parts[2].markdown?.trim() && parts[3].kind === "worked_example";
}

// The same integer (5) is stored for both V5 envelopes. On row-only paths the
// profile comes exclusively from the server's admitted archive, never the caller.
// Historic V5 rows predate this field and can only be standalone collections.
type ImportProfileRow = { version?: number; validationReport?: unknown };
function storedProfile(row: ImportProfileRow) {
  const report = row.validationReport;
  return report && typeof report === "object" && "productProfile" in report ? report.productProfile : undefined;
}
export function admittedProductProfile(bundle: Profile) {
  return isStandaloneSolutionBundle(bundle) ? { productProfile: "solution-collection.v5" as const }
    : bundle.manifest.schemaVersion === "product-bundle.v5" && isV5Learning(bundle.products) ? { productProfile: "article-learning.v5" as const } : {};
}
export const isLearningImport = (row: ImportProfileRow) => row.version === 4 ||
  (row.version === 5 && storedProfile(row) === "article-learning.v5");
export const isSolutionImport = (row: ImportProfileRow) => row.version === 5 &&
  (storedProfile(row) === undefined || storedProfile(row) === "solution-collection.v5");
export function assertProductImportProfile(row: ImportProfileRow, bundle: Profile) {
  if (row.version === 5 && (isLearningImport(row) !== isLearningBundle(bundle) || isSolutionImport(row) !== isStandaloneSolutionBundle(bundle))) throw new Error("PRODUCT_V5_PROFILE_MISMATCH");
}
