import { expect, mock, test } from "bun:test";
import { quizTemplates, studentQuizAttempts } from "@/db/schema";

let fetches = 0;
let heads = 0;
let lastHeadKey: string | undefined;
let session: unknown = null;
let headMetadata: Record<string, string> | undefined;
let courseAccessAllowed = true;
let snapshotAllowed = true;
let tutorAllowed = false;
let activePeranAdminIds = new Set<string>();
let peranChecks: Array<{ userId: string; required: string }> = [];

type Row = Record<string, unknown>;
let templateRows: Row[] = [];
let attemptRows: Row[] = [];

class HeadObjectCommand {
  constructor(public input: { Bucket: string; Key: string }) {}
}
class GetObjectCommand {
  constructor(public input: { Key: string; Range?: string; IfMatch?: string }) {}
}
mock.module("@aws-sdk/client-s3", () => ({
  S3Client: class {
    async send(command: HeadObjectCommand | GetObjectCommand) {
      if (command instanceof GetObjectCommand) {
        fetches++;
        return { Body: "ordinary content", ContentType: "image/png" };
      }
      heads++;
      lastHeadKey = command.input.Key;
      return { Metadata: headMetadata, ETag: '"fixture"' };
    }
  },
  GetObjectCommand,
  HeadObjectCommand,
}));
mock.module("@/lib/storage/r2", () => ({ getS3StorageConfig: () => ({ bucket: "mock", client: {} }) }));

