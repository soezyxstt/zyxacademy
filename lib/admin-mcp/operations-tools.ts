import { assertMcpTarget } from "@/lib/authoring/mcp-environment";
import { adminMcpFailure } from "./errors";
import { AdminMcpError } from "./mutations";
import { registerOperationDescriptor, sanitizeAdminOperationResult } from "./operation-contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { and, asc, eq, exists, gte, lt, or, sql, type SQLWrapper } from "drizzle-orm";
import { db } from "@/lib/db";
import { chapters, courseMaterials, courses, courseVideos, groups, groupCourses, enrollmentTokens, enrollmentTokenCourses, academicSchedules, googleMeetSessions, aiGenerationJobs } from "@/db/schema";
import { requireMcpScope, resolveMcpAdmin, type McpPrincipal } from "@/lib/authoring/mcp-auth";

const page = { limit: z.number().int().min(1).max(100).default(25), offset: z.number().int().min(0).max(100000).default(0) };
const idFilter = z.string().trim().min(1).max(200).optional();
const searchFilter = z.string().trim().min(1).max(200).optional();
const dateFilter = z.iso.datetime({ offset: true }).optional();
// Literal substring search: percent and underscore are not wildcard operators.
const contains = (column: SQLWrapper, value: string) => sql`strpos(lower(${column}), lower(${value})) > 0`;
function validateRange(from?: string, before?: string) {
  if (from && before && Date.parse(from) >= Date.parse(before)) throw new AdminMcpError("INVALID_DATE_RANGE");
}
type Registrar = { registerTool(name: string, config: { description: string; inputSchema: Record<string, z.ZodType>; annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean } }, callback: (input: Record<string, unknown>) => Promise<CallToolResult>): unknown };

