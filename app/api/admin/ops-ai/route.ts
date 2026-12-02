import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { hasPeran } from "@/lib/auth/authorization";
import { createOpsAiRuntimeResponse } from "@/lib/admin-ops-ai/runtime";
import { z } from "zod";
import { OPS_AI_POLICY_BOUNDS } from "@/lib/admin-ops-ai/contracts";
import { getOpsAiSystemText } from "@/lib/admin-ops-ai/localized-output";
import { LOCALES } from "@/lib/i18n/locale";
import { isSameOriginAdminRequest } from "@/lib/admin-ops-ai/request-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const responseLanguageSchema = z.enum(LOCALES);

const chatRequest = z.object({
  responseLanguage: responseLanguageSchema.optional(),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(OPS_AI_POLICY_BOUNDS.maxMessageCharLength),
  })).min(1).max(OPS_AI_POLICY_BOUNDS.maxMessagesHistory),
  context: z.object({
    currentPath: z.string().max(512).regex(/^\/admin(?:\/[\w%./-]*)?$/).optional(),
    mode: z.enum(["ask", "edit"]).default("edit"),
    queryParams: z.object({ tab: z.string().regex(/^[\w-]{1,80}$/).optional() }).optional(),
  }).default({ mode: "edit" }),
  chatId: z.string().regex(/^[\w-]{1,100}$/).optional(),
  grantIds: z.array(z.string().regex(/^prop-[a-f0-9-]{36}$/)).max(8).default([]),
  needsTitle: z.boolean().optional(),
});

export async function POST(req: Request) {
  let h: Headers;
  try {
    h = await headers();
  } catch {
    h = req.headers;
  }
  const session = await auth.api.getSession({ headers: h });
  if (!session?.user || !(await hasPeran(session.user.id, "admin"))) {
    return NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });
  }

  let t = getOpsAiSystemText();
  try {
    if (!isSameOriginAdminRequest(req, h)) {
      return NextResponse.json({ error: t("wrongOrigin"), code: "FORBIDDEN" }, { status: 403 });
    }
    const body: unknown = await req.json().catch(() => null);
    const requestedLanguage = body && typeof body === "object" && "responseLanguage" in body
      ? responseLanguageSchema.safeParse(body.responseLanguage).data
      : undefined;
    t = getOpsAiSystemText(requestedLanguage);
    const parsed = chatRequest.safeParse(body);
    if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") {
      return NextResponse.json({ error: t("invalidInput"), code: "INVALID_REQUEST" }, { status: 400 });
    }

    const { messages, context, chatId, grantIds, needsTitle, responseLanguage } = parsed.data;
    const effectiveChatId = chatId || randomUUID();
    const browserChat = session.session?.id
      ? { chatId: effectiveChatId, grantIds, actorId: session.user.id, sessionId: session.session.id }
      : undefined;
    return createOpsAiRuntimeResponse({
      messages,
      context: {
        currentPath: context.currentPath ?? "/admin",
        mode: context.mode,
        ...(context.queryParams?.tab ? { queryParams: { tab: context.queryParams.tab } } : {}),
      },
      chatId: effectiveChatId,
      needsTitle,
      responseLanguage,
      browserChat,
      ...(browserChat ? { maxToolSteps: 8, maxConsecutiveToolCalls: 8 } : {}),
      abortSignal: req.signal,
      toolContext: {
        actorId: session.user.id,
        callerRole: "admin",
      },
    });
  } catch {
    console.error("[OpsAi Chat] Unexpected request failure");
    return NextResponse.json(
      { error: t("requestFailure"), code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
