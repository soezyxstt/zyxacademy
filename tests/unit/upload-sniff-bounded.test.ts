import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import * as boundedMultipart from "@/lib/bounded-multipart";
import * as blogPolicy from "@/lib/blog/upload-policy";
import * as batchUpload from "@/lib/course-batch-upload";
import * as fileTypes from "@/lib/forms/file-types";
import * as formPresentation from "@/lib/forms/presentation";
import * as mediaModule from "@/lib/media";
import { matchesScheduleFile } from "@/lib/native/schedule/resource-file";
import * as scheduleResources from "@/packages/native-parity/schedule/resources";
import * as tryoutPolicy from "@/packages/academic/tryout-grade-attachment";
import { scheduleUploadMime } from "@/lib/schedule/attachment-upload";
import * as storageKeys from "@/lib/storage/keys";
import * as videoPolicy from "@/lib/video/upload-policy";

const origin = "https://zyx.example";
const require = createRequire(import.meta.url);
const { transformSync } = require(process.env.UI_TEST_ESBUILD ?? "esbuild");

function loadRoute(path: string, modules: Record<string, unknown>) {
  const target = { exports: {} as Record<string, never> };
  runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
    module: target, exports: target.exports,
    require: (name: string) => modules[name] ?? require(name),
    File, FormData, Headers, Request, Response, Buffer, TextEncoder, TextDecoder,
    crypto, console, URL,
  });
  return target.exports;
}

const encode = (value: string) => new TextEncoder().encode(value);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.byteLength; }
  return out;
};
const pdfBytes = encode("%PDF-1.7\n% bounded test pdf\n");
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const jpegBytes = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1]);
const mp4Bytes = concat(new Uint8Array([0, 0, 0, 24]), encode("ftypisom"), encode("free"));

function multipartRequest(path: string, fields: Record<string, string | File>) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  return new Request(`${origin}${path}`, { method: "POST", body });
}

function forgedOversizeRequest(path: string, bound: number) {
  return new Request(`${origin}${path}`, {
    method: "POST",
    headers: { "content-length": String(bound + 1), "content-type": "multipart/form-data; boundary=x" },
    body: Buffer.alloc(16),
  });
}

type UploadCall = { name: string; mime: string; key?: string };
function captureStorage(extra: Record<string, unknown> = {}) {
  const uploads: UploadCall[] = [];
  return {
    uploads,
    storage: {
      upload: async (file: File, leaf: string, mime: string, options?: { key?: string }) => {
        uploads.push({ name: file.name, mime, key: options?.key });
        return { key: options?.key ?? leaf, url: `https://storage.example/${options?.key ?? leaf}`, size: file.size };
      },
      getUrl: (key: string) => `https://storage.example/${key}`,
      delete: async () => undefined,
      exists: async () => false,
      getSignedUrl: async () => "https://signed.example/upload",
      ...extra,
    },
  };
}

const nextServer = { next: { NextResponse: Response, NextRequest: Request } };
const sessionAdmin = { user: { id: "admin-1", role: "admin" }, session: { id: "session-1" } };
const sessionStudent = { user: { id: "student-1", role: "student" }, session: { id: "session-1" } };

test("video upload bounds the multipart body and sniffs the video header", async () => {
  const { uploads, storage } = captureStorage();
  const post = loadRoute("app/api/videos/upload/route.ts", {
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionAdmin } } },
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
    "@/lib/auth/tutor-access": { requireTutorCourseAccess: async () => undefined },
    "@/lib/admin/course-identity": { resolveCourseIdentity: async () => ({ slug: "mk-slug" }) },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/video/upload-policy": videoPolicy,
  }).POST as (req: Request) => Promise<Response>;

  const fake = await post(multipartRequest("/api/videos/upload", {
    file: new File([encode("not a video")], "lecture.mp4", { type: "video/mp4" }),
    courseId: "course-1", fileType: "video",
  }));
  expect(fake.status).toBe(400);
  expect((await fake.json()).error).toBe("Tipe MIME berkas tidak didukung atau tidak sesuai");
  expect(uploads).toHaveLength(0);

  const valid = await post(multipartRequest("/api/videos/upload", {
    file: new File([mp4Bytes], "lecture.mp4", { type: "video/mp4" }),
    courseId: "course-1", fileType: "video",
  }));
  expect(valid.status).toBe(200);
  expect(uploads).toEqual([expect.objectContaining({ name: "lecture.mp4", mime: "video/mp4" })]);

  const oversize = await post(forgedOversizeRequest("/api/videos/upload", videoPolicy.MAX_VIDEO_SIZE_BYTES + 64 * 1024));
  expect(oversize.status).toBe(413);
  expect((await oversize.json()).error).toBe("Ukuran berkas video melebihi batas 100 MB");
  expect(uploads).toHaveLength(1);
});

