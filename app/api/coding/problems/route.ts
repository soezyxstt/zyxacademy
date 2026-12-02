import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { codingProblems } from "@/db/schema";
import { listPublishedCodingProblems } from "@/lib/coding/published-problems";
import { requireCodingAccess, assertCodingSameOrigin, codingErrorResponse } from "@/lib/coding/server-access";
import { codingLocatorSchema, codingProblemPrivateSchema, codingProblemTranslationsSchema, toPublicCodingProblem } from "@/lib/coding/contracts";
import { resolveTutorCourseAccess } from "@/lib/auth/tutor-access";
import { resolveActorRoles, recordTutorMutationAuditSafe } from "@/lib/tutor/assessment-policy";
import { createTrustedPythonRuntime } from "@/lib/coding/server-runtime";
import { evaluateCodingSubmission } from "@/lib/coding/evaluation";

export const maxDuration = 60;
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const { courseId } = await requireCodingAccess(request, query.get("courseId") ?? "");
    return Response.json({ problems: await listPublishedCodingProblems(courseId, query.get("locale") ?? undefined) },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return codingErrorResponse(error); }
}

async function requireCodingAuthor(request: Request, courseId: string) {
  const actor = await requireCodingAccess(request, courseId);
  const { isAdmin, isTutor, roles } = await resolveActorRoles(actor.userId, null);
  if (!isAdmin && !isTutor) throw new Error("CODING_FORBIDDEN");
  const access = await resolveTutorCourseAccess({ penggunaId: actor.userId, courseId: actor.courseId, allowAdmin: isAdmin });
  if (!access.hasAccess || courseId !== actor.courseId) throw new Error("CODING_FORBIDDEN");
  return { ...actor, roles };
}

const authorRequest = z.object({ problem: codingProblemPrivateSchema, status: z.enum(["draft", "published"]) }).strict();
export async function POST(request: Request) {
  try {
    assertCodingSameOrigin(request);
    const body = authorRequest.safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Format masalah coding tidak valid." }, { status: 400 });
    const actor = await requireCodingAuthor(request, body.data.problem.courseId);
    const problem = body.data.problem;
    if (body.data.status === "published") {
      const runtime = await createTrustedPythonRuntime();
      try {
        const result = await evaluateCodingSubmission(problem, { requestId: "reference-preflight", problem: { problemId: problem.problemId, version: problem.version }, code: problem.referenceSolution, stdin: "" }, runtime, AbortSignal.timeout(45_000));
        if (result.verdict !== "correct") return Response.json({ error: "Solusi acuan belum lolos seluruh kasus uji." }, { status: 422 });
      } finally { await runtime.close().catch(() => {}); }
    }
    // Canonical problem changes require a new version.
    await db.insert(codingProblems).values({ id: problem.problemId, version: problem.version, courseId: actor.courseId, status: body.data.status, snapshot: problem, creatorId: actor.userId });
    await recordTutorMutationAuditSafe({ actorId: actor.userId, actorRoles: actor.roles, courseId: actor.courseId, entityType: "coding_problem", entityId: problem.problemId, entityVersion: problem.version, action: "coding_problem.create", outcome: "success", reason: body.data.status, before: null, after: { status: body.data.status, version: problem.version } });
    return Response.json({ problem: toPublicCodingProblem(problem), status: body.data.status }, { status: 201 });
  } catch (error) { return codingErrorResponse(error); }
}

const translationRequest = z.object({
  courseId: z.string().trim().min(1).max(160),
  problem: codingLocatorSchema,
  translations: codingProblemTranslationsSchema.nullable(),
}).strict();

export async function PATCH(request: Request) {
  try {
    assertCodingSameOrigin(request);
    const body = translationRequest.safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Format terjemahan soal tidak valid." }, { status: 400 });
    const { courseId, problem: { problemId, version }, translations } = body.data;
    const actor = await requireCodingAuthor(request, courseId);
    return await db.transaction(async (tx) => {
      const scope = and(eq(codingProblems.courseId, actor.courseId), eq(codingProblems.id, problemId), eq(codingProblems.version, version));
      const [row] = await tx.select().from(codingProblems).where(scope).limit(1).for("update");
      if (!row) throw new Error("CODING_PROBLEM_NOT_FOUND");
      const { translations: previous, ...canonical } = row.snapshot;
      if (canonical.courseId !== actor.courseId || canonical.problemId !== problemId || canonical.version !== version) {
        throw new Error("CODING_PROBLEM_VERSION_MISMATCH");
      }
      const snapshot = translations ? { ...canonical, translations } : canonical;
      const validated = codingProblemPrivateSchema.safeParse(snapshot);
      if (!validated.success) return Response.json({ error: "Terjemahan harus mempertahankan kode, rumus, tautan, dan urutan tujuan belajar." }, { status: 422 });
      await tx.update(codingProblems).set({ snapshot }).where(scope);
      await recordTutorMutationAuditSafe({
        actorId: actor.userId, actorRoles: actor.roles, courseId: actor.courseId, entityType: "coding_problem",
        entityId: problemId, entityVersion: version, action: "coding_problem.update_translation", outcome: "success",
        reason: translations ? "set_english" : "clear_english",
        before: { translations: previous ?? null }, after: { translations },
      }, tx);
      return Response.json({ problem: toPublicCodingProblem(validated.data, "en"), status: row.status },
        { headers: { "Cache-Control": "private, no-store" } });
    });
  } catch (error) { return codingErrorResponse(error); }
}
