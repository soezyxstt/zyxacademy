import { convertToModelMessages, createUIMessageStreamResponse, stepCountIs, streamText, type UIMessage, type UIMessageChunk } from "ai";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { loadInlineAssessmentReview } from "@/lib/student/assessment-read";
import { ZyxLanguageModel } from "@/lib/admin-ops-ai/zyx-language-model-adapter";
import {
  buildInlineExplanationSystemPrompt,
  createRenderHelperUiTool,
  deriveInlineUiFromMessages,
  inlineExplanationRequestSchema,
  inlineExplanationTurnIntent,
  RENDER_HELPER_UI_TOOL_NAME,
} from "@/lib/zyra/inline-explanation";
import { parseAssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { recordZyraOperationalEventSafe, zyraLatencyBucket } from "@/lib/zyra/ops/telemetry";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const startedAt = Date.now();
  let h: Headers;
  try {
    h = await headers();
  } catch {
    h = req.headers;
  }

  const session = await auth.api.getSession({ headers: h });
  if (!session?.user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  const parsed = inlineExplanationRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Payload penjelasan inline tidak valid.",
        issues: parsed.error.issues.slice(0, 5),
      },
      { status: 400 }
    );
  }

  const { messages, context } = parsed.data;

  try {
    const review = await loadInlineAssessmentReview({ ...context, userId });
    if (!review) {
      return Response.json({ error: "Pembahasan soal ini belum tersedia." }, { status: 403 });
    }

    const uiMessages = messages.map((msg, idx) => ({
      id: msg.id || `msg-${idx}`,
      role: msg.role,
      parts:
        Array.isArray(msg.parts) && msg.parts.length > 0
          ? msg.parts
          : msg.content
            ? [{ type: "text" as const, text: msg.content }]
            : [],
    })) as UIMessage[];

    const derivedUi = deriveInlineUiFromMessages(uiMessages);
    const intent = inlineExplanationTurnIntent(context, uiMessages);
    const systemPrompt = buildInlineExplanationSystemPrompt({ ...context, intent }, review, derivedUi.spec);

    const modelMessages = await convertToModelMessages(uiMessages, {
      ignoreIncompleteToolCalls: true,
    });

    const model = new ZyxLanguageModel({
      actorId: userId,
      feature: "zyra",
    });

    const wantsVisual = intent === "visualize";
    const copy = context.responseLocale === "en" ? {
      error: "Zyra could not finish this reply. Try again.",
      noVisual: "Zyra could not make a new visual. Try specifying the function, axis, or relationship you want to see.",
      observe: "Explore the visual and compare what changes as you adjust it.",
      noExplanation: "Zyra could not finish the explanation. Try asking about one specific step.",
    } : {
      error: "Zyra belum bisa menuntaskan jawaban. Coba lagi.",
      noVisual: "Zyra belum bisa membuat visual baru. Coba sebutkan fungsi, sumbu, atau hubungan yang ingin kamu lihat.",
      observe: "Amati hubungan pada visual dan bandingkan apa yang berubah saat kamu berinteraksi.",
      noExplanation: "Zyra belum bisa menyelesaikan penjelasan. Coba tanyakan satu langkah yang ingin kamu pahami.",
    };
    let visualAccepted = false;
    let visualSummary: string | undefined;

    const result = streamText({
      model,
      system: systemPrompt,
      messages: modelMessages,
      tools: {
        [RENDER_HELPER_UI_TOOL_NAME]: createRenderHelperUiTool(derivedUi.spec, wantsVisual ? {
          authoredSpec: parseAssessmentUiSpec(review.explanationSpec),
          onAccepted: (summary) => {
            visualSummary = summary;
            visualAccepted = true;
          },
        } : undefined),
      },
      prepareStep: wantsVisual
        ? ({ stepNumber }) => ({
            toolChoice: stepNumber === 0 ? { type: "tool", toolName: RENDER_HELPER_UI_TOOL_NAME }
              : visualAccepted || stepNumber === 2 ? "none" : "auto",
          })
        : undefined,
      stopWhen: stepCountIs(3),
      abortSignal: req.signal,
      maxRetries: 0,
    });

    const stream = result.toUIMessageStream({
      originalMessages: uiMessages,
      onError: () => copy.error,
    });
    let hasText = false;
    let interrupted = false;
    return createUIMessageStreamResponse({
      stream: stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, writer) {
          if (chunk.type === "text-delta" && chunk.delta.trim()) hasText = true;
          if (chunk.type === "error" || chunk.type === "abort") interrupted = true;
          if (chunk.type === "finish" && !interrupted && !req.signal.aborted) {
            if (wantsVisual) void recordZyraOperationalEventSafe({
              version: "zyra-ops-event-v1",
              eventType: "learner_outcome",
              actorRole: "murid",
              routeClass: "tutor_review",
              modelClass: "visual",
              resultCode: visualAccepted ? "VISUAL_GENERATED" : "VISUAL_UNAVAILABLE",
              latencyBucket: zyraLatencyBucket(Date.now() - startedAt),
              sizeBucket: "none",
              cacheResult: "bypass",
            });
            const fallback = wantsVisual && !visualAccepted
              ? copy.noVisual
              : hasText ? "" : visualSummary || (visualAccepted ? copy.observe : copy.noExplanation);
            if (fallback) {
              const id = crypto.randomUUID();
              writer.enqueue({ type: "text-start", id });
              writer.enqueue({ type: "text-delta", id, delta: hasText ? `\n\n${fallback}` : fallback });
              writer.enqueue({ type: "text-end", id });
            }
          }
          writer.enqueue(chunk);
        },
      })),
    });
  } catch (error) {
    console.error("[Zyra Inline Explanation Route Error]:", error);
    return Response.json(
      { error: "Terjadi kendala saat menyiapkan penjelasan Zyra." },
      { status: 500 }
    );
  }
}
