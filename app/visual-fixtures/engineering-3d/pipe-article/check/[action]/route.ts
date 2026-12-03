import { evaluateChoiceResponse, formativeLearnerResponseSchema } from "@/lib/materials/formative-evaluation";
import { formativeAnswerForReveal } from "@/lib/materials/formative-check-answer";
import {
  PIPE_FLOW_ARTICLE_ID, PIPE_FLOW_CHECK, PIPE_FLOW_CHECK_ID, PIPE_FLOW_SECTION_ID,
} from "@/tests/fixtures/engineering-3d-pipe-article";
import {
  pipeInspectionArticleId, pipeInspectionCheck, PIPE_INSPECTION_CHECK_ID, PIPE_INSPECTION_SECTION_ID,
} from "@/tests/fixtures/engineering-3d-pipe-inspection";

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const { action } = await params;
  const body = await request.json().catch(() => null);
  if (body?.articleVersion !== 1) return new Response(null, { status: 404 });
  const inspection = (["a", "b"] as const).find(candidate => pipeInspectionArticleId(candidate) === body.articleId);
  const workedCheck = body.sectionId === PIPE_FLOW_SECTION_ID && body.blockId === PIPE_FLOW_CHECK_ID;
  const inspectionCheck = body.sectionId === PIPE_INSPECTION_SECTION_ID && body.blockId === PIPE_INSPECTION_CHECK_ID;
  const check = inspection && inspectionCheck
    ? pipeInspectionCheck(inspection)
    : (body.articleId === PIPE_FLOW_ARTICLE_ID || inspection) && workedCheck ? PIPE_FLOW_CHECK : null;
  if (!check) return new Response(null, { status: 404 });
  if (action === "reveal") {
    return Response.json({ answer: formativeAnswerForReveal(check), explanation: check.explanation });
  }
  if (action !== "evaluate") return new Response(null, { status: 404 });
  const response = formativeLearnerResponseSchema.safeParse(body.response);
  if (!response.success || response.data.kind !== "choice") return new Response(null, { status: 422 });
  return Response.json({
    ok: true,
    result: { ...evaluateChoiceResponse(response.data, check.options ?? []), canRetry: true, revealAllowed: true },
  });
}