test("blog web upload bounds the body and sniffs images like the native branch", async () => {
  const { uploads, storage } = captureStorage();
  const post = loadRoute("app/api/blog/upload/route.ts", {
    "next/server": nextServer.next,
    "drizzle-orm": { and: () => () => true, eq: () => () => true, gt: () => () => true },
    "@/db": { db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) } },
    "@/db/schema": { session: { id: "id", userId: "userId", expiresAt: "expiresAt" } },
    "@/lib/auth/admin-guards": { assertTutorOrAdmin: async () => undefined },
    "@/lib/auth/authorization": { getPeranCodes: async () => [], hasPeranFromCodes: () => false },
    "@/lib/auth/native-operations-admin": { getNativeOperationsAdmin: async () => ({ ok: true, user: { id: "admin-1" } }) },
    "@/lib/auth-session": { getAuthSession: async () => null },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/blog/upload-policy": blogPolicy,
    "@/lib/blog/service": { getBlogArticle: async () => undefined, BlogServiceError: class extends Error { code = ""; } },
    "@/lib/forms/file-types": fileTypes,
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
    "@/lib/video/upload-policy": videoPolicy,
  }).POST as (req: Request) => Promise<Response>;

  const fake = await post(multipartRequest("/api/blog/upload", {
    file: new File([encode("hello")], "pic.png", { type: "image/png" }),
  }));
  expect(fake.status).toBe(400);
  expect((await fake.json()).error).toContain("Invalid file type");
  expect(uploads).toHaveLength(0);

  const valid = await post(multipartRequest("/api/blog/upload", {
    file: new File([pngBytes], "pic.png", { type: "image/png" }),
  }));
  expect(valid.status).toBe(200);
  expect(uploads).toHaveLength(1);

  const oversize = await post(forgedOversizeRequest("/api/blog/upload", blogPolicy.blogUploadMaxBytes + 64 * 1024));
  expect(oversize.status).toBe(400);
  expect((await oversize.json()).error).toBe("File size exceeds the 20MB limit.");
});

test("admin pdf upload bounds the body and requires the PDF header", async () => {
  const { uploads, storage } = captureStorage();
  const post = loadRoute("app/api/admin/upload-pdf/route.ts", {
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionAdmin } } },
    "@/lib/auth/authorization": { hasPeran: async () => true },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
  }).POST as (req: Request) => Promise<Response>;

  const fake = await post(multipartRequest("/api/admin/upload-pdf", {
    file: new File([encode("hello")], "doc.pdf", { type: "application/pdf" }),
  }));
  expect(fake.status).toBe(400);
  expect((await fake.json()).error).toBe("Only PDF files are accepted");
  expect(uploads).toHaveLength(0);

  const valid = await post(multipartRequest("/api/admin/upload-pdf", {
    file: new File([pdfBytes], "doc.pdf", { type: "application/pdf" }),
  }));
  expect(valid.status).toBe(201);
  expect(uploads).toEqual([expect.objectContaining({ mime: "application/pdf" })]);

  const oversize = await post(forgedOversizeRequest("/api/admin/upload-pdf", 50 * 1024 * 1024 + 64 * 1024));
  expect(oversize.status).toBe(413);
  expect((await oversize.json()).error).toBe("File size exceeds 50 MB limit");
});

