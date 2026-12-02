import type { Locale } from "@/lib/i18n/locale";
import { studyMarkdown } from "@/lib/study/presentation";
import { isLearningBundle } from "@/lib/materials/article-v5";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { imporBundle, itemImporBundle, publikasiBundle } from "@/db/schema";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import { readProductBundleForDiktat } from "@/lib/bundle/product-staged-worker";
import { projectDiktatWebMarkdown, type CanonicalDiktatWebRecord } from "./diktat-web-projection";

type Dependencies = { connection: Pick<typeof db, "selectDistinct">; readBundle: typeof readProductBundleForDiktat };

/** Called after the existing published-course lookup; never changes canonical storage. */
export async function publishedDiktatWebMarkdown(
  canonical: CanonicalDiktatWebRecord,
  course: { id: string; legacyCourseId?: string | null },
  dependencies: Dependencies = { connection: db, readBundle: readProductBundleForDiktat },
  locale: Locale = "id",
): Promise<string> {
  if (canonical.mataKuliahId !== course.id) return canonical.contentMarkdown;
  const translated = studyMarkdown(locale, canonical.contentMarkdown, canonical.translations, "contentMarkdown");
  const suffix = `:v${canonical.version}`;
  if (canonical.version > 1 && !canonical.id.endsWith(suffix)) return translated;
  const productId = canonical.version === 1 ? canonical.id : canonical.id.slice(0, -suffix.length);
  const courseIds = [course.id, ...(course.legacyCourseId ? [course.legacyCourseId] : [])];
  try {
    const owners = await dependencies.connection.selectDistinct({ importId: imporBundle.id, entityHash: itemImporBundle.entityHash }).from(itemImporBundle)
      .innerJoin(imporBundle, eq(itemImporBundle.imporBundleId, imporBundle.id))
      .innerJoin(publikasiBundle, eq(publikasiBundle.imporBundleId, imporBundle.id))
      .where(and(eq(itemImporBundle.entityType, "diktat"), eq(itemImporBundle.entityId, productId),
        eq(itemImporBundle.entityVersion, canonical.version), eq(itemImporBundle.status, "published"),
        eq(imporBundle.bundleType, "product"), inArray(imporBundle.version, [4, 5]), eq(imporBundle.status, "published"),
        inArray(imporBundle.courseId, courseIds), eq(publikasiBundle.status, "published"))).limit(2);
    if (!owners.length) return translated;
    if (owners.some(owner => owner.entityHash !== owners[0].entityHash)) return canonical.contentMarkdown;
    const bundle = await dependencies.readBundle(owners[0].importId);
    if (!isLearningBundle(bundle) || !courseIds.includes(bundle.manifest.courseId)) return canonical.contentMarkdown;
    const matches = bundle.products.filter(product => product.productType === "diktat" && product.id === productId && product.version === canonical.version);
    const product = matches[0];
    if (matches.length !== 1 || !product || product.productType !== "diktat" || productEntityHash(product) !== owners[0].entityHash) return canonical.contentMarkdown;
    const article = bundle.products.find(candidate => candidate.productType === "article" && candidate.id === product.sourceArticleId && candidate.version === product.sourceArticleVersion);
    return projectDiktatWebMarkdown(canonical, product, article?.productType === "article" ? article : undefined, locale);
  } catch {
    // Legacy or unavailable archives retain their existing readable authored text.
    return canonical.contentMarkdown;
  }
}