/** Register explicitly scoped, bounded operational reads. Never return storage URLs. */
export function registerOperationsTools(server: McpServer, principal: McpPrincipal): void {
  const registrar = server as unknown as Registrar;
  function register<T extends z.ZodObject>(name: string, scope: string, schema: T, description: string, execute: (input: z.infer<T>) => Promise<unknown>) {
    const scopedSchema = schema.safeExtend({ expectedEnvironment: z.enum(["staging", "production", "local"]), expectedOrigin: z.url().max(2048) });
    const descriptor = registerOperationDescriptor(server, { name, scope, description, schema: scopedSchema });
    registrar.registerTool(name, { description, inputSchema: scopedSchema.shape, annotations: descriptor.annotations }, async (raw) => {
      try {
        requireMcpScope(principal, scope);
        await resolveMcpAdmin(principal);
        const { expectedEnvironment, expectedOrigin, ...businessInput } = scopedSchema.strict().parse(raw);
        assertMcpTarget(expectedEnvironment, expectedOrigin);
        const result = await execute(businessInput as z.infer<T>);
        const data = sanitizeAdminOperationResult(name, result, principal);
        const payload = { ok: true, data };
        return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload };
      } catch (error) {
        return adminMcpFailure(error);
      }
    });
  }
  register("courses.list", "courses:read", z.object({ ...page, id: idFilter, search: searchFilter }), "List course identifiers and titles; filter by exact id or literal title/id text before pagination.", async ({ id, search, limit, offset }) =>
    db.select({ id: courses.id, title: courses.title, translations: courses.translations }).from(courses).where(and(id ? eq(courses.id, id) : undefined, search ? or(contains(courses.title, search), contains(courses.id, search)) : undefined)).orderBy(asc(courses.title), asc(courses.id)).limit(limit).offset(offset));
  register("chapters.list", "chapters:read", z.object({ courseId: z.string().min(1).max(200), ...page }), "List chapters for one course.", async ({ courseId, limit, offset }) =>
    db.select({ id: chapters.id, courseId: chapters.courseId, title: chapters.title, translations: chapters.translations, orderIndex: chapters.orderIndex, status: chapters.status }).from(chapters).where(eq(chapters.courseId, courseId)).orderBy(asc(chapters.orderIndex), asc(chapters.id)).limit(limit).offset(offset));
  register("materials.list", "materials:read", z.object({ courseId: z.string().min(1).max(200), search: searchFilter, year: z.number().int().min(1900).max(2100).optional(), ...page }), "List material metadata for one course; filter by literal title text or year.", async ({ courseId, search, year, limit, offset }) =>
    db.select({ id: courseMaterials.id, courseId: courseMaterials.courseId, title: courseMaterials.title, translations: courseMaterials.translations, type: courseMaterials.type, subcategory: courseMaterials.subcategory, year: courseMaterials.year, chapterIds: courseMaterials.chapterIds }).from(courseMaterials).where(and(eq(courseMaterials.courseId, courseId), search ? contains(courseMaterials.title, search) : undefined, year !== undefined ? eq(courseMaterials.year, year) : undefined)).orderBy(asc(courseMaterials.title), asc(courseMaterials.id)).limit(limit).offset(offset));
  register("videos.list", "videos:read", z.object({ courseId: z.string().min(1).max(200), playlistId: idFilter, chapterId: idFilter, search: searchFilter, ...page }), "List video metadata for a course; filter by playlist, chapter or literal title text.", async ({ courseId, playlistId, chapterId, search, limit, offset }) =>
    db.select({ id: courseVideos.id, courseId: courseVideos.courseId, playlistId: courseVideos.playlistId, chapterId: courseVideos.chapterId, title: courseVideos.title, duration: courseVideos.duration, orderIndex: courseVideos.orderIndex }).from(courseVideos).where(and(eq(courseVideos.courseId, courseId), playlistId ? eq(courseVideos.playlistId, playlistId) : undefined, chapterId ? eq(courseVideos.chapterId, chapterId) : undefined, search ? contains(courseVideos.title, search) : undefined)).orderBy(asc(courseVideos.orderIndex), asc(courseVideos.id)).limit(limit).offset(offset));
  register("groups.list", "groups:read", z.object({ ...page, id: idFilter, courseId: idFilter, status: z.enum(["active", "completed", "inactive", "archived"]).optional(), academicYear: idFilter, semester: idFilter, search: searchFilter }), "List study groups; filter by id, course, status, academic period or visible group name.", async ({ id, courseId, status, academicYear, semester, search, limit, offset }) =>
    db.select({ id: groups.id, name: groups.name, status: groups.status, academicYear: groups.academicYear, semester: groups.semester }).from(groups).where(and(
      id ? eq(groups.id, id) : undefined,
      courseId ? or(
        exists(db.select({ id: groupCourses.id }).from(groupCourses).where(and(eq(groupCourses.groupId, groups.id), eq(groupCourses.courseId, courseId)))),
        exists(db.select({ id: enrollmentTokens.id }).from(enrollmentTokens)
          .innerJoin(enrollmentTokenCourses, eq(enrollmentTokenCourses.tokenId, enrollmentTokens.id))
          .where(and(eq(enrollmentTokens.groupId, groups.id), eq(enrollmentTokenCourses.courseId, courseId)))),
      ) : undefined,
      status ? eq(groups.status, status) : undefined,
      academicYear ? eq(groups.academicYear, academicYear) : undefined,
      semester ? eq(groups.semester, semester) : undefined,
      // Search the redacted label so legacy activation strings cannot be probed by prefix.
      search ? contains(sql`regexp_replace(${groups.name}, 'Zyx-(?:[A-Za-z0-9]{32}|[A-Za-z0-9]{8})-[0-9]+-[0-9]+', 'Token aktivasi', 'g')`, search) : undefined,
    )).orderBy(asc(groups.name), asc(groups.id)).limit(limit).offset(offset));
  register("tokens.list", "access:read", z.object({ ...page, id: idFilter, groupId: idFilter, courseId: idFilter, expiry: z.enum(["unexpired", "expired"]).optional() }), "List enrollment token metadata without token values; filter by id, group, course or expiry. Unexpired does not imply remaining capacity.", async ({ id, groupId, courseId, expiry, limit, offset }) =>
    db.select({ id: enrollmentTokens.id, groupId: enrollmentTokens.groupId, capacity: enrollmentTokens.capacity, createdAt: enrollmentTokens.createdAt, expiresAt: enrollmentTokens.expiresAt }).from(enrollmentTokens).where(and(
      id ? eq(enrollmentTokens.id, id) : undefined,
      groupId ? eq(enrollmentTokens.groupId, groupId) : undefined,
      courseId ? exists(db.select({ tokenId: enrollmentTokenCourses.tokenId }).from(enrollmentTokenCourses).where(and(eq(enrollmentTokenCourses.tokenId, enrollmentTokens.id), eq(enrollmentTokenCourses.courseId, courseId)))) : undefined,
      expiry === "expired" ? sql`${enrollmentTokens.expiresAt} <= now()` : expiry === "unexpired" ? sql`${enrollmentTokens.expiresAt} > now()` : undefined,
    )).orderBy(asc(enrollmentTokens.id)).limit(limit).offset(offset));
  register("schedules.list", "schedules:read", z.object({ ...page, id: idFilter, courseId: idFilter, type: z.enum(["official_exam", "tryout", "quiz", "general"]).optional(), status: z.enum(["published", "draft", "archived"]).optional(), search: searchFilter, startsFrom: dateFilter, startsBefore: dateFilter }), "List academic schedules. Filter start time by an inclusive startsFrom and exclusive startsBefore (ISO timestamp with offset).", async ({ id, courseId, type, status, search, startsFrom, startsBefore, limit, offset }) => {
    validateRange(startsFrom, startsBefore);
    return db.select({ id: academicSchedules.id, type: academicSchedules.type, title: academicSchedules.title, courseId: academicSchedules.courseId, startDate: academicSchedules.startDate, endDate: academicSchedules.endDate, status: academicSchedules.status }).from(academicSchedules).where(and(
      id ? eq(academicSchedules.id, id) : undefined,
      courseId ? eq(academicSchedules.courseId, courseId) : undefined,
      type ? eq(academicSchedules.type, type) : undefined,
      status ? eq(academicSchedules.status, status) : undefined,
      search ? contains(academicSchedules.title, search) : undefined,
      startsFrom ? gte(academicSchedules.startDate, new Date(startsFrom)) : undefined,
      startsBefore ? lt(academicSchedules.startDate, new Date(startsBefore)) : undefined,
    )).orderBy(asc(academicSchedules.startDate), asc(academicSchedules.id)).limit(limit).offset(offset);
  });
  register("meet.list", "meet:read", z.object(page), "List meeting metadata without links or participant details.", async ({ limit, offset }) =>
    db.select({ id: googleMeetSessions.id, title: googleMeetSessions.title, accessType: googleMeetSessions.accessType, deletedAt: googleMeetSessions.deletedAt, createdAt: googleMeetSessions.createdAt }).from(googleMeetSessions).orderBy(asc(googleMeetSessions.id)).limit(limit).offset(offset));
  register("jobs.list", "jobs:read", z.object({ ...page, id: idFilter, courseId: idFilter, status: z.enum(["pending", "processing", "completed", "failed"]).optional(), createdFrom: dateFilter, createdBefore: dateFilter }), "List generation job status without prompts or errors; filter by id, course, status or creation time.", async ({ id, courseId, status, createdFrom, createdBefore, limit, offset }) => {
    validateRange(createdFrom, createdBefore);
    return db.select({ id: aiGenerationJobs.id, courseId: aiGenerationJobs.courseId, status: aiGenerationJobs.status, targetCount: aiGenerationJobs.targetCount, generatedCount: aiGenerationJobs.generatedCount, createdAt: aiGenerationJobs.createdAt, updatedAt: aiGenerationJobs.updatedAt }).from(aiGenerationJobs).where(and(
      id ? eq(aiGenerationJobs.id, id) : undefined, courseId ? eq(aiGenerationJobs.courseId, courseId) : undefined, status ? eq(aiGenerationJobs.status, status) : undefined,
      createdFrom ? gte(aiGenerationJobs.createdAt, new Date(createdFrom)) : undefined,
      createdBefore ? lt(aiGenerationJobs.createdAt, new Date(createdBefore)) : undefined,
    )).orderBy(asc(aiGenerationJobs.id)).limit(limit).offset(offset);
  });

}
