import { notFound, redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";
import { resolveLegacyBundleReviewHref } from "../../legacy-redirect";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string; bundleId: string }>;
};

/** Legacy bundle detail route, replaced by the entity-first review workspace. */
export default async function LegacyCourseProductReviewPage({ params }: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const { slug, bundleId } = await params;
  const identity = await resolveCourseIdentity(slug);
  if (!identity) notFound();

  redirect(await resolveLegacyBundleReviewHref(identity, bundleId, "article"));
}
