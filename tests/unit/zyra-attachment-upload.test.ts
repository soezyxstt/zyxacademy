import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import * as boundedMultipart from "@/lib/bounded-multipart";
import { daysFrom } from "@/lib/date-utils";
import * as zyraContracts from "@/lib/zyra/images/contracts";
import { buildZyraAttachmentKey } from "@/lib/storage/keys";

const origin = "https://zyx.example";
const require = createRequire(import.meta.url);
const { transformSync } = require(process.env.UI_TEST_ESBUILD ?? "esbuild");

function loadRoute(path: string, modules: Record<string, unknown>) {
  const target = { exports: {} as Record<string, never> };
  runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
    module: target, exports: target.exports, require: (name: string) => modules[name] ?? require(name), File, crypto, console, URL,
  });
  return target.exports;
}

type CreatedAttachmentInput = {
  studentId: string; courseId: string; sessionId: string; bytes: Uint8Array; declaredMimeType: string;
};

function routeFixture() {
  const created: CreatedAttachmentInput[] = [];
  class ZyraImageSanitizationError extends Error {
    constructor(public readonly code: string) { super(code); }
  }
  const modules: Record<string, unknown> = {
    "next/server": { NextResponse: Response },
    "next/headers": { headers: async () => new Headers() },
    "drizzle-orm": {
      and: () => () => true,
      eq: () => () => true,
    },
    "@/db": { db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) } },
    "@/db/schema": { chatSessions: { id: "id", studentId: "studentId", courseId: "courseId" } },
    "@/lib/auth": { auth: { api: { getSession: async () => ({ user: { id: "student-1", role: "student" } }) } } },
    "@/lib/bounded-multipart": boundedMultipart,
    "@/lib/student/course-access": { resolveCourseAccess: async () => ({ hasCourseAccess: true, tier: "enrolled" }) },
    "@/lib/zyra/zyra-context-builder": { createChatSession: async () => "session-1" },
    "@/lib/zyra/images": {
      createZyraImageAttachment: async (input: CreatedAttachmentInput) => {
        created.push(input);
        return {
          id: "att-1", mimeType: "image/png", byteSize: input.bytes.byteLength,
          width: 2, height: 3, status: "uploaded", expiresAt: new Date("2026-12-12T00:00:00Z"),
        };
      },
      isZyraImageFeatureEnabled: () => true,
      ZyraImageSanitizationError,
      ZyraImageUploadInputSchema: zyraContracts.ZyraImageUploadInputSchema,
      ZYRA_IMAGE_MAX_SOURCE_BYTES: zyraContracts.ZYRA_IMAGE_MAX_SOURCE_BYTES,
    },
  };
  const post = loadRoute("app/api/zyra/attachments/route.ts", modules).POST as (req: Request) => Promise<Response>;
  return { post, created };
}

test("zyra attachment route rejects an oversize multipart body before creating an attachment", async () => {
  const { post, created } = routeFixture();
  const bound = zyraContracts.ZYRA_IMAGE_MAX_SOURCE_BYTES + 64 * 1024;
  const forged = new Request(`${origin}/api/zyra/attachments`, {
    method: "POST",
    headers: {
      "content-length": String(bound + 1),
      "content-type": "multipart/form-data; boundary=x",
    },
    body: Buffer.alloc(1024),
  });
  const oversize = await post(forged);
  expect(oversize.status).toBe(400);
  expect((await oversize.json()).error).toBe("SOURCE_TOO_LARGE");

  const invalid = await post(new Request(`${origin}/api/zyra/attachments`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "not multipart",
  }));
  expect(invalid.status).toBe(400);
  expect((await invalid.json()).error).toBe("ATTACHMENT_UPLOAD_FAILED");
  expect(created).toHaveLength(0);
});

test("zyra attachment route still extracts fields from a bounded multipart body", async () => {
  const { post, created } = routeFixture();
  const body = new FormData();
  body.set("courseId", "course-1");
  body.set("file", new File(["abc"], "a.png", { type: "image/png" }));
  const response = await post(new Request(`${origin}/api/zyra/attachments`, { method: "POST", body }));
  expect(response.status).toBe(201);
  const payload = await response.json();
  expect(payload.id).toBe("att-1");
  expect(payload.sessionId).toBe("session-1");
  expect(created).toHaveLength(1);
  expect(created[0]?.courseId).toBe("course-1");
  expect(created[0]?.sessionId).toBe("session-1");
  expect(created[0]?.declaredMimeType).toBe("image/png");
  expect(created[0]?.bytes.byteLength).toBe(3);
});

