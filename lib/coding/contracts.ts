import { z } from "zod";
import { normalizeLocale } from "../i18n/locale";
import { englishPresentationText, preservesPresentationNotation } from "../materials/content-translations";
import { validStudyMarkdownTranslation } from "../study/presentation";

const id = z.string().trim().min(1).max(160);
export const pythonSourceSchema = z.string().max(64_000);
export const codingLocatorSchema = z.object({
  problemId: id,
  version: z.number().int().positive(),
}).strict();
export const runtimeLimitsSchema = z.object({
  timeoutMs: z.number().int().min(100).max(30_000).default(5_000),
  maxOutputChars: z.number().int().min(100).max(64_000).default(8_000),
}).strict();
export const codingTestSchema = z.object({
  id,
  stdin: z.string().max(8_000),
  expectedStdout: z.string().max(64_000),
}).strict();
export const codingProblemPublicSchema = codingLocatorSchema.extend({
  courseId: id,
  language: z.literal("python"),
  title: z.string().trim().min(1).max(300),
  prompt: z.string().trim().min(1).max(16_000),
  learningObjectives: z.array(z.string().min(1).max(1_000)).min(1).max(20),
  starterCode: pythonSourceSchema,
  publicTests: z.array(codingTestSchema).max(50),
  limits: runtimeLimitsSchema,
}).strict();
export const codingProblemTranslationsSchema = z.object({
  en: z.object({
    title: englishPresentationText.pipe(z.string().max(300)).optional(),
    prompt: englishPresentationText.pipe(z.string().max(16_000)).optional(),
    learningObjectives: z.array(englishPresentationText.pipe(z.string().max(1_000)).nullable()).min(1).max(20).optional(),
  }).strict().refine(
    ({ title, prompt, learningObjectives }) => Boolean(title || prompt || learningObjectives?.some(Boolean)),
    "Supply at least one English field",
  ),
}).strict();

function promptFences(value: string) {
  return value.match(/^[ \t]*(?:`{3,}|~{3,})[^\r\n]*/gm) ?? [];
}

export const codingProblemPrivateSchema = codingProblemPublicSchema.extend({
  translations: codingProblemTranslationsSchema.optional(),
  referenceSolution: pythonSourceSchema.min(1),
  solutionExplanation: z.string().min(1).max(16_000),
  privateTests: z.array(codingTestSchema).max(50),
  misconceptions: z.array(z.object({
    id,
    description: z.string().min(1).max(2_000),
    diagnosticQuestion: z.string().min(1).max(1_000),
  }).strict()).max(30),
}).superRefine((problem, ctx) => {
  const english = problem.translations?.en;
  if (english?.title && !preservesPresentationNotation(problem.title, english.title)) {
    ctx.addIssue({ code: "custom", path: ["translations", "en", "title"], message: "English title must preserve source math and code." });
  }
  if (english?.prompt && (!preservesPresentationNotation(problem.prompt, english.prompt)
    || JSON.stringify(promptFences(problem.prompt)) !== JSON.stringify(promptFences(english.prompt))
    || !validStudyMarkdownTranslation(problem.prompt, english.prompt))) {
    ctx.addIssue({ code: "custom", path: ["translations", "en", "prompt"], message: "English prompt must preserve source math, code and links." });
  }
  const objectives = english?.learningObjectives;
  if (objectives && (objectives.length !== problem.learningObjectives.length || objectives.some((objective, index) =>
    objective !== null && !preservesPresentationNotation(problem.learningObjectives[index], objective)))) {
    ctx.addIssue({ code: "custom", path: ["translations", "en", "learningObjectives"], message: "English objectives must match source order and preserve math and code." });
  }
  const tests = [...problem.publicTests, ...problem.privateTests];
  if (tests.length > 20 || tests.length * problem.limits.timeoutMs > 25_000) ctx.addIssue({ code: "custom", message: "Total test execution budget exceeds 25 seconds" });
  if (!tests.length) ctx.addIssue({ code: "custom", message: "At least one test is required" });
  if (new Set(tests.map((test) => test.id)).size !== tests.length) {
    ctx.addIssue({ code: "custom", message: "Test IDs must be unique" });
  }
});

export const codingBlockSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("example"),
    language: z.literal("python"),
    code: pythonSourceSchema,
    runnable: z.boolean(),
  }).strict(),
  z.object({ mode: z.literal("exercise"), problem: codingLocatorSchema }).strict(),
]);

// Identity, deadline, attempt ordinal and grading policy come from the server.
export const codingSubmissionRequestSchema = z.object({
  requestId: id,
  problem: codingLocatorSchema,
  code: pythonSourceSchema,
  stdin: z.string().max(8_000).default(""),
}).strict();
export const executionResultSchema = z.object({
  status: z.enum(["completed", "syntax_error", "runtime_error", "timeout", "stopped", "unavailable"]),
  stdout: z.string().max(64_000),
  stderr: z.string().max(64_000),
  truncated: z.boolean(),
}).strict();
export const codingEvaluationSchema = z.object({
  problem: codingLocatorSchema,
  authority: z.enum(["browser_practice", "trusted_server"]),
  verdict: z.enum(["correct", "partial", "incorrect", "ungradable"]),
  cases: z.array(z.object({
    testId: id,
    passed: z.boolean(),
    execution: executionResultSchema,
  }).strict()).max(100),
}).strict();
export type CodingProblemPublic = z.infer<typeof codingProblemPublicSchema>;
export type CodingProblemPrivate = z.infer<typeof codingProblemPrivateSchema>;
export type CodingSubmissionRequest = z.infer<typeof codingSubmissionRequestSchema>;
export type ExecutionResult = z.infer<typeof executionResultSchema>;
export type CodingEvaluation = z.infer<typeof codingEvaluationSchema>;
export type RuntimeLimits = z.infer<typeof runtimeLimitsSchema>;

// Explicit projection prevents reference solutions and private tests reaching a client.
export function toPublicCodingProblem(input: CodingProblemPrivate, locale?: string): CodingProblemPublic {
  const problem = codingProblemPrivateSchema.parse(input);
  const english = normalizeLocale(locale) === "en" ? problem.translations?.en : undefined;
  return codingProblemPublicSchema.parse({
    problemId: problem.problemId, version: problem.version, courseId: problem.courseId,
    language: problem.language, title: english?.title ?? problem.title, prompt: english?.prompt ?? problem.prompt,
    learningObjectives: problem.learningObjectives.map((objective, index) => english?.learningObjectives?.[index] ?? objective),
    starterCode: problem.starterCode,
    publicTests: problem.publicTests, limits: problem.limits,
  });
}