test("custom form image upload bounds the body and keeps its sniffed mime", async () => {
  const { uploads, storage } = captureStorage();
  const post = loadRoute("app/api/admin/custom-forms/image/route.ts", {
    "next/server": nextServer.next,
    "@/lib/auth": { auth: { api: { getSession: async () => sessionAdmin } } },
    "@/lib/auth-site-url": { resolveAuthBaseUrl: () => new URL(origin) },
    "@/lib/auth/authorization": { hasPeran: async () => true },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/forms/file-types": fileTypes,
    "@/lib/forms/presentation": formPresentation,
    "@/lib/forms/attachment": { isFormResponseAttachmentFolder: () => false },
    "@/lib/forms/storage-utils": {
      buildFormStorageKey: () => "forms/demo/question-1/pic.png",
      slugifyFormTitle: () => "demo",
    },
    "@/lib/storage": { storage },
  }).POST as (req: Request) => Promise<Response>;

  const valid = await post(multipartRequest("/api/admin/custom-forms/image", {
    file: new File([pngBytes], "pic.png", { type: "image/png" }),
    formTitle: "Demo", questionNumber: "1",
  }));
  expect(valid.status).toBe(200);
  expect(uploads).toEqual([expect.objectContaining({ mime: "image/png" })]);

  const oversize = await post(forgedOversizeRequest(
    "/api/admin/custom-forms/image",
    formPresentation.PUBLIC_FORM_MAX_FILE_SIZE_MB * 1024 * 1024 + 64 * 1024,
  ));
  expect(oversize.status).toBe(400);
  expect((await oversize.json()).error).toBe(`Maksimal ${formPresentation.PUBLIC_FORM_MAX_FILE_SIZE_MB} MB per berkas.`);

  const invalid = await post(new Request(`${origin}/api/admin/custom-forms/image`, {
    method: "POST", headers: { "content-type": "text/plain" }, body: "junk",
  }));
  expect(invalid.status).toBe(400);
  expect((await invalid.json()).error).toBe("Pilih gambar yang akan diunggah.");
});

test("schedule upload sniffs file bytes with the native schedule checker", async () => {
  const calls: string[] = [];
  const booking = { groupId: "group-1", slot: { tutorId: "tutor-1" } };
  const post = loadRoute("app/api/upload/route.ts", {
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionStudent } } },
    "@/db": { db: {} },
    "@/db/relational": {
      relational: () => ({
        query: {
          bookings: { findFirst: async () => booking },
          groupMembers: { findFirst: async () => ({ id: "member-1" }) },
        },
      }),
    },
    "@/db/schema": { bookings: { id: "id" }, groupMembers: { groupId: "groupId", userId: "userId" } },
    "drizzle-orm": { and: () => () => true, eq: () => () => true },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/native/schedule/resource-file": { matchesScheduleFile },
    "@/lib/storage/keys": storageKeys,
    "@/lib/schedule/attachment-upload": {
      scheduleUploadMime,
      uploadScheduleAttachment: async (input: { mime: string }) => {
        calls.push(input.mime);
        return { key: "schedules/booking-1/materials/pic.png", url: "https://storage.example/pic.png", size: 12, type: input.mime };
      },
    },
    "@/packages/native-parity/schedule/resources": scheduleResources,
  }).POST as (req: Request) => Promise<Response>;
  const folder = "schedules/booking-1/materials";

  const fake = await post(multipartRequest("/api/upload", {
    file: new File([encode("<svg/>")], "pic.png", { type: "image/png" }), folder,
  }));
  expect(fake.status).toBe(415);
  expect(calls).toHaveLength(0);

  const valid = await post(multipartRequest("/api/upload", {
    file: new File([pngBytes], "pic.png", { type: "image/png" }), folder,
  }));
  expect(valid.status).toBe(200);
  expect(calls).toEqual(["image/png"]);

  const oversize = await post(forgedOversizeRequest("/api/upload", scheduleResources.scheduleFilePolicy.maxBytes + 64 * 1024));
  expect(oversize.status).toBe(413);
});

