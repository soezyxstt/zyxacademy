import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { customForms, customFormResponses } from "@/db/schema";
import { eq, or, isNull, and } from "drizzle-orm";
import { findFullFormEntry, findShortFormEntry } from "@/lib/forms/short-entry";
import { describeFormClosure, expectsFormWriteSession, formWriteSessionError, getFormClosure, getFormClosedReason, getFormRespondentError, matchesFormWriteSession } from "@/lib/forms/response-policy";
import { getAppLocale } from "@/lib/i18n/server";
import { normalizeLocale } from "@/lib/i18n/locale";
import { presentPublicForm } from "@/lib/forms/translations";
import { readBoundedJson } from "@/lib/bounded-json";
import { FORM_SUBMISSION_MAX_BYTES, validateSubmittedFormAnswers } from "@/lib/forms/validation";
import { protectedFormAttachmentKey } from "@/lib/forms/attachment";
import { formResponseAttachmentFolder } from "@/lib/forms/response-attachment-key";
import { slugifyFormTitle } from "@/lib/storage/keys";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ idOrSlug: string }> }
) {
  try {
    const { idOrSlug } = await params;
    const query = new URL(req.url).searchParams;
    const short = query.get("entry") === "short";
    const entry = short ? await findShortFormEntry(idOrSlug) : null;
    if (entry?.kind === "meeting") {
      return NextResponse.json({ success: true, destination: "meeting", meetingUri: entry.meetingUri });
    }
    const row = short ? entry?.form : await findFullFormEntry(idOrSlug);

    if (!row) {
      return NextResponse.json({ error: "Formulir tidak ditemukan atau telah dihapus." }, { status: 404 });
    }

    const locale = normalizeLocale(query.get("locale")) ?? await getAppLocale();
    const form = presentPublicForm(row, locale);
    const closure = getFormClosure(form.settings || {});
    if (closure) {
      return NextResponse.json({ success: false, form, isClosed: true, closure, closedReason: describeFormClosure(closure) });
    }

    return NextResponse.json({ success: true, form, isClosed: false });
  } catch (error: any) {
    console.error("[api/forms] Gagal mengambil data formulir:", error);
    return NextResponse.json({ error: "Gagal mengambil data formulir." }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ idOrSlug: string }> }
) {
  try {
    const { idOrSlug } = await params;
    const exactId = new URL(req.url).searchParams.get("target") === "id";
    const expectedSession = expectsFormWriteSession(req);
    const session = await auth.api.getSession({
      headers: req.headers,
      ...(expectedSession && { query: { disableCookieCache: true, disableRefresh: true } }),
    });
    if (expectedSession && !matchesFormWriteSession(req.headers, session)) {
      return NextResponse.json({ error: formWriteSessionError }, { status: 401 });
    }

    const [form] = await db
      .select({
        id: customForms.id,
        slug: customForms.slug,
        title: customForms.title,
        questions: customForms.questions,
        settings: customForms.settings,
        deletedAt: customForms.deletedAt,
      })
      .from(customForms)
      .where(
        and(
          isNull(customForms.deletedAt),
          exactId ? eq(customForms.id, idOrSlug) : or(eq(customForms.id, idOrSlug), eq(customForms.slug, idOrSlug.toLowerCase()))
        )
      )
      .limit(1);

    if (!form) {
      return NextResponse.json({ error: "Formulir tidak ditemukan." }, { status: 404 });
    }

    const settings = form.settings || {};
    const closedReason = getFormClosedReason(settings);
    if (closedReason) {
      return NextResponse.json({ error: closedReason }, { status: 403 });
    }

    const respondentError = getFormRespondentError(settings, session?.user);
    if (respondentError) {
      return NextResponse.json({ error: respondentError.message }, { status: respondentError.status });
    }

    // Check 1 Response Limit
    if (settings.limitToOneResponse && session?.user?.id) {
      const existingUserResponse = await db
        .select({ id: customFormResponses.id })
        .from(customFormResponses)
        .where(
          and(
            eq(customFormResponses.formId, form.id),
            eq(customFormResponses.responderUserId, session.user.id)
          )
        )
        .limit(1);

      if (existingUserResponse.length > 0) {
        return NextResponse.json(
          { error: "Anda sudah pernah mengisi formulir ini (Dibatasi 1 kali pengisian)." },
          { status: 403 }
        );
      }
    }

    const bounded = await readBoundedJson(req, FORM_SUBMISSION_MAX_BYTES);
    if (bounded.status === "size") {
      return NextResponse.json({ error: "Ukuran data melebihi batas." }, { status: 413 });
    }
    const body = (bounded.status === "parsed" && bounded.value && typeof bounded.value === "object" && !Array.isArray(bounded.value)
      ? bounded.value
      : {}) as Record<string, unknown>;
    const rawAnswers = body.answers ?? {};
    if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) {
      return NextResponse.json({ error: "Format jawaban tidak valid." }, { status: 400 });
    }
    const answers = rawAnswers as Record<string, unknown>;
    let responderEmail: string | null = null;
    if (settings.collectEmail === "verified") {
      responderEmail = session?.user.email ?? null;
    } else if (settings.collectEmail === "input") {
      const submittedEmail = typeof body.responderEmail === "string" ? body.responderEmail.trim() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submittedEmail)) {
        return NextResponse.json(
          { error: "Alamat email wajib diisi dengan format yang benar." },
          { status: 400 }
        );
      }
      responderEmail = submittedEmail;
    }

    // Validate required questions (SECTION items are not answerable questions)
    const questions = form.questions as any[];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q.type === "SECTION") continue;
      if (q.required) {
        const val = answers[i] ?? answers[q.title];
        if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
          return NextResponse.json(
            { error: `Pertanyaan "${q.title || `Soal #${i + 1}`}" wajib diisi.` },
            { status: 400 }
          );
        }
      }
    }

    for (let i = 0; i < questions.length; i++) {
      const question = questions[i];
      if (question.type === "SECTION" || !question.otherOption?.enabled) continue;
      const value = answers[i] ?? answers[question.title];
      if (value === "\uE000__other__" || (Array.isArray(value) && value.includes("\uE000__other__"))) {
        return NextResponse.json(
          { error: `Pilihan lainnya pada pertanyaan "${question.title || `Soal #${i + 1}`}" wajib dijelaskan.` },
          { status: 400 }
        );
      }
    }

    const validation = validateSubmittedFormAnswers(questions, answers, {
      isValidFileAnswer: (value, questionIndex) => {
        const values = Array.isArray(value) ? value : [value];
        return values.length > 0 && values.every((item) => protectedFormAttachmentKey(item, {
          origin: new URL(req.url).origin,
          legacyBase: process.env.R2_PUBLIC_URL,
          folders: [slugifyFormTitle(form.title), slugifyFormTitle(form.slug)],
          responseFolder: formResponseAttachmentFolder(form.id),
          questionIndex,
        }) !== null);
      },
    });
    if (!validation.valid) {
      const issue = validation.issues[0];
      const question = issue ? questions[issue.questionIndex] : null;
      const label = question?.title || `Soal #${(issue?.questionIndex ?? -1) + 1}`;
      return NextResponse.json(
        {
          error: issue?.code === "UNKNOWN_ANSWER"
            ? "Jawaban berisi pertanyaan yang tidak dikenal."
            : issue?.code === "REQUIRED"
              ? `Pertanyaan "${label}" wajib diisi.`
              : `Jawaban untuk pertanyaan "${label}" tidak valid.`,
        },
        { status: 400 }
      );
    }

    const responseId = crypto.randomUUID();
    const [submission] = await db
      .insert(customFormResponses)
      .values({
        id: responseId,
        formId: form.id,
        responderUserId: session?.user?.id || null,
        responderEmail,
        answers,
      })
      .returning();

    return NextResponse.json({
      success: true,
      submission,
      message: settings.customSuccessMessage || "Jawaban Anda telah berhasil disimpan.",
    });
  } catch (error: any) {
    console.error("[api/forms] Gagal menyimpan pengisian formulir:", error);
    return NextResponse.json({ error: "Gagal menyimpan pengisian formulir." }, { status: 500 });
  }
}
