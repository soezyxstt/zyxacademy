import { notFound } from "next/navigation";
import { prepareProductDraftPreview } from "@/lib/authoring/product-draft-preview";
import { PIPE_FLOW_DRAFT } from "@/tests/fixtures/engineering-3d-pipe-article";
import { isPipeInspectionCase, pipeInspectionDraft } from "@/tests/fixtures/engineering-3d-pipe-inspection";
import { PipeArticleReader } from "./reader";

export default async function PipeArticleFixturePage({
  searchParams,
}: {
  searchParams: Promise<{ inspection?: string | string[] }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { inspection } = await searchParams;
  if (inspection !== undefined && !isPipeInspectionCase(inspection)) notFound();
  const preview = prepareProductDraftPreview(inspection ? pipeInspectionDraft(inspection) : PIPE_FLOW_DRAFT);
  const article = preview.products[0];
  if (preview.checks.structure !== "passed" || article?.productType !== "article") {
    throw new Error(`Pipe lesson fixture is invalid: ${JSON.stringify(preview.issues)}`);
  }
  return <PipeArticleReader article={article.article} />;
}
