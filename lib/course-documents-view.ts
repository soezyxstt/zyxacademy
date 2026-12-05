export type AdminViewKey = "all" | "source" | "product";

/** Locale-neutral admin documents view values, with legacy id aliases accepted. */
export function normalizeViewKey(view?: string | null): AdminViewKey {
  if (view === "sumber" || view === "source") return "source";
  if (view === "produk" || view === "product") return "product";
  return "all";
}

/**
 * Canonical article and diktat materials are Products.
 * Uploads and legacy materials are Sources.
 */
export function isCanonicalProductMaterial(material: { source?: string }): boolean {
  return material.source === "canonical-article" || material.source === "canonical-diktat";
}

export const isProductMaterial = isCanonicalProductMaterial;