test("quiz attachment upload bounds the body and sniffs against the extension mime", async () => {
  const { uploads, storage } = captureStorage();
  const templatesTable = { id: "id", courseId: "courseId" };
  const attemptsTable = {
    id: "id", studentId: "studentId", templateId: "templateId", status: "status",
    answersSnapshot: "answersSnapshot", questionsSnapshot: "questionsSnapshot",
  };
  const attempt = {
    id: "attempt-1", templateId: "tpl-1", status: "in_progress",
    questionsSnapshot: {}, answersSnapshot: {},
  };
  const post = loadRoute("app/api/quiz/attachments/route.ts", {
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionStudent } } },
    "@/db": {
      db: {
        select: () => ({
          from: (table: unknown) => ({
            where: () => ({ limit: async () => (table === templatesTable ? [{ id: "tpl-1", courseId: "course-1" }] : [attempt]) }),
          }),
        }),
        update: () => ({ set: () => ({ where: () => ({ returning: async () => [{ id: "attempt-1" }] }) }) }),
      },
    },
    "@/db/schema": { quizTemplates: templatesTable, studentQuizAttempts: attemptsTable },
    "drizzle-orm": { and: () => () => true, eq: () => () => true, sql: () => () => true },
    "@/lib/student/course-access": { resolveCourseAccess: async () => ({ hasCourseAccess: true }) },
    "@/lib/quiz/student-access": { canAccessStudentQuizTemplate: () => true },
    "@/lib/quiz/question-scope": { canAccessQuizSnapshot: async () => true },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/forms/file-types": fileTypes,
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
  }).POST as (req: Request) => Promise<Response>;

  const fake = await post(multipartRequest("/api/quiz/attachments", {
    file: new File([encode("hello")], "essay.pdf", { type: "application/pdf" }), attemptId: "attempt-1",
  }));
  expect(fake.status).toBe(415);
  expect((await fake.json()).error).toBe("Tipe berkas tidak cocok dengan format yang diizinkan.");
  expect(uploads).toHaveLength(0);

  const valid = await post(multipartRequest("/api/quiz/attachments", {
    file: new File([pdfBytes], "essay.pdf", { type: "application/pdf" }), attemptId: "attempt-1",
  }));
  expect(valid.status).toBe(200);
  expect(uploads).toEqual([expect.objectContaining({ mime: "application/pdf" })]);

  const oversize = await post(forgedOversizeRequest("/api/quiz/attachments", 4 * 1024 * 1024 + 64 * 1024));
  expect(oversize.status).toBe(413);
  expect((await oversize.json()).error).toBe("Ukuran berkas melebihi batas 4MB.");
});

test("exam attachment upload bounds the body and sniffs against the extension mime", async () => {
  const { uploads, storage } = captureStorage();
  const examsTable = { id: "id" };
  const post = loadRoute("app/api/exams/attachments/route.ts", {
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionStudent } } },
    "@/db": {
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "exam-1", type: "tryout", status: "published", courseId: "course-1" }],
            }),
          }),
        }),
      },
    },
    "@/db/schema": { exams: examsTable, questions: { id: "id", examId: "examId", type: "type", content: "content" } },
    "drizzle-orm": { and: () => () => true, eq: () => () => true },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/forms/file-types": fileTypes,
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
    "@/lib/student/course-access": { resolveCourseAccess: async () => ({ hasFullContentAccess: true }) },
    "@/packages/academic/tryout-grade-attachment": tryoutPolicy,
    "@/lib/student/tryout-attachment-receipt": { signTryoutAttachment: () => "receipt" },
    "@/lib/student/web-tryout-attachments": {
      formatTryoutAttachmentSize: (size: number) => `${(size / (1024 * 1024)).toFixed(2)} MB`,
      WEB_TRYOUT_ATTACHMENT_SCOPE: "web",
    },
  }).POST as (req: Request) => Promise<Response>;

  const fake = await post(multipartRequest("/api/exams/attachments", {
    file: new File([encode("hello")], "photo.png", { type: "image/png" }), examId: "exam-1",
  }));
  expect(fake.status).toBe(415);
  expect((await fake.json()).error).toBe("Tipe berkas tidak cocok dengan format yang diizinkan.");
  expect(uploads).toHaveLength(0);

  const valid = await post(multipartRequest("/api/exams/attachments", {
    file: new File([pngBytes], "photo.png", { type: "image/png" }), examId: "exam-1",
  }));
  expect(valid.status).toBe(200);
  expect(uploads).toHaveLength(1);

  const oversize = await post(forgedOversizeRequest("/api/exams/attachments", tryoutPolicy.tryoutGradeAttachmentPolicy.maxBytes + 64 * 1024));
  expect(oversize.status).toBe(413);
  expect((await oversize.json()).error).toBe("Ukuran berkas melebihi batas 10MB.");
});

