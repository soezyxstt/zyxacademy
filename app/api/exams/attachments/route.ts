import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { exams, questions } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { readBoundedMultipart } from "@/lib/bounded-multipart";
import { detectFormFileMime } from "@/lib/forms/file-types";
import { storage } from "@/lib/storage";
import { buildExamAttachmentKey, INVALID_OBJECT_KEY } from "@/lib/storage/keys";
import { resolveCourseAccess } from "@/lib/student/course-access";
import { tryoutGradeAttachmentPolicy } from "@/packages/academic/tryout-grade-attachment";

import { signTryoutAttachment } from "@/lib/student/tryout-attachment-receipt";
import { formatTryoutAttachmentSize, WEB_TRYOUT_ATTACHMENT_SCOPE } from "@/lib/student/web-tryout-attachments";

const MAX_SIZE_BYTES = tryoutGradeAttachmentPolicy.maxBytes;

const ALLOWED_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx === -1 ? "" : filename.slice(idx).toLowerCase();
}

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = session.user;

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_SIZE_BYTES + 64 * 1024) {
    return NextResponse.json(
      { error: "Ukuran berkas melebihi batas 10MB." },
      { status: 413 }
    );
  }

  const parsed = await readBoundedMultipart(req, MAX_SIZE_BYTES + 64 * 1024);
  if (parsed.status === "size") {
    return NextResponse.json(
      { error: "Ukuran berkas melebihi batas 10MB." },
      { status: 413 }
    );
  }
  if (parsed.status !== "parsed") {
    return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
  }
  const formData = parsed.form;

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Berkas tidak ditemukan." }, { status: 400 });
  }

  const examIdRaw = formData.get("examId");
  const examId = typeof examIdRaw === "string" ? examIdRaw.trim() : "";
  if (!examId) {
    return NextResponse.json({ error: "examId wajib diisi." }, { status: 400 });
  }

  const [examRecord] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
  if (!examRecord || examRecord.type !== "tryout" || examRecord.status !== "published") {
    return NextResponse.json({ error: "Tryout tidak tersedia." }, { status: 404 });
  }

  const access = await resolveCourseAccess({ courseId: examRecord.courseId, userId: user.id });
  if (!access.hasFullContentAccess) return NextResponse.json({ error: "Anda tidak berwenang mengunggah berkas untuk tryout ini." }, { status: 403 });

  const questionIdRaw = formData.get("questionId");
  const questionId = typeof questionIdRaw === "string" ? questionIdRaw.trim() : "";
  let allowsPdf = true;
  // Old clients can still finish a draft. All current clients supply a
  // question and get a question-bound receipt for a new attachment.
  if (questionId) {
    if (questionId.length > 256) return NextResponse.json({ error: "Soal tidak valid." }, { status: 400 });
    const [question] = await db.select({ type: questions.type, content: questions.content }).from(questions)
      .where(and(eq(questions.examId, examId), eq(questions.id, questionId))).limit(1);
    const content = (typeof question?.content === "string" ? JSON.parse(question.content) : question?.content) as { acceptsFile?: boolean; acceptsImage?: boolean } | undefined;
    if (!question || (question.type !== "essay" && question.type !== "short_answer") || (!content?.acceptsFile && !content?.acceptsImage)) {
      return NextResponse.json({ error: "Soal ini tidak menerima lampiran." }, { status: 403 });
    }
    allowsPdf = content.acceptsFile === true;
  }
  if (!file.name || file.name.length > 512 || /[\x00-\x1f\x7f]/.test(file.name) || file.size < 1) {
    return NextResponse.json({ error: "Berkas tidak valid." }, { status: 400 });
  }
  const ext = getExtension(file.name);
  const expectedMime = ALLOWED_TYPES[ext];
  if (!expectedMime || (!allowsPdf && expectedMime === "application/pdf")) {
    return NextResponse.json(
      { error: "Format berkas tidak didukung. Gunakan PDF, PNG, JPG, atau WebP." },
      { status: 415 }
    );
  }

  const normalizedMime = (file.type || "").toLowerCase();
  if (
    normalizedMime &&
    normalizedMime !== expectedMime &&
    !(normalizedMime === "image/jpg" && expectedMime === "image/jpeg")
  ) {
    return NextResponse.json(
      { error: "Tipe berkas tidak cocok dengan format yang diizinkan." },
      { status: 415 }
    );
  }

  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Ukuran berkas melebihi batas 10MB." },
      { status: 413 }
    );
  }

  if (await detectFormFileMime(file, [expectedMime]) !== expectedMime) {
    return NextResponse.json(
      { error: "Tipe berkas tidak cocok dengan format yang diizinkan." },
      { status: 415 }
    );
  }

  const key = buildExamAttachmentKey({ examId, filename: file.name });

  try {
    const result = await storage.upload(file, file.name, expectedMime, {
      key,
      metadata: {
        uploadedBy: user.id,
        domain: "exam-essay-attachment",
        ...(questionId ? { questionId } : {}),
      },
    });

    const fileSize = formatTryoutAttachmentSize(result.size);
    const receipt = questionId ? signTryoutAttachment({
      userId: user.id, examId, questionId, requestId: WEB_TRYOUT_ATTACHMENT_SCOPE,
      fileKey: result.key, fileName: file.name, fileSize,
    }) : undefined;
    return NextResponse.json({
      success: true,
      key: result.key,
      fileName: file.name,
      fileSize,
      ...(receipt ? { receipt } : {}),
      size: result.size,
      type: expectedMime,
    });
  } catch (err: any) {
    if (err?.message === INVALID_OBJECT_KEY) {
      return NextResponse.json({ error: "Kunci objek tidak aman." }, { status: 400 });
    }
    console.error("Exam attachment upload error:", err);
    return NextResponse.json(
      { error: err?.message || "Gagal mengunggah berkas." },
      { status: 500 }
    );
  }
}