type AttachmentRow = {
  studentId: string; courseId: string; sessionId: string;
  status: string; messageId: string | null; expiresAt: Date;
};

function storageFixture(existing: AttachmentRow[]) {
  const uploads: string[] = [];
  const modules: Record<string, unknown> = {
    "drizzle-orm": {
      and: (...predicates: Array<(row: AttachmentRow) => boolean>) => (row: AttachmentRow) => predicates.every((predicate) => predicate(row)),
      eq: (field: keyof AttachmentRow, expected: unknown) => (row: AttachmentRow) => row[field] === expected,
      gt: (field: keyof AttachmentRow, expected: Date) => (row: AttachmentRow) => (row[field] as Date) > expected,
      lt: (field: keyof AttachmentRow, expected: Date) => (row: AttachmentRow) => (row[field] as Date) < expected,
      ne: (field: keyof AttachmentRow, expected: unknown) => (row: AttachmentRow) => row[field] !== expected,
      inArray: (field: keyof AttachmentRow, expected: unknown[]) => (row: AttachmentRow) => expected.includes(row[field]),
      isNull: (field: keyof AttachmentRow) => (row: AttachmentRow) => row[field] == null,
      count: () => ({}),
    },
    "@/db": { db: {
      select: () => ({ from: () => ({ where: async (predicate: (row: AttachmentRow) => boolean) => [{ count: existing.filter(predicate).length }] }) }),
      insert: () => ({ values: (record: Record<string, unknown>) => ({ returning: async () => [record] }) }),
    } },
    "@/db/schema": {
      zyraMessageAttachments: {
        studentId: "studentId", courseId: "courseId", sessionId: "sessionId", messageId: "messageId",
        status: "status", expiresAt: "expiresAt",
      },
    },
    "@/lib/date-utils": { daysFrom },
    "@/lib/storage/keys": { buildZyraAttachmentKey },
    "@/lib/storage": { storage: {
      upload: async (_bytes: Uint8Array, name: string) => { uploads.push(name); return { key: name }; },
      delete: async () => undefined,
    } },
    "./contracts": zyraContracts,
    "./sanitizer": { sanitizeZyraImage: async (bytes: Uint8Array) => ({
      bytes, mimeType: "image/png", extension: "png", width: 1, height: 1,
      sanitizedSha256: "hash", sanitizerVersion: "v1",
    }) },
  };
  const create = loadRoute("lib/zyra/images/storage.ts", modules).createZyraImageAttachment as (input: CreatedAttachmentInput) => Promise<{ id: string }>;
  return { create, uploads };
}

const pendingRow = (overrides: Partial<AttachmentRow> = {}): AttachmentRow => ({
  studentId: "student-1", courseId: "course-1", sessionId: "session-1",
  status: "uploaded", messageId: null, expiresAt: new Date("2999-01-01T00:00:00Z"),
  ...overrides,
});
const createInput: CreatedAttachmentInput = {
  studentId: "student-1", courseId: "course-1", sessionId: "session-1",
  bytes: new Uint8Array([1, 2, 3]), declaredMimeType: "image/png",
};

test("zyra image storage caps pending uploads per session at the existing count limit", async () => {
  const full = storageFixture([pendingRow(), pendingRow(), pendingRow(), pendingRow()]);
  await expect(full.create(createInput)).rejects.toMatchObject({ message: "ZYRA_IMAGE_COUNT_LIMIT" });
  expect(full.uploads).toHaveLength(0);

  const dispatched = storageFixture([
    pendingRow({ status: "dispatched", messageId: "message-1" }),
    pendingRow({ status: "dispatched", messageId: "message-1" }),
    pendingRow({ status: "dispatched", messageId: "message-2" }),
    pendingRow({ status: "dispatched", messageId: "message-2" }),
  ]);
  const created = await dispatched.create(createInput);
  expect(typeof created.id).toBe("string");
  expect(dispatched.uploads).toHaveLength(1);

  const expired = storageFixture([
    pendingRow({ expiresAt: new Date("2000-01-01T00:00:00Z") }),
    pendingRow({ expiresAt: new Date("2000-01-01T00:00:00Z") }),
    pendingRow({ expiresAt: new Date("2000-01-01T00:00:00Z") }),
    pendingRow({ expiresAt: new Date("2000-01-01T00:00:00Z") }),
  ]);
  await expect(expired.create(createInput)).resolves.toMatchObject({ id: expect.any(String) });
  expect(expired.uploads).toHaveLength(1);
});