test("media routes bound multipart bodies at the existing media limit", async () => {
  const calls: string[] = [];
  const common = {
    "next/server": nextServer.next,
    "@/lib/auth/admin-guards": { assertAdmin: async () => undefined },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/storage/keys": storageKeys,
    "@/lib/media": mediaModule,
  };
  const { storage } = captureStorage();
  const postMedia = loadRoute("app/api/admin/media/route.ts", {
    ...common,
    "@/lib/storage": { storage },
    "@/lib/storage/media-library-files": {
      uploadMediaLibraryFile: async (file: File) => {
        calls.push(file.name);
        return { key: "media/pic.png", url: "https://storage.example/media/pic.png", size: file.size, folderPath: "" };
      },
    },
  }).POST as (req: Request) => Promise<Response>;

  const valid = await postMedia(multipartRequest("/api/admin/media", {
    action: "upload", folderPath: "", file: new File([pngBytes], "pic.png", { type: "image/png" }),
  }));
  expect(valid.status).toBe(200);
  expect(calls).toEqual(["pic.png"]);

  const oversize = await postMedia(forgedOversizeRequest("/api/admin/media", mediaModule.MEDIA_MAX_UPLOAD_BYTES + 64 * 1024));
  expect(oversize.status).toBe(400);
  expect((await oversize.json()).error).toBe("Ukuran file melebihi batas 200MB");
  expect(calls).toHaveLength(1);

  const replaced: string[] = [];
  const postOps = loadRoute("app/api/admin/media/ops/route.ts", {
    ...common,
    "@/lib/storage": { storage: { ...storage, list: async () => [], copy: async () => ({}), exists: async () => false } },
    "@/lib/storage/media-library-files": {
      replaceMediaLibraryFile: async (_file: File, key: string) => { replaced.push(key); return { key }; },
    },
  }).POST as (req: Request) => Promise<Response>;

  const replacedOk = await postOps(multipartRequest("/api/admin/media/ops", {
    action: "replace", key: "media/pic.png", file: new File([pngBytes], "pic.png", { type: "image/png" }),
  }));
  expect(replacedOk.status).toBe(200);
  expect(replaced).toEqual(["media/pic.png"]);

  const opsOversize = await postOps(forgedOversizeRequest("/api/admin/media/ops", mediaModule.MEDIA_MAX_UPLOAD_BYTES + 64 * 1024));
  expect(opsOversize.status).toBe(400);
  expect((await opsOversize.json()).error).toBe("Ukuran file melebihi batas 200MB");

  const invalid = await postOps(new Request(`${origin}/api/admin/media/ops`, {
    method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: "junk",
  }));
  expect(invalid.status).toBe(400);
  expect((await invalid.json()).error).toBe("Aksi tidak dikenali");
});

