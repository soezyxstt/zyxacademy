import { evaluateChoiceResponse, formativeLearnerResponseSchema } from "@/lib/materials/formative-evaluation";
import { formativeAnswerForReveal } from "@/lib/materials/formative-check-answer";
import {
  PIPE_FLOW_ARTICLE_ID, PIPE_FLOW_CHECK, PIPE_FLOW_CHECK_ID, PIPE_FLOW_SECTION_ID,
} from "@/tests/fixtures/engineering-3d-pipe-article";

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const { action } = await params;
  const body = await request.json().catch(() => null);
  if (body?.articleId !== PIPE_FLOW_ARTICLE_ID || body.articleVersion !== 1
    || body.sectionId !== PIPE_FLOW_SECTION_ID || body.blockId !== PIPE_FLOW_CHECK_ID) {
    return new Response(null, { status: 404 });
  }
  if (action === "reveal") {
    return Response.json({ answer: formativeAnswerForReveal(PIPE_FLOW_CHECK), explanation: PIPE_FLOW_CHECK.explanation });
  }
  if (action !== "evaluate") return new Response(null, { status: 404 });
  const response = formativeLearnerResponseSchema.safeParse(body.response);
  if (!response.success || response.data.kind !== "choice") return new Response(null, { status: 422 });
  return Response.json({
    ok: true,
    result: { ...evaluateChoiceResponse(response.data, PIPE_FLOW_CHECK.options ?? []), canRetry: true, revealAllowed: true },
  });
}