function rowsFor(table: unknown): Row[] {
  if (table === quizTemplates) return templateRows;
  if (table === studentQuizAttempts) return attemptRows;
  return [];
}
function makeQuery(rows: Row[]) {
  const query: Record<string, unknown> = {
    where: () => query,
    limit: (count: number) => Promise.resolve(rows.slice(0, count)),
    innerJoin: () => query,
    then: (resolve: (value: Row[]) => void) => resolve(rows),
  };
  return query;
}
mock.module("@/db", () => ({
  db: { select: () => ({ from: (table: unknown) => makeQuery(rowsFor(table)) }) },
}));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => session } } }));
mock.module("@/lib/auth/authorization", () => ({
  hasPeran: async (userId: string, required: string) => {
    peranChecks.push({ userId, required });
    return required === "admin" && activePeranAdminIds.has(userId);
  },
}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/admin/course-identity", () => ({ resolveCourseIdentity: async () => null }));
mock.module("@/lib/auth/tutor-access", () => ({
  requireTutorCourseAccess: async () => {
    if (!tutorAllowed) throw new Error("not a course tutor");
    return {};
  },
  checkTutorCourseAccess: async () => ({ hasAccess: tutorAllowed }),
}));
mock.module("@/lib/quiz/student-access", () => ({
  canAccessStudentQuizTemplate: (access: { hasCourseAccess?: boolean }, template: { status?: string }) =>
    Boolean(access?.hasCourseAccess && template?.status === "published"),
}));
mock.module("@/lib/quiz/question-scope", () => ({
  canAccessQuizSnapshot: async () => snapshotAllowed,
}));
const coursePolicy = await import("@/lib/student/course-access");
mock.module("@/lib/student/course-access", () => ({
  ...coursePolicy,
  resolveCourseAccess: async () => ({
    hasCourseAccess: courseAccessAllowed,
    hasFullContentAccess: courseAccessAllowed,
    isAuthenticated: courseAccessAllowed,
    tier: courseAccessAllowed ? "enrolled" : "anonymous",
    courseId: "course-1",
    canonicalCourseId: "course-1",
    legacyCourseId: null,
    scopedChapterIds: [],
    freeChapterIds: [],
  }),
}));
const { GET } = await import("@/app/api/storage/file/[...key]/route");
const get = (key: string) =>
  GET(new Request("http://localhost/api/storage/file/quiz"), { params: Promise.resolve({ key: key.split("/") }) });

const A_KEY = "quizzes/tpl-1/attachments/1700000000-abcd1234-answer-a.png";
const B_KEY = "quizzes/tpl-1/attachments/1700000000-efgh5678-answer-b.png";

function attemptWith(answersSnapshot: unknown, extra: Row = {}): Row {
  return {
    id: "attempt-a",
    studentId: "student-a",
    templateId: "tpl-1",
    status: "completed",
    questionsSnapshot: [{ id: "q1" }],
    answersSnapshot,
    ...extra,
  };
}

function resetScenario() {
  fetches = 0;
  heads = 0;
  lastHeadKey = undefined;
  session = { user: { id: "student-a", role: "student" } };
  courseAccessAllowed = true;
  snapshotAllowed = true;
  tutorAllowed = false;
  activePeranAdminIds = new Set<string>();
  peranChecks = [];
  headMetadata = { uploadedby: "student-a" };
  templateRows = [{
    id: "tpl-1",
    courseId: "course-1",
    status: "published",
    category: "regular",
    visibility: "published",
    selectionRules: [],
  }];
  attemptRows = [];
}

test("planted essay text never matches, even for the object owner metadata", async () => {
  resetScenario();
  attemptRows = [attemptWith({ q1: `jawaban berisi kunci ${B_KEY}` })];
  headMetadata = { uploadedby: "student-b" };
  const response = await get(B_KEY);
  expect(response.status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);

  resetScenario();
  attemptRows = [attemptWith({ q1: `teks sendiri ${A_KEY}` })];
  const ownText = await get(A_KEY);
  expect(ownText.status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);
});

test("planted structured fileKey is denied by metadata owner mismatch", async () => {
  resetScenario();
  attemptRows = [attemptWith({ q1: { text: "halo", fileKey: B_KEY } })];
  headMetadata = { uploadedby: "student-b" };
  const response = await get(B_KEY);
  expect(response.status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(1);
  expect(lastHeadKey).toBe(B_KEY);
});

test("owner can fetch a registry attachment when metadata and course access pass", async () => {
  resetScenario();
  attemptRows = [attemptWith({
    q1: "jawaban esai",
    _attachments: { [A_KEY]: { fileName: "answer-a.png", size: 123, uploadedAt: "2026-01-01T00:00:00.000Z" } },
  })];
  const response = await get(A_KEY);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("ordinary content");
  expect(response.headers.get("cache-control")).toContain("private, no-store");
  expect(fetches).toBe(1);
  expect(heads).toBe(1);
  expect(lastHeadKey).toBe(A_KEY);
});

test("owner can fetch a structured legacy attachment without a registry", async () => {
  resetScenario();
  attemptRows = [attemptWith({ q1: { text: "halo", fileKey: A_KEY, fileName: "answer-a.png" } })];
  expect((await get(A_KEY)).status).toBe(200);
  expect(fetches).toBe(1);
  expect(heads).toBe(1);

  resetScenario();
  attemptRows = [attemptWith(JSON.stringify({ q1: { fileKey: A_KEY } }))];
  expect((await get(A_KEY)).status).toBe(200);
  expect(fetches).toBe(1);
  expect(heads).toBe(1);
});

test("metadata mismatch and missing metadata are both denied for registry matches", async () => {
  resetScenario();
  attemptRows = [attemptWith({ _attachments: { [A_KEY]: { fileName: "answer-a.png" } } })];
  headMetadata = { uploadedby: "student-b" };
  expect((await get(A_KEY)).status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(1);

  resetScenario();
  attemptRows = [attemptWith({ _attachments: { [A_KEY]: { fileName: "answer-a.png" } } })];
  headMetadata = {};
  expect((await get(A_KEY)).status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(1);
});

test("non-member and snapshot scope failures are denied before any object read", async () => {
  resetScenario();
  attemptRows = [attemptWith({ _attachments: { [A_KEY]: { fileName: "answer-a.png" } } })];
  courseAccessAllowed = false;
  expect((await get(A_KEY)).status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);

  resetScenario();
  attemptRows = [attemptWith({ _attachments: { [A_KEY]: { fileName: "answer-a.png" } } })];
  snapshotAllowed = false;
  expect((await get(A_KEY)).status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);
});

test("authorized course tutor path is unchanged", async () => {
  resetScenario();
  session = { user: { id: "tutor-1", role: "tutor" } };
  tutorAllowed = true;
  attemptRows = [];
  const response = await get(A_KEY);
  expect(response.status).toBe(200);
  expect(fetches).toBe(1);
  expect(heads).toBe(0);
});

test("suspended admin without active peran is denied quiz attachment while active admin is allowed", async () => {
  resetScenario();
  session = { user: { id: "admin-active", role: "admin", status: "active" } };
  activePeranAdminIds = new Set(["admin-active"]);
  attemptRows = [];
  const activeAdmin = await get(A_KEY);
  expect(activeAdmin.status).toBe(200);
  expect(fetches).toBe(1);
  expect(heads).toBe(0);
  expect(peranChecks).toContainEqual({ userId: "admin-active", required: "admin" });

  resetScenario();
  session = { user: { id: "admin-suspended", role: "admin", status: "suspended" } };
  activePeranAdminIds = new Set<string>();
  attemptRows = [];
  const suspendedAdmin = await get(A_KEY);
  expect(suspendedAdmin.status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);
  expect(peranChecks).toContainEqual({ userId: "admin-suspended", required: "admin" });
});

test("suspended admin without an active peran is denied quiz attachment", async () => {
  resetScenario();
  // Legacy session role says admin, but there is no active admin peran in the DB.
  session = { user: { id: "admin-1", role: "admin" } };
  attemptRows = [];
  const response = await get(A_KEY);
  expect(response.status).toBe(404);
  expect(fetches).toBe(0);
  expect(heads).toBe(0);
});