test("media library derives the stored type from sniffed bytes where a helper exists", async () => {
  const { uploads, storage } = captureStorage();
  const lib = loadRoute("lib/storage/media-library-files.ts", {
    "server-only": {},
    "@/lib/forms/file-types": fileTypes,
    "@/lib/storage": { storage },
    "@/lib/storage/keys": storageKeys,
    "@/lib/video/upload-policy": videoPolicy,
  });
  const upload = lib.uploadMediaLibraryFile as (file: File, folder: string | null) => Promise<unknown>;
  const replace = lib.replaceMediaLibraryFile as (file: File, key: string) => Promise<unknown>;

  await upload(new File([jpegBytes], "photo.jpg", { type: "image/png" }), "");
  expect(uploads.at(-1)?.mime).toBe("image/jpeg");

  await upload(new File([pngBytes], "photo", { type: "" }), "");
  expect(uploads.at(-1)?.mime).toBe("image/png");

  await upload(new File([encode("hello")], "notes.txt", { type: "text/plain" }), "");
  expect(uploads.at(-1)?.mime).toContain("text/plain");

  await replace(new File([pdfBytes], "doc.pdf", { type: "application/octet-stream" }), "media/doc.pdf");
  expect(uploads.at(-1)?.mime).toBe("application/pdf");
});

test("batch presign binds a provided per file size as contentLength and rejects oversize", async () => {
  const calls: Array<{ key: string; op: string; mime?: string; options?: { contentLength?: number } }> = [];
  const post = loadRoute("app/api/admin/course-materials/batch/presign/route.ts", {
    "@/lib/native/academic/intake-scope": { isNativeIntake: () => false },
    "next/server": nextServer.next,
    "next/headers": { headers: async () => new Headers() },
    "@/lib/auth": { auth: { api: { getSession: async () => sessionAdmin } } },
    "@/lib/auth/authorization": { hasPeran: async () => true },
    "@/lib/course-batch-upload": batchUpload,
    "@/lib/storage": {
      storage: {
        getSignedUrl: async (key: string, op: string, mime?: string, _ttl?: number, options?: { contentLength?: number }) => {
          calls.push({ key, op, mime, options });
          return "https://signed.example/upload";
        },
        getUrl: (key: string) => `https://storage.example/${key}`,
      },
    },
    "@/lib/storage/keys": storageKeys,
  }).POST as (req: Request) => Promise<Response>;
  const call = (files: unknown[]) => post(new Request(`${origin}/api/admin/course-materials/batch/presign`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ courseId: "mk-1", files }),
  }));

  const bound = await call([{ id: "f1", filename: "doc.pdf", size: 12345 }]);
  expect(bound.status).toBe(201);
  expect(calls).toEqual([expect.objectContaining({ op: "put", mime: "application/pdf", options: { contentLength: 12345 } })]);

  const legacy = await call([{ id: "f2", filename: "legacy.pdf" }]);
  expect(legacy.status).toBe(201);
  expect(calls.at(-1)?.options).toBeUndefined();

  const oversize = await call([{ id: "f3", filename: "big.pdf", size: batchUpload.BATCH_MAX_FILE_BYTES + 1 }]);
  expect(oversize.status).toBe(400);
  expect(calls).toHaveLength(2);
});

