import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { R2Provider } from "@/lib/storage/r2";
import { isProtectedCourseDiktatPdfKey } from "@/lib/storage/keys";

test("Neon storage proxy authorizes legacy CDN Diktat PDFs for entitled students and denies unauthorized users", async () => {
  const require = createRequire(import.meta.url);
  const { transformSync } = require(process.env.UI_TEST_ESBUILD ?? "esbuild");
  const table = (name: string) =>
    new Proxy({ name }, { get: (target, key) => (key === "name" ? target.name : { table: name, key }) });
  const schema = Object.fromEntries(
    ["customForms", "diktatMateri", "diktats", "mataKuliah", "studentQuizAttempts", "quizTemplates", "courseVideos"].map(
      (name) => [name, table(name)],
    ),
  );

  const cdnBase = "https://cdn.zyx.example";
  const key = "courses/ma1101/diktats/bab-1.pdf";
  const legacyCdnUrl = `${cdnBase}/${key}`;
  const legacyDiktatRows = [
    { fileUrl: legacyCdnUrl, status: "ready", courseId: "ma1101", chapterIds: ["bab-1"] },
  ];

  const prevPublicUrl = process.env.R2_PUBLIC_URL;
  process.env.R2_PUBLIC_URL = cdnBase;
  let proxyPath: string;
  try {
    const provider = new R2Provider("neon");
    proxyPath = provider.getUrl(legacyCdnUrl);
  } finally {
    if (prevPublicUrl === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = prevPublicUrl;
  }
  expect(proxyPath).toBe(`/api/storage/file/${key}`);

  let user: { id: string; role: string } | null = null;
  let hasCourseAccess = false;
  let fetches = 0;

  class GetObjectCommand {
    constructor(readonly input: { Bucket: string; Key: string; Range?: string }) {}
  }
  class HeadObjectCommand {
    constructor(readonly input: { Bucket: string; Key: string }) {}
  }

  const predicate = (op: string) => (...args: any[]) => ({ op, args });
  const db = {
    select: () => ({
      from: (source: any) => ({
        innerJoin: () => ({
          where: async () => [],
        }),
        where: async (condition: any) => {
          if (source.name !== "diktats") return [];
          const inClause = condition.args.find((arg: any) => arg.op === "in");
          const candidates: string[] = inClause?.args?.[1] ?? [];
          return legacyDiktatRows
            .filter((row) => row.status === "ready" && candidates.includes(row.fileUrl))
            .map((row) => ({ key: row.fileUrl, courseId: row.courseId, chapterIds: row.chapterIds }));
        },
      }),
    }),
  };

  const modules: Record<string, unknown> = {
    "@aws-sdk/client-s3": {
      S3Client: class {
        async send(command: GetObjectCommand) {
          fetches++;
          return {
            Body: "%PDF-1.4 legacy-diktat",
            ContentType: "application/pdf",
            ContentLength: 22,
          };
        }
      },
      GetObjectCommand,
      HeadObjectCommand,
    },
    "next/headers": { headers: async () => new Headers() },
    "drizzle-orm": {
      and: predicate("and"),
      or: predicate("or"),
      eq: predicate("eq"),
      inArray: predicate("in"),
      isNotNull: predicate("notNull"),
      isNull: predicate("isNull"),
      sql: (parts: TemplateStringsArray, ...values: unknown[]) => ({ parts, values }),
    },
    "@/db": { db },
    "@/db/schema": schema,
    "@/lib/auth": { auth: { api: { getSession: async () => (user ? { user } : null) } } },
    "@/lib/auth/authorization": { hasPeran: async () => false },
    "@/lib/forms/attachment": { isFormResponseAttachmentFolder: () => false },
    "@/lib/auth-site-url": { resolveAuthBaseUrl: () => "https://zyx.example" },
    "@/lib/admin/course-identity": {
      resolveCourseIdentity: async (courseId: string) => ({
        canonicalId: `mk-${courseId}`,
        primaryId: courseId,
        status: "active",
      }),
    },
    "@/lib/student/course-access": {
      resolveCourseAccess: async () => ({
        hasCourseAccess,
        tier: hasCourseAccess ? "enrolled" : "none",
        capabilities: { canDownloadDiktat: hasCourseAccess },
      }),
      canAccessCourseContent: () => hasCourseAccess,
    },
    "@/lib/storage/keys": {
      isCourseVideoKey: () => false,
      isCourseVideoThumbnailKey: () => false,
      isPrivateAttachmentKey: () => false,
      isProtectedCourseDiktatPdfKey,
      isProtectedProductDiktatPdfKey: () => false,
      isSafeKey: (value: string) => Boolean(value) && !value.startsWith("/") && !value.includes("\\") && !value.includes(".."),
      leafFilename: (value: string) => value.split("/").pop() ?? "file.pdf",
      quizAttachmentPrefix: () => "",
      scopedStorageFileKind: () => null,
    },
    "@/lib/storage/r2": { getS3StorageConfig: () => ({ bucket: "neon-private", client: {} }) },
  };

  const routeModule = { exports: {} as any };
  const source = readFileSync("app/api/storage/file/[...key]/route.ts", "utf8");
  runInNewContext(transformSync(source, { loader: "ts", format: "cjs" }).code, {
    module: routeModule,
    exports: routeModule.exports,
    require: (name: string) => modules[name] ?? require(name),
    process: { env: { R2_PUBLIC_URL: cdnBase } },
    URL,
    Request,
    Response,
    Headers,
    console,
  });

  const get = (path: string) => {
    const objectKey = path.replace(/^\/api\/storage\/file\//, "");
    return routeModule.exports.GET(
      new Request(`https://zyx.example${path}`),
      { params: Promise.resolve({ key: objectKey.split("/") }) },
    );
  };

  // Unauthenticated visitor is denied before any S3 read.
  const anon = await get(proxyPath);
  expect(anon.status).toBe(404);
  expect(fetches).toBe(0);

  // Authenticated student without course access is denied before any S3 read.
  user = { id: "student-no-access", role: "student" };
  hasCourseAccess = false;
  const denied = await get(proxyPath);
  expect(denied.status).toBe(404);
  expect(fetches).toBe(0);

  // Entitled student can open the legacy CDN Diktat PDF through the Neon proxy.
  user = { id: "student-enrolled", role: "student" };
  hasCourseAccess = true;
  const allowed = await get(proxyPath);
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("cache-control")).toBe("private, no-store");
  expect(allowed.headers.get("content-type")).toBe("application/pdf");
  expect(await allowed.text()).toBe("%PDF-1.4 legacy-diktat");
  expect(fetches).toBe(1);

  // Unreferenced protected Diktat PDF still fails closed.
  const unreferenced = await get("/api/storage/file/courses/ma1101/diktats/unreferenced.pdf");
  expect(unreferenced.status).toBe(404);
  expect(fetches).toBe(1);
});