test("batch commit verifies size, PDF bytes and checksum before publishing rows", async () => {
  const checksum = createHash("sha256").update(pdfBytes).digest("hex");
  const item = {
    id: "item-1", action: "create", key: "courses/mk-1/materials/doc.pdf", title: "Doc",
    type: "materi", checksum, size: pdfBytes.byteLength, chapterIds: ["ch-1"],
  };
  async function fixture(overrides: {
    inspected?: { size: number } | null;
    bytes?: Uint8Array;
  }) {
    const inserted: unknown[] = [];
    let transactions = 0;
    const post = loadRoute("app/api/admin/course-materials/batch/commit/route.ts", {
      "@/lib/native/academic/intake-scope": { isNativeIntake: () => false },
      "next/server": nextServer.next,
      "drizzle-orm": { and: () => () => true, eq: () => () => true, inArray: () => () => true },
      "next/cache": { revalidatePath: () => undefined },
      "@/lib/offline/server-events": { recordOfflineChange: async () => undefined },
      "@/db": {
        db: {
          transaction: async (callback: (tx: unknown) => Promise<void>) => {
            transactions += 1;
            await callback({
              insert: () => ({ values: async (value: unknown) => { inserted.push(value); } }),
              update: () => ({ set: () => ({ where: async () => undefined }) }),
            });
          },
        },
      },
      "@/db/schema": { courseMaterials: { id: "id", courseId: "courseId", fileUrl: "fileUrl" } },
      "@/lib/auth": { auth: { api: { getSession: async () => sessionAdmin } } },
      "@/lib/auth/authorization": { hasPeran: async () => true },
      "next/headers": { headers: async () => new Headers() },
      "@/lib/course-batch-upload": batchUpload,
      "@/lib/thumbnail": { enqueuePdfThumbnail: async () => undefined },
      "@/lib/course-materials": { isValidSubcategory: () => true, normalizeLevel1Category: (value: string) => value },
      "@/lib/storage/keys": storageKeys,
      "@/lib/storage": {
        storage: {
          inspectUploadedObject: async () => ("inspected" in overrides ? overrides.inspected : { size: pdfBytes.byteLength }),
          download: async () => overrides.bytes ?? pdfBytes,
          delete: async () => undefined,
          getUrl: (key: string) => `https://storage.example/${key}`,
        },
      },
    }).POST as (req: Request) => Promise<Response>;
    const call = (bodyItem: unknown) => post(new Request(`${origin}/api/admin/course-materials/batch/commit`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ courseId: "mk-1", items: [bodyItem] }),
    }));
    return { call, inserted, transactions: () => transactions };
  }

  const sizeMismatch = await fixture({ inspected: { size: pdfBytes.byteLength + 1 } });
  const sizeRes = await sizeMismatch.call(item);
  expect(sizeRes.status).toBe(400);
  expect((await sizeRes.json()).error).toContain("Ukuran berkas tidak sesuai");
  expect(sizeMismatch.transactions()).toBe(0);

  const missing = await fixture({ inspected: null });
  const missingRes = await missing.call(item);
  expect(missingRes.status).toBe(400);
  expect(missing.transactions()).toBe(0);

  const notPdf = await fixture({ bytes: encode("x".repeat(pdfBytes.byteLength)) });
  const notPdfRes = await notPdf.call(item);
  expect(notPdfRes.status).toBe(400);
  expect((await notPdfRes.json()).error).toContain("bukan PDF");
  expect(notPdf.transactions()).toBe(0);

  const badChecksum = await fixture({});
  const checksumRes = await badChecksum.call({ ...item, checksum: "0".repeat(64) });
  expect(checksumRes.status).toBe(400);
  expect(badChecksum.transactions()).toBe(0);

  const ok = await fixture({});
  const okRes = await ok.call(item);
  expect(okRes.status).toBe(201);
  expect(await okRes.json()).toEqual({ created: 1, updated: 0 });
  expect(ok.inserted).toHaveLength(1);
  expect(ok.transactions()).toBe(1);

  const oversize = await fixture({});
  const oversizeRes = await oversize.call({ ...item, size: batchUpload.BATCH_MAX_FILE_BYTES + 1 });
  expect(oversizeRes.status).toBe(400);
  expect(oversize.transactions()).toBe(0);
});

test("storage proxy sends nosniff and sandbox headers on matched responses only through the shared header builder", () => {
  const source = readFileSync("app/api/storage/file/[...key]/route.ts", "utf8");
  expect(source).toContain(
    "isScopedFile || isFormFile || diktatAuthorization.matched || quizAuthorization.matched || videoAuthorization.matched",
  );
  const headerBlock = source.slice(source.indexOf("function buildStorageResponseHeaders"));
  expect(headerBlock).toContain('headers.set("Content-Security-Policy", "sandbox")');
  expect(headerBlock).toContain('headers.set("X-Content-Type-Options", "nosniff")');
  expect(headerBlock).toContain('headers.set("Cache-Control", "private, no-store")');
});
