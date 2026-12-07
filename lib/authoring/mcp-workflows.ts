import { examWorkflowSelectionSchema, type ExamProductScope } from "@/lib/materials/exam-product-scope";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { VISUAL_CAPABILITIES, UNSUPPORTED_VISUAL_CAPABILITIES } from "@/lib/materials/visual-capabilities";
import { PRODUCT_V4_VERIFICATION_POLICY } from "@/lib/bundle/product-v4-verification";
import { getAuthoringCourseOption, listAuthoringCourseOptions } from "@/lib/authoring/catalog";
import { validateSourcePack, type ValidatedSourcePack } from "@/lib/authoring/source-pack";
import { evaluateSourcePackQuality, type SourcePackQualityReport } from "@/lib/authoring/quality/source-pack";
import { ZipSecurityError } from "@/lib/bundle/zip-reader";
import { resolveAuthSecret } from "@/lib/auth-secret";
import { mcpEnvironmentIdentity } from "@/lib/authoring/mcp-environment";
import { authoringValidationSnapshot, ideaV3SchemaDocuments, productV4SchemaDocuments, productV5SchemaDocuments } from "@/lib/authoring/mcp-contract-revision";
import { interactiveVisualGuidance } from "@/lib/authoring/interactive-visual-guidance";
import { LEGACY_DIKTAT_PDF_TOOL, MCP_TOOL_NAMING, portableMcpToolName } from "@/lib/authoring/mcp-tool-names";
import { importDiscoveryContract } from "./import-discovery-contract";
import { compactContractView, type ContractResponseOptions } from "./contract-response";
import { productV4ExecutionCapability } from "@/lib/compute/product-v4-execution";
import { PRODUCT_V4_IMPORT_ID_PATTERN } from "@/lib/bundle/product-import-id.mjs";
import {
  AUTHORING_MCP_BOOTSTRAP_PROTOCOL,
  buildPlaybookResponse,
  evaluatePlaybookCompatibility,
  getStagePlaybookManifest,
  listAllStagePlaybookManifests,
  resolveAuthoringMcpEnvironment,
  resolveAuthoringServerRevision,
  authoringMcpSkillSchema,
  authoringPlaybookStageSchema,
  clientCapabilitiesSchema,
  type AuthoringClientCapabilities,
  type AuthoringMcpSkill,
  type AuthoringPlaybookModuleKey,
  type AuthoringPlaybookStage,
  type PlaybookResponseOptions,
} from "@/lib/authoring/mcp-playbook";

export const AUTHORING_MCP_VERSION = "authoring-mcp.v1";
export const AUTHORING_MCP_MAX_SOURCE_PACK_BYTES = 64 * 1024 * 1024;
export const AUTHORING_MCP_MAX_BUNDLE_BYTES = 32 * 1024 * 1024;
export const AUTHORING_MCP_MAX_ORIGINAL_BYTES = 32 * 1024 * 1024;
export const MCP_CONNECTION_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MCP_BOOTSTRAP_TOKEN_TTL_MS = 60 * 60 * 1000;

export const authoringWorkflowSchema = z.enum(["idea_product", "quiz_bank", "reference_question_ingest"]);
export type AuthoringWorkflow = z.infer<typeof authoringWorkflowSchema>;

type SignedTokenKind = "course_choice" | "chapter_choice" | "source_file" | "source" | "run" | "bootstrap" | "connection" | "client";

type SignedTokenPayload = {
  kind: SignedTokenKind;
  issuedAt: number;
  expiresAt: number;
  [key: string]: unknown;
};

export type McpBootstrapContext = {
  actorId: string;
  sessionId: string | null;
  audience: string;
  environment: "staging" | "production" | "local";
  skill: AuthoringMcpSkill | null;
  stage: AuthoringPlaybookStage;
  bootstrapProtocol: number;
  pluginVersion: string | null;
  playbookRevision: string;
  playbookChecksum: string;
  contractRevision: string;
  contractChecksum: string;
  clientCapabilities: AuthoringClientCapabilities;
};

export type BootstrapTokenPayload = SignedTokenPayload & McpBootstrapContext & {
  kind: "bootstrap";
};

const bootstrapContextSchema = z.object({
  actorId: z.string().min(1),
  sessionId: z.string().min(1).nullable(),
  audience: z.string().min(1),
  environment: z.enum(["staging", "production", "local"]),
  skill: authoringMcpSkillSchema.nullable(),
  stage: authoringPlaybookStageSchema,
  bootstrapProtocol: z.number().int().positive(),
  pluginVersion: z.string().nullable(),
  playbookRevision: z.string().min(1),
  playbookChecksum: z.string().regex(/^[a-f0-9]{64}$/),
  contractRevision: z.string().min(1),
  contractChecksum: z.string().regex(/^[a-f0-9]{64}$/),
  clientCapabilities: clientCapabilitiesSchema,
});

function bootstrapAudience(): string {
  const identity = mcpEnvironmentIdentity();
  if (identity.environment === "local") return "urn:zyx-authoring:local";
  return identity.resource;
}

function legacyBootstrapAudience(environment: McpBootstrapContext["environment"]): string {
  if (environment === "production") return "https://www.zyxacademy.com/api/mcp/authoring";
  if (environment === "staging") return "https://staging.zyxacademy.com/api/mcp/authoring";
  return "urn:zyx-authoring:local";
}

function publicBootstrapContext(context: McpBootstrapContext | null | undefined) {
  if (!context) return null;
  const { actorId: _actorId, sessionId: _sessionId, audience: _audience, ...metadata } = context;
  return metadata;
}

type SourceTokenPayload = SignedTokenPayload & {
  kind: "source";
  checksum: string;
  packId: string;
  importId?: string | null;
  name: string;
  summary: SourcePackSummary;
  courseId?: string;
  chapterId?: string;
};

type McpSourceFileReference = {
  materialId: string;
  storageKey: string;
  courseId: string;
  chapterId?: string;
  legacyCourseId: string;
  legacyChapterId?: string;
  updatedAtMs: number;
  checksum: string | null;
};

export type McpSourceFileTokenPayload = SignedTokenPayload & McpSourceFileReference & {
  kind: "source_file";
};

type RunSourceFields = {
  sourcePackChecksum: string | null;
  sourcePackId: string | null;
  sourcePackImportId?: string | null;
  sourcePackName: string | null;
  sourcePackSummary: SourcePackSummary | null;
};

type RunTokenPayload = SignedTokenPayload & {
  kind: "run";
  runId: string;
  workflow: AuthoringWorkflow;
  courseId: string;
  chapterId: string;
  courseLabel: string;
  chapterLabel: string;
  examScope?: ExamProductScope;
  bootstrap?: McpBootstrapContext | null;
} & RunSourceFields;

export type McpConnectionTokenPayload = SignedTokenPayload & {
  kind: "connection";
  userId: string;
  sessionId: string;
  clientId: string;
  resource: string;
  scopes: string[];
};

export type McpClientPayload = SignedTokenPayload & {
  kind: "client";
  clientName: string;
  redirectUris: string[];
};

export const MCP_AUTHORING_DEFAULT_SCOPES = [
  "authoring:read",
  "authoring:stage",
  "authoring:review",
  "authoring:withdraw",
] as const;
// Publication is an explicit grant and is intentionally absent from default OAuth scopes.
export const MCP_AUTHORING_SCOPES = [...MCP_AUTHORING_DEFAULT_SCOPES, "authoring:publish"] as const;

export type SourcePackSummary = {
  packId: string;
  name: string;
  archiveChecksum: string;
  documentCount: number;
  unitCount: number;
  sectionCount: number;
  questionCount: number;
  solutionCount: number;
  quality: SourcePackQualityReport;
  documents: Array<{
    id: string;
    title: string;
    role: string;
    unitKind: string;
    expectedUnits: number;
    sectionCount: number;
    counts: ValidatedSourcePack["documents"][number]["counts"];
  }>;
};

export type SourceSummary = SourcePackSummary;

export type AuthoringWorkflowOption = {
  key: AuthoringWorkflow;
  label: string;
  description: string;
  sourcePackRequired: boolean;
  scope: ["course", "chapter"] | ["course"];
  reviewRequired: boolean;
  publicationTarget: "idea_and_product_review" | "quiz_bank_review" | "reference_question_bank";
};

const WORKFLOW_OPTIONS: readonly AuthoringWorkflowOption[] = [
  {
    key: "idea_product",
    label: "Idea dan Product Bundle",
    description: "Menyusun Idea Bundle lalu Product Bundle dari Source Pack yang sama.",
    sourcePackRequired: true,
    scope: ["course", "chapter"],
    reviewRequired: true,
    publicationTarget: "idea_and_product_review",
  },
  {
    key: "quiz_bank",
    label: "Bank soal kuis",
    description: "Menyusun draft soal yang terhubung ke Idea published, dengan atau tanpa Source Pack konteks.",
    sourcePackRequired: false,
    scope: ["course", "chapter"],
    reviewRequired: true,
    publicationTarget: "quiz_bank_review",
  },
  {
    key: "reference_question_ingest",
    label: "Soal referensi historis",
    description: "Mengimpor soal historis dari source tersimpan, mempertahankan provenance, mengaitkannya ke Idea published, dan menyimpannya sebagai published (siap dipakai pada kuis sesuai quizEligible).",
    sourcePackRequired: false,
    scope: ["course"],
    reviewRequired: false,
    publicationTarget: "reference_question_bank",
  },
];

function signingSecret(): string {
  return createHmac("sha256", resolveAuthSecret()).update("zyx-authoring-mcp.v1", "utf8").digest("hex");
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decode(value: string): unknown {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new Error("AUTHORING_MCP_TOKEN_INVALID");
  }
}

function signature(body: string): string {
  return createHmac("sha256", signingSecret()).update(body, "utf8").digest("base64url");
}

function issueToken(payload: Omit<SignedTokenPayload, "issuedAt" | "expiresAt"> & { ttlMs: number }, expiresAt?: number): string {
  const now = Date.now();
  const body = encode({
    ...payload,
    issuedAt: now,
    expiresAt: expiresAt ?? now + payload.ttlMs,
  });
  return `${body}.${signature(body)}`;
}

function verifyToken<T extends SignedTokenPayload>(token: string, expectedKind: SignedTokenKind): T {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("AUTHORING_MCP_TOKEN_INVALID");
  const expectedSignature = signature(parts[0]);
  const receivedBytes = Buffer.from(parts[1], "utf8");
  const expectedBytes = Buffer.from(expectedSignature, "utf8");
  if (receivedBytes.length !== expectedBytes.length || !timingSafeEqual(receivedBytes, expectedBytes)) {
    throw new Error("AUTHORING_MCP_TOKEN_INVALID");
  }
  const parsed = z.object({
    kind: z.string(),
    issuedAt: z.number().int().positive(),
    expiresAt: z.number().int().positive(),
  }).passthrough().safeParse(decode(parts[0]));
  if (!parsed.success || parsed.data.kind !== expectedKind || parsed.data.expiresAt <= Date.now()) {
    throw new Error(parsed.success && parsed.data.expiresAt <= Date.now() ? "AUTHORING_MCP_TOKEN_EXPIRED" : "AUTHORING_MCP_TOKEN_INVALID");
  }
  return parsed.data as T;
}

function optionToken(kind: "course_choice" | "chapter_choice", value: { courseId: string; chapterId?: string }): string {
  return issueToken({ kind, ...value, ttlMs: 60 * 60 * 1000 });
}

export function sourceSummary(sourcePack: ValidatedSourcePack, quality: SourcePackQualityReport): SourcePackSummary {
  return {
    packId: sourcePack.manifest.packId,
    name: sourcePack.manifest.name,
    archiveChecksum: sourcePack.archive.checksum,
    documentCount: sourcePack.documents.length,
    unitCount: sourcePack.documents.reduce((total, document) => total + document.expectedUnits, 0),
    sectionCount: sourcePack.documents.reduce((total, document) => total + document.sections.length, 0),
    questionCount: sourcePack.documents.reduce((total, document) => total + document.counts.questions, 0),
    solutionCount: sourcePack.documents.reduce((total, document) => total + document.counts.solutions, 0),
    quality,
    documents: sourcePack.documents.map((document) => ({
      id: document.id,
      title: document.title,
      role: document.role,
      unitKind: document.unitKind,
      expectedUnits: document.expectedUnits,
      sectionCount: document.sections.length,
      counts: document.counts,
    })),
  };
}

function decodeBase64(value: string, maxBytes: number): Uint8Array {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) throw new Error("AUTHORING_MCP_BASE64_INVALID");
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const bytes = new Uint8Array(Buffer.from(normalized, "base64"));
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) throw new Error("AUTHORING_MCP_ARTIFACT_LIMIT");
  return bytes;
}

export function listAuthoringWorkflows(): readonly AuthoringWorkflowOption[] {
  return WORKFLOW_OPTIONS;
}

export function getAuthoringWorkflow(workflow: AuthoringWorkflow): AuthoringWorkflowOption {
  const option = WORKFLOW_OPTIONS.find((item) => item.key === workflow);
  if (!option) throw new Error("AUTHORING_MCP_WORKFLOW_INVALID");
  return option;
}

export async function listMcpCourseChoices() {
  const courses = await listAuthoringCourseOptions();
  return courses.map((course) => ({
    key: optionToken("course_choice", { courseId: course.id }),
    code: course.code,
    label: course.title,
    chapterCount: course.chapters.length,
  }));
}

export async function listMcpChapterChoices(courseKey: string) {
  const coursePayload = verifyToken<SignedTokenPayload & { kind: "course_choice"; courseId: string }>(courseKey, "course_choice");
  const course = await getAuthoringCourseOption(coursePayload.courseId);
  if (!course) throw new Error("AUTHORING_MCP_COURSE_NOT_FOUND");
  return course.chapters.map((chapter) => ({
    key: optionToken("chapter_choice", { courseId: course.id, chapterId: chapter.id }),
    code: chapter.code,
    label: chapter.title,
    orderIndex: chapter.orderIndex,
  }));
}

function sourceFileEncryptionKey(): Buffer {
  return Buffer.from(signingSecret(), "hex");
}

function sealSourceFileReference(reference: McpSourceFileReference): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sourceFileEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(reference), "utf8"), cipher.final()]);
  return [iv.toString("base64url"), encrypted.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

function openSourceFileReference(value: string): McpSourceFileReference {
  try {
    const [ivValue, encryptedValue, tagValue, ...rest] = value.split(".");
    if (!ivValue || !encryptedValue || !tagValue || rest.length > 0) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", sourceFileEncryptionKey(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    return z.object({
      materialId: z.string().min(1),
      storageKey: z.string().min(1),
      courseId: z.string().min(1),
      chapterId: z.string().min(1).optional(),
      legacyCourseId: z.string().min(1),
      legacyChapterId: z.string().min(1).optional(),
      updatedAtMs: z.number().int().nonnegative(),
      checksum: z.string().nullable(),
    }).strict().parse(JSON.parse(plaintext));
  } catch {
    throw new Error("AUTHORING_MCP_TOKEN_INVALID");
  }
}

export function readMcpCatalogScope(courseKey: string, chapterKey: string): { courseId: string; chapterId: string } {
  const course = verifyToken<SignedTokenPayload & { kind: "course_choice"; courseId: string }>(courseKey, "course_choice");
  const chapter = verifyToken<SignedTokenPayload & { kind: "chapter_choice"; courseId: string; chapterId: string }>(chapterKey, "chapter_choice");
  if (course.courseId !== chapter.courseId) throw new Error("AUTHORING_MCP_SCOPE_MISMATCH");
  return { courseId: course.courseId, chapterId: chapter.chapterId };
}

export function readMcpCourseChoice(courseKey: string): { courseId: string } {
  const course = verifyToken<SignedTokenPayload & { kind: "course_choice"; courseId: string }>(courseKey, "course_choice");
  return { courseId: course.courseId };
}

export function readMcpChapterChoice(chapterKey: string): { courseId: string; chapterId: string } {
  const chapter = verifyToken<SignedTokenPayload & { kind: "chapter_choice"; courseId: string; chapterId: string }>(chapterKey, "chapter_choice");
  return { courseId: chapter.courseId, chapterId: chapter.chapterId };
}

export function issueMcpSourceFileKey(input: {
  materialId: string;
  storageKey: string;
  courseId: string;
  chapterId?: string;
  legacyCourseId: string;
  legacyChapterId?: string;
  updatedAtMs: number;
  checksum: string | null;
}): string {
  return issueToken({ kind: "source_file", reference: sealSourceFileReference(input), ttlMs: 60 * 60 * 1000 });
}

export function readMcpSourceFileKey(fileKey: string): McpSourceFileTokenPayload {
  const token = verifyToken<SignedTokenPayload & { kind: "source_file"; reference: string }>(fileKey, "source_file");
  const { reference, ...signed } = token;
  return { ...signed, ...openSourceFileReference(reference) } as McpSourceFileTokenPayload;
}

export function ingestMcpSourcePack(
  filename: string,
  contentBase64: string,
  originals?: ReadonlyMap<string, Uint8Array>,
  boundScope?: { courseId: string; chapterId: string },
  options: { issueToken?: boolean } = {},
) {
  if (!filename.trim()) throw new Error("SOURCE_PACK_FILE_REQUIRED");
  const bytes = decodeBase64(contentBase64, AUTHORING_MCP_MAX_SOURCE_PACK_BYTES);
  let sourcePack: ValidatedSourcePack;
  try {
    sourcePack = validateSourcePack(bytes);
  } catch (error) {
    const raw = error instanceof ZipSecurityError ? error.code : error instanceof Error ? error.message : "SOURCE_PACK_INVALID";
    const [code, ...details] = raw.split(":");
    return {
      ok: false as const,
      error: code,
      detail: details.join(":") || undefined,
    };
  }

  const quality = evaluateSourcePackQuality(sourcePack, originals);
  if (!quality.valid) {
    return {
      ok: false as const,
      valid: false as const,
      filename,
      quality,
      issues: quality.issues,
      next: "agent_revision" as const,
    };
  }
  const summary = sourceSummary(sourcePack, quality);
  if (options.issueToken === false) {
    return {
      ok: true as const,
      filename,
      source: summary,
      quality,
    };
  }
  const sourcePackToken = issueToken({
    kind: "source",
    checksum: sourcePack.archive.checksum,
    packId: sourcePack.manifest.packId,
    name: sourcePack.manifest.name,
    summary,
    ...(boundScope ? { courseId: boundScope.courseId, chapterId: boundScope.chapterId } : {}),
    ttlMs: 24 * 60 * 60 * 1000,
  });
  return {
    ok: true as const,
    filename,
    sourcePackToken,
    source: summary,
    quality,
  };
}

export function issueSourcePackToken(input: {
  checksum: string;
  packId: string;
  importId?: string | null;
  name: string;
  summary: SourcePackSummary;
  courseId?: string;
  chapterId?: string;
  ttlMs?: number;
}): string {
  return issueToken({
    kind: "source",
    checksum: input.checksum,
    packId: input.packId,
    ...(input.importId ? { importId: input.importId } : {}),
    name: input.name,
    summary: input.summary,
    ...(input.courseId && input.chapterId ? { courseId: input.courseId, chapterId: input.chapterId } : {}),
    ttlMs: input.ttlMs ?? 24 * 60 * 60 * 1000,
  });
}

export function readMcpSourcePackToken(sourcePackToken: string): SourceTokenPayload {
  return verifyToken<SourceTokenPayload>(sourcePackToken, "source");
}

export function readMcpSourcePackBinding(sourcePackToken: string): { courseId?: string; chapterId?: string } {
  const source = verifyToken<SourceTokenPayload>(sourcePackToken, "source");
  return { courseId: source.courseId, chapterId: source.chapterId };
}

export function matchesMcpSourceScope(
  source: { courseId?: string; chapterId?: string },
  selected: { courseId: string; chapterId: string },
): boolean {
  return (!source.courseId || source.courseId === selected.courseId)
    && (!source.chapterId || source.chapterId === selected.chapterId);
}

export function assertMcpSourceScopeBinding(
  source: Parameters<typeof matchesMcpSourceScope>[0],
  selected: Parameters<typeof matchesMcpSourceScope>[1],
): void {
  if (!matchesMcpSourceScope(source, selected)) {
    throw new Error("AUTHORING_MCP_SOURCE_SCOPE_MISMATCH");
  }
}

const WORKFLOW_ALLOWED_STAGES: Record<AuthoringWorkflow, readonly AuthoringPlaybookStage[]> = {
  idea_product: ["pipeline", "source", "idea", "product"],
  quiz_bank: ["quiz"],
  reference_question_ingest: ["reference"],
};

const OPERATION_ALLOWED_STAGES: Record<AuthoringPlaybookStage, readonly AuthoringPlaybookStage[]> = {
  common: ["common", "pipeline", "source", "idea", "product", "quiz", "reference"],
  pipeline: ["pipeline"],
  source: ["source"],
  idea: ["idea"],
  product: ["product"],
  quiz: ["quiz"],
  reference: ["reference"],
};

function workflowStaticDefinition(workflowKey: AuthoringWorkflow) {
  const workflow = getAuthoringWorkflow(workflowKey);
  const rules = workflow.key === "idea_product"
    ? [
      "Gunakan hanya Source Pack yang telah divalidasi oleh MCP.",
      "Source Pack harus dikirim bersama binary asli setiap dokumen agar originalSha256 dapat diverifikasi independen.",
      "Compatibility check harus selesai sebelum hasil dikirim untuk review.",
      "Technical quality dan content quality report harus valid tanpa issue blocking.",
      "Jika quality report gagal, revisi artifact lalu jalankan validator ulang; jangan mengubah checksum secara manual.",
      "Gunakan product-bundle.v5 untuk Artikel V5 dan Diktat V4 yang dipasangkan; flashcard_set dan flashcard dapat disertakan. Diktat V4 dan flashcard tanpa Artikel memakai product-bundle.v4. solution_collection memakai profil V5 mandiri. Entity question, solution, dan assessment_blueprint memakai workflow asesmen.",
      "Setiap contoh dalam solution_collection harus ditinjau untuk kebenaran, penalaran, provenance soal dan solusi, serta kelayakan rilis pada checksum terbaru; jawaban asesmen terlindungi tidak boleh dirilis secara implisit.",
      "Jangan membuat soal kuis Zyx atau soal referensi historis dalam Product Bundle; gunakan workflow asesmen yang sesuai.",
      "Publikasi Product belajar memerlukan admin, review dan bukti sesuai profil, serta scope publish dan checksum tepat pada tool MCP; asesmen tidak boleh dirilis lewat tool Product.",
    ]
    : workflow.key === "quiz_bank"
      ? [
        "Workflow mengunci course dan chapter; Source Pack bersifat opsional dan harus tetap tervalidasi bila digunakan.",
        "Target Idea wajib berasal dari katalog published dalam scope yang dikunci.",
        "Gunakan historical reference hanya sebagai konteks gap analysis; jangan menyalin soal historis secara verbatim.",
        "Soal baru harus origin zyx_original, memakai referenceLinks bila terinspirasi, lalu masuk review admin tanpa publish otomatis.",
        "Jangan meminta atau mengirim course ID, chapter ID, atau Idea ID internal kepada operator.",
      ]
      : [
        "Workflow berjalan pada scope course tanpa chapter dan tanpa Source Pack.",
        "Gunakan hanya source.list_reference_files untuk file kategori soal dan pembahasan_soal dalam course yang dikunci.",
        "Pertahankan wording, nomor, bagian, opsi, halaman, dan locator sumber; normalisasi hanya whitespace, Markdown, dan LaTeX yang tidak mengubah makna.",
        "Jangan membuat Idea baru, mengarang jawaban, mengoreksi sumber, menerjemahkan, atau menginfer jawaban yang tidak terbukti.",
        "Setiap soal wajib memiliki minimal satu Idea published dari course yang sama; Idea boleh berasal dari chapter berbeda.",
        "Simpan provenance jawaban dan solusi sebagai official, source_solution, zyx_generated, atau unavailable sesuai bukti yang tersedia.",
        "Submit melalui assessment.submit_reference_draft menyimpan soal historis dengan status published; soal dengan quizEligible=true langsung dapat dipakai pada perakitan kuis.",
        "Jangan meminta atau mengirim course ID, chapter ID, database ID, atau storage key kepada operator.",
      ];

  const outputs = workflow.key === "idea_product"
    ? {
      ideaBundle: {
        schemaVersion: "idea-bundle.v3",
        languageAuthoring: {
          default: ["id", "en"], field: "translations.en", fallback: "Indonesian for any omitted English field.",
          fields: { idea: ["canonicalStatement", "conciseExplanation"], difficultyMetadata: ["rationale"], learningSection: ["title", "learningObjective"], relation: ["explanation"] },
          boundary: "Review both languages against the same source. Keep source quotes, references, stable IDs, course and chapter scope, LaTeX and classifications as authored. English-only changes receive new artifact and review hashes while preserving canonical Idea dependency pins.",
          publishedReads: ["knowledge.search_ideas", "knowledge.search_course_ideas", "knowledge.get_idea", "assessment.list_ideas", "assessment.get_idea"],
        },
        discovery: importDiscoveryContract,
        revisions: flexibleRevisionContract("idea"),
        schemaDocuments: ideaV3SchemaDocuments().map(({ body: _body, ...document }) => document),
        initialDraft: {
          tool: "authoring.create_idea_draft", scope: "authoring:stage",
          requiredInputs: ["runToken", "bootstrapToken", "draftKey", "draft"],
          schemaDocument: "ideaDraftInput",
          limits: { ideas: 256, sections: 128, relations: 1024, sourceRefs: 2048, documents: 128, units: 2048, requestBytes: 524288, sourceBytes: 16777216 },
          content: "Author atomic Ideas with stable local keys, pedagogical sections, explained relations and exact quotes from the bound Source Pack (documentId and source-unit number). The server resolves source spans, stable IDs, attribution, versions, hashes and ZIP. All source units remain visible to the coverage check. Use a longer unique quote or an explicit startOffset into the LF-normalized source text for repeated quotes.",
          retry: "Keep draftKey, run token and content unchanged for a lost-response retry. Use the exact returned import and revision for later edits; this tool cannot overwrite a staged draft.",
          boundary: "Requires a validated stored Source Pack bound to this course, chapter and run. Existing atomicity, coverage, provenance, relation, admission and review gates still apply. Archive input remains supported. This tool never reviews or publishes.",
        },
        compatibleReadVersions: ["idea-bundle.v2", "idea-bundle.v3"],
        validationTool: "authoring.validate_idea_bundle",
        reviewContextTool: "authoring.get_idea_review_context",
        reviewTool: "authoring.review_idea_revision",
        publishTool: "authoring.publish_idea_bundle",
        withdrawTool: "authoring.withdraw_idea_bundle",
        withdrawRecovery: { recovery: "exact_import", omit: "runToken", requiredInputs: ["bootstrapToken", "importId", "expectedRevision"], sourcePackRequired: false, scope: "The exact published or withdrawn import and its validated course; only withdrawal uses this recovery mode." },
        reviewAndPublishRequiredInputs: ["runToken", "bootstrapToken", "importId", "expectedRevision"],
        withdrawRequiredInputs: ["bootstrapToken", "importId", "expectedRevision"],
        reviewRequired: true,
        restageReviewReset: { readTool: "authoring.get_import", readField: "import.reviewReset", acknowledgmentInput: "reviewResetFingerprint", revisionInput: "expectedRevision", retryErrors: ["IDEA_BUNDLE_REVIEW_RESET_REQUIRED", "IDEA_BUNDLE_REVIEW_RESET_STALE"], guidance: "For changed content, read counts and fingerprint for all saved reviews, explicitly acknowledge their deletion, then pass the current fingerprint. Reload and decide again if stale. An unchanged submission does not reset reviews." },
        attribution: { creatorId: "$UPLOADER", curatorId: "$APPROVING_REVIEWER" },
        creatorRule: "Archive input uses creatorId: '$UPLOADER', never an invented actor ID. The typed initialDraft input omits creatorId; the server derives the authenticated creator.",
      },
      productBundle: productBundleV3Contract(),
    }
    : workflow.key === "quiz_bank" ? {
      quizDraft: {
        schemaVersion: "question-bank-draft.v2",
        ideaCatalogTool: "assessment.list_ideas",
        ideaDetailTool: "assessment.get_idea",
        validationTool: "assessment.validate_quiz_draft",
        submitTool: "assessment.submit_quiz_draft",
        ideaLinksRequired: true,
        primaryIdeaCount: 1,
        linkedIdeaWeightRule: "At least one published Idea in the locked course and chapter, exactly one primary, and positive weights summing to 1 are required.",
        scopeGuidance: quizBankScopeGuidance(),
        visualAuthoring: interactiveVisualGuidance(),
        languageAuthoring: {
          default: ["id", "en"],
          questionField: "english",
          fields: ["prompt", "options", "explanation"],
          optionRule: "Use exactly one English entry per ordered Indonesian option. Null falls back to the matching Indonesian option.",
          editRule: "Use assessment.update_question with the current eligible draft question ID. Send the full intended overlay when provided. Omission preserves only translations whose canonical text is unchanged. Null clears the overlay.",
          gradingRule: "Keep correctIndices and acceptableAnswers canonical. Review both language versions for equivalent meaning and no answer disclosure.",
        },
        historicalReferenceBoundary: "Historical questions are read-only context for gap analysis. New quiz questions remain zyx_original and may link lineage with inspired_by, adapted_from, or derived_from.",
        draftExample: {
          schemaVersion: "question-bank-draft.v2",
          draftId: "draft-local-1",
          questions: [{
            id: "question-1",
            questionType: "multiple_choice",
            difficulty: "medium",
            cognitiveLevel: "apply",
            reasoningPattern: "direct_application",
            tags: [],
            prompt: "Tulis pertanyaan di sini.",
            options: ["Opsi A", "Opsi B", "Opsi C", "Opsi D"],
            correctIndices: [0],
            acceptableAnswers: [],
            explanation: "Tulis pembahasan di sini.",
            english: {
              prompt: "Write the question here.",
              options: ["Option A", "Option B", "Option C", "Option D"],
              explanation: "Write the explanation here.",
            },
            ideaLinks: [{ ideaId: "published-idea-id-in-locked-chapter", weight: 1, role: "primary" }],
          }],
        },
        reviewRequired: true,
        publicationTarget: "question_bank",
        initialStatus: "generated",
      },
      modularAssessment: {
        tools: {
          upsertAssessment: "authoring.upsert_assessment",
          listQuestions: "authoring.list_assessment_questions",
          upsertQuestion: "authoring.upsert_question",
          updateExplanation: "authoring.update_question_explanation",
        },
        scopes: {
          read: "authoring:read",
          write: "authoring:stage",
        },
        supportedKinds: ["quiz", "tryout"],
        languageAuthoring: {
          default: ["id", "en"],
          titleField: "titleEn",
          questionField: "english",
          fields: ["prompt", "options", "explanation"],
          editRule: "Use the observed assessment or question ID. Omit titleEn to preserve it. Pass null to clear it. Supply the full intended question overlay or omit it to retain translations of unchanged text.",
          explanationOnly: { field: "english.explanation", clearWith: { english: null } },
          readRule: "Read the existing assessment and use includeFull: true for both question languages.",
        },
        uiSdkVersion: 1,
        uiSdkBlocks: [
          "markdown",
          "steps",
          "collapsible",
          "callout",
          "image",
          "graph",
          "scene_3d",
          "interactive_visual",
          "formula_card",
        ],
        explanationPatchOps: [
          "replace_all",
          "upsert_block",
          "remove_block",
          "upsert_step",
          "remove_step",
        ],
        markdownFallback: "Auto-derived from promptUi or explanationUi when plain markdown is omitted.",
      },
    } : {
      referenceQuestionDraft: {
        schemaVersion: "reference-question-draft.v1",
        allowedSourceTools: ["source.list_reference_files", "source.read_file", "source.get_read_job"],
        allowedIdeaTools: ["knowledge.search_course_ideas", "knowledge.get_idea"],
        validationTool: "assessment.validate_reference_draft",
        submitTool: "assessment.submit_reference_draft",
        ideaLinksRequired: true,
        sameCourseAcrossChaptersAllowed: true,
        origin: "historical_reference",
        reviewRequired: false,
        publicationTarget: "reference_question_bank",
        initialStatus: "published",
        quizEligibilityRule: "Soal yang disubmit langsung berstatus published; soal dengan quizEligible=true langsung memenuhi syarat untuk perakitan kuis.",
      },
    };

  return { workflow, rules, outputs };
}

export function authoringContractSnapshot() {
  const payload = {
    version: AUTHORING_MCP_VERSION,
    toolNaming: MCP_TOOL_NAMING,
    revisions: flexibleRevisionContract(),
    agentResponses: {
      playbook: { responseMode: "compact", knownModuleChecksums: "Map each locally cached module key to its SHA-256. Matching content is omitted; bootstrap and compatibility remain fresh." },
      contract: { responseMode: "compact", productProfile: ["v4", "v5", "all"], knownViewChecksum: "Reuse only the exact returned stage/profile view. Matching documents are omitted; bootstrap and run identity remain checked." },
      imports: importDiscoveryContract,
    },
    validation: authoringValidationSnapshot(),
    workflows: WORKFLOW_OPTIONS,
    contracts: {
      idea_product: workflowStaticDefinition("idea_product"),
      quiz_bank: workflowStaticDefinition("quiz_bank"),
      reference_question_ingest: workflowStaticDefinition("reference_question_ingest"),
    },
  };
  return payload;
}

export function computeAuthoringContractDigest(payload: unknown = authoringContractSnapshot()) {
  const contractChecksum = createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
  const contractRevision = `contract-v1-${contractChecksum.slice(0, 12)}`;
  return { contractRevision, contractChecksum };
}

export function issueMcpBootstrapToken(input: {
  actorId: string;
  sessionId?: string;
  skill?: AuthoringMcpSkill | null;
  stage: AuthoringPlaybookStage;
  bootstrapProtocol?: number;
  pluginVersion?: string | null;
  clientCapabilities?: AuthoringClientCapabilities;
  playbookRevision?: string;
  playbookChecksum?: string;
  contractRevision?: string;
  contractChecksum?: string;
  environment?: "staging" | "production" | "local";
  ttlMs?: number;
}): string {
  const compatibility = evaluatePlaybookCompatibility({
    stage: input.stage,
    bootstrapProtocol: input.bootstrapProtocol,
    pluginVersion: input.pluginVersion ?? undefined,
    clientCapabilities: input.clientCapabilities,
  });
  if (compatibility.status === "incompatible") {
    throw new Error(compatibility.code);
  }
  const manifest = getStagePlaybookManifest(input.stage);
  const contractDigest = computeAuthoringContractDigest();
  return issueToken({
    kind: "bootstrap",
    actorId: input.actorId,
    sessionId: input.sessionId ?? null,
    audience: bootstrapAudience(),
    environment: input.environment ?? resolveAuthoringMcpEnvironment(),
    skill: input.skill ?? null,
    stage: input.stage,
    bootstrapProtocol: input.bootstrapProtocol ?? AUTHORING_MCP_BOOTSTRAP_PROTOCOL,
    pluginVersion: input.pluginVersion ?? null,
    playbookRevision: input.playbookRevision ?? manifest.playbookRevision,
    playbookChecksum: input.playbookChecksum ?? manifest.playbookChecksum,
    contractRevision: input.contractRevision ?? contractDigest.contractRevision,
    contractChecksum: input.contractChecksum ?? contractDigest.contractChecksum,
    clientCapabilities: input.clientCapabilities ?? {},
    ttlMs: input.ttlMs ?? MCP_BOOTSTRAP_TOKEN_TTL_MS,
  });
}

export function readMcpBootstrapToken(bootstrapToken: string): BootstrapTokenPayload {
  const token = verifyToken<BootstrapTokenPayload>(bootstrapToken, "bootstrap");
  const parsed = bootstrapContextSchema.safeParse(token);
  if (!parsed.success) throw new Error("AUTHORING_MCP_BOOTSTRAP_INVALID");
  return { kind: token.kind, issuedAt: token.issuedAt, expiresAt: token.expiresAt, ...parsed.data };
}

function verifyBootstrapIdentity(context: McpBootstrapContext, options: { actorId?: string; sessionId?: string }) {
  const parsed = bootstrapContextSchema.safeParse(context);
  if (!parsed.success) throw new Error("AUTHORING_MCP_BOOTSTRAP_INVALID");
  if (options.actorId && context.actorId !== options.actorId) throw new Error("AUTHORING_MCP_BOOTSTRAP_PRINCIPAL_MISMATCH");
  if (options.sessionId && context.sessionId !== options.sessionId) throw new Error("AUTHORING_MCP_BOOTSTRAP_SESSION_MISMATCH");
  if (context.environment !== resolveAuthoringMcpEnvironment()) throw new Error("AUTHORING_MCP_BOOTSTRAP_ENVIRONMENT_MISMATCH");
  if (context.audience !== bootstrapAudience() && context.audience !== legacyBootstrapAudience(context.environment)) throw new Error("AUTHORING_MCP_BOOTSTRAP_AUDIENCE_MISMATCH");
}

function validateBootstrapContextAgainstActiveServer(
  bootstrap: McpBootstrapContext,
  options: {
    actorId?: string;
    sessionId?: string;
    requiredStage?: AuthoringPlaybookStage;
    expectedWorkflow?: AuthoringWorkflow;
  } = {},
) {
  verifyBootstrapIdentity(bootstrap, options);
  if (options.expectedWorkflow) {
    const allowedForWorkflow = WORKFLOW_ALLOWED_STAGES[options.expectedWorkflow];
    if (!allowedForWorkflow.includes(bootstrap.stage)) {
      throw new Error("AUTHORING_MCP_BOOTSTRAP_STAGE_MISMATCH");
    }
  }
  if (options.requiredStage) {
    const allowedForStage = OPERATION_ALLOWED_STAGES[options.requiredStage];
    if (!allowedForStage.includes(bootstrap.stage)) {
      throw new Error("AUTHORING_MCP_BOOTSTRAP_STAGE_MISMATCH");
    }
    const stageCompatibility = evaluatePlaybookCompatibility({
      stage: options.requiredStage,
      bootstrapProtocol: bootstrap.bootstrapProtocol,
      pluginVersion: bootstrap.pluginVersion ?? undefined,
      clientCapabilities: bootstrap.clientCapabilities,
    });
    if (stageCompatibility.status === "incompatible") {
      throw new Error(stageCompatibility.code);
    }
  }

  const boundStageManifest = getStagePlaybookManifest(bootstrap.stage);
  if (
    bootstrap.playbookChecksum !== boundStageManifest.playbookChecksum ||
    bootstrap.playbookRevision !== boundStageManifest.playbookRevision
  ) {
    throw new Error("AUTHORING_MCP_PLAYBOOK_STALE");
  }

  const activeContract = computeAuthoringContractDigest();
  if (
    bootstrap.contractChecksum !== activeContract.contractChecksum ||
    bootstrap.contractRevision !== activeContract.contractRevision
  ) {
    throw new Error("AUTHORING_MCP_CONTRACT_STALE");
  }

  const compatibility = evaluatePlaybookCompatibility({
    stage: options.requiredStage ?? bootstrap.stage,
    bootstrapProtocol: bootstrap.bootstrapProtocol,
    pluginVersion: bootstrap.pluginVersion ?? undefined,
    clientCapabilities: bootstrap.clientCapabilities,
  });

  return {
    mode: "verified" as const,
    status: compatibility.status,
    code: compatibility.code,
    warning: compatibility.status === "warning" ? compatibility.reason : null,
    remediation: compatibility.remediation,
    bootstrap,
  };
}

export function verifyMcpExecutionBootstrap(input: {
  actorId?: string;
  sessionId?: string;
  bootstrapToken?: string;
  run?: Pick<RunTokenPayload, "workflow" | "bootstrap" | "examScope"> | null;
  requiredStage?: AuthoringPlaybookStage;
  expectedWorkflow?: AuthoringWorkflow;
  requireBoundRun?: boolean;
}) {
  if (input.run?.examScope && input.requiredStage !== "product") throw new Error("WORKFLOW_SCOPE_INVALID");
  const expectedWorkflow = input.expectedWorkflow ?? input.run?.workflow;
  let verifiedFromToken: ReturnType<typeof validateBootstrapContextAgainstActiveServer> | null = null;

  if (input.bootstrapToken) {
    const tokenPayload = readMcpBootstrapToken(input.bootstrapToken);
    const { kind: _kind, issuedAt: _issuedAt, expiresAt: _expiresAt, ...context } = tokenPayload;
    verifiedFromToken = validateBootstrapContextAgainstActiveServer(context as McpBootstrapContext, {
      actorId: input.actorId,
      sessionId: input.sessionId,
      requiredStage: input.requiredStage,
      expectedWorkflow,
    });
  }

  if (input.requireBoundRun && !input.run?.bootstrap) throw new Error("AUTHORING_MCP_LEGACY_RUN_RESTART_REQUIRED");

  if (input.run?.bootstrap) {
    verifyBootstrapIdentity(input.run.bootstrap, input);
    if (verifiedFromToken) return verifiedFromToken;
    const verifiedFromRun = validateBootstrapContextAgainstActiveServer(input.run.bootstrap, {
      actorId: input.actorId,
      sessionId: input.sessionId,
      requiredStage: verifiedFromToken ? undefined : input.requiredStage,
      expectedWorkflow,
    });
    return verifiedFromToken ?? verifiedFromRun;
  }

  if (verifiedFromToken) {
    return verifiedFromToken;
  }

  return {
    mode: "legacy" as const,
    status: "warning" as const,
    code: "AUTHORING_MCP_LEGACY_BOOTSTRAP_OMITTED" as const,
    warning: "Bootstrap context omitted; legacy transition mode is active. Call workflow.get_playbook before authoring.",
    remediation: "Call workflow.get_playbook and pass bootstrapToken to workflow.start and mutation tools.",
    bootstrap: null,
  };
}

type McpPlaybookRequest = {
  actorId: string;
  sessionId?: string;
  skill?: AuthoringMcpSkill;
  stage?: AuthoringPlaybookStage;
  modules?: readonly AuthoringPlaybookModuleKey[];
  bootstrapProtocol?: number;
  pluginVersion?: string;
  clientCapabilities?: AuthoringClientCapabilities;
  runToken?: string;
  expectedPlaybookRevision?: string;
} & PlaybookResponseOptions;
type McpPlaybookResponse = ReturnType<typeof getMcpPlaybookInternal>;
export function getMcpPlaybook(input: McpPlaybookRequest & { responseMode: "compact" }): Extract<McpPlaybookResponse, { responseMode: "compact" }>;
export function getMcpPlaybook(input: McpPlaybookRequest & { responseMode?: "full" }): Extract<McpPlaybookResponse, { instructionsMarkdown: string }>;
export function getMcpPlaybook(input: McpPlaybookRequest): McpPlaybookResponse;
export function getMcpPlaybook(input: McpPlaybookRequest): McpPlaybookResponse {
  return getMcpPlaybookInternal(input);
}

function getMcpPlaybookInternal(input: McpPlaybookRequest) {
  const playbook = buildPlaybookResponse({
    skill: input.skill,
    stage: input.stage,
    modules: input.modules,
    bootstrapProtocol: input.bootstrapProtocol,
    pluginVersion: input.pluginVersion,
    clientCapabilities: input.clientCapabilities,
    expectedPlaybookRevision: input.expectedPlaybookRevision,
    responseMode: input.responseMode,
    knownModuleChecksums: input.knownModuleChecksums,
  });
  const contractDigest = computeAuthoringContractDigest();

  let runDiagnostics: {
    runId: string;
    workflow: AuthoringWorkflow;
    bootstrapBound: boolean;
    playbookFresh: boolean;
    contractFresh: boolean;
    refreshRequired: boolean;
  } | null = null;

  if (input.runToken) {
    const run = readMcpRunToken(input.runToken);
    if (run.bootstrap) {
      verifyBootstrapIdentity(run.bootstrap, input);
      const boundStageManifest = getStagePlaybookManifest(run.bootstrap.stage);
      const playbookFresh =
        run.bootstrap.playbookChecksum === boundStageManifest.playbookChecksum &&
        run.bootstrap.playbookRevision === boundStageManifest.playbookRevision;
      const contractFresh =
        run.bootstrap.contractChecksum === contractDigest.contractChecksum &&
        run.bootstrap.contractRevision === contractDigest.contractRevision;
      runDiagnostics = {
        runId: run.runId,
        workflow: run.workflow,
        bootstrapBound: true,
        playbookFresh,
        contractFresh,
        refreshRequired: !playbookFresh || !contractFresh,
      };
    } else {
      runDiagnostics = {
        runId: run.runId,
        workflow: run.workflow,
        bootstrapBound: false,
        playbookFresh: true,
        contractFresh: true,
        refreshRequired: false,
      };
    }
  }

  const compatible = playbook.compatibility.status !== "incompatible";
  const bootstrapToken = compatible
    ? issueMcpBootstrapToken({
        actorId: input.actorId,
        sessionId: input.sessionId,
        skill: playbook.skill ?? undefined,
        stage: playbook.stage,
        bootstrapProtocol: playbook.bootstrapProtocol,
        pluginVersion: playbook.pluginVersion,
        clientCapabilities: input.clientCapabilities,
        playbookRevision: playbook.playbookRevision,
        playbookChecksum: playbook.playbookChecksum,
        contractRevision: contractDigest.contractRevision,
        contractChecksum: contractDigest.contractChecksum,
        environment: playbook.environment,
      })
    : null;

  return {
    ok: compatible,
    ...playbook,
    toolNaming: MCP_TOOL_NAMING,
    contractRevision: contractDigest.contractRevision,
    contractChecksum: contractDigest.contractChecksum,
    bootstrapToken,
    runDiagnostics,
    next: !compatible
      ? ["remediate_client_compatibility"]
      : playbook.stage === "source"
        ? ["catalog.list_courses", "catalog.list_chapters", "source.list_packs", "source.list_files", "source.read_file", "source.get_read_job", "source.ingest"]
        : ["catalog.list_courses", "catalog.list_chapters", "workflow.start", "workflow.get_contract"],
  };
}

export async function startAuthoringWorkflow(input: {
  workflow: AuthoringWorkflow;
  sourcePackToken?: string;
  courseKey: string;
  chapterKey?: string;
  examScope?: z.infer<typeof examWorkflowSelectionSchema>;
  bootstrapToken?: string;
  actorId?: string;
  sessionId?: string;
}) {
  const workflow = getAuthoringWorkflow(input.workflow);
  const bootstrapCheck = verifyMcpExecutionBootstrap({
    actorId: input.actorId,
    sessionId: input.sessionId,
    bootstrapToken: input.bootstrapToken,
    expectedWorkflow: workflow.key,
    ...(input.examScope ? { requiredStage: "product" as const } : {}),
  });
  const courseChoice = verifyToken<SignedTokenPayload & { kind: "course_choice"; courseId: string }>(input.courseKey, "course_choice");
  if (input.examScope) {
    if (workflow.key !== "idea_product" || input.chapterKey || input.sourcePackToken || bootstrapCheck.mode !== "verified") throw new Error("WORKFLOW_SCOPE_INVALID");
    const selection = examWorkflowSelectionSchema.parse(input.examScope);
    const course = await getAuthoringCourseOption(courseChoice.courseId);
    if (!course) throw new Error("AUTHORING_MCP_COURSE_NOT_FOUND");
    const chapterIds = selection.chapterKeys.map(key => {
      const option = verifyToken<SignedTokenPayload & { kind: "chapter_choice"; courseId: string; chapterId: string }>(key, "chapter_choice");
      if (option.courseId !== course.id) throw new Error("AUTHORING_MCP_SCOPE_MISMATCH");
      if (!course.chapters.some(chapter => chapter.id === option.chapterId)) throw new Error("AUTHORING_MCP_CHAPTER_NOT_FOUND");
      return option.chapterId;
    });
    const examScope = { exam: selection.exam, chapterIds };
    if (new Set(chapterIds).size !== chapterIds.length) throw new Error("PRODUCT_EXAM_SCOPE_INVALID");
    const runId = `mcp-run-${randomUUID()}`;
    const runToken = issueMcpRunToken({ runId, courseId: course.id, courseLabel: course.title, chapterId: chapterIds[0], examScope, bootstrap: bootstrapCheck.bootstrap });
    return { runToken, runId, workflow: { ...workflow, sourcePackRequired: false }, source: null, scope: { course: course.title, examScope }, next: ["workflow.get_contract", "knowledge.search_course_ideas", "authoring.create_product_draft"] };
  }
  if (workflow.key === "reference_question_ingest") {
    if (input.chapterKey || input.sourcePackToken) throw new Error("WORKFLOW_SCOPE_INVALID");
    const course = await getAuthoringCourseOption(courseChoice.courseId);
    if (!course) throw new Error("AUTHORING_MCP_COURSE_NOT_FOUND");
    const runId = `mcp-run-${randomUUID()}`;
    const runToken = issueToken({
      kind: "run",
      runId,
      workflow: workflow.key,
      courseId: course.id,
      courseLabel: course.title,
      sourcePackChecksum: null,
      sourcePackId: null,
      sourcePackImportId: null,
      sourcePackName: null,
      sourcePackSummary: null,
      bootstrap: bootstrapCheck.bootstrap,
      ttlMs: 7 * 24 * 60 * 60 * 1000,
    });
    return {
      runToken,
      runId,
      workflow,
      scope: { course: course.title },
      source: null,
      compatibility: {
        mode: bootstrapCheck.mode,
        status: bootstrapCheck.status,
        code: bootstrapCheck.code,
        warning: bootstrapCheck.warning,
        remediation: bootstrapCheck.remediation,
        playbookRevision: bootstrapCheck.bootstrap?.playbookRevision ?? null,
        playbookChecksum: bootstrapCheck.bootstrap?.playbookChecksum ?? null,
        contractRevision: bootstrapCheck.bootstrap?.contractRevision ?? computeAuthoringContractDigest().contractRevision,
        contractChecksum: bootstrapCheck.bootstrap?.contractChecksum ?? computeAuthoringContractDigest().contractChecksum,
      },
      next: [
        "source.list_reference_files",
        "source.read_file",
        "source.get_read_job",
        "knowledge.search_course_ideas",
        "knowledge.get_idea",
        "assessment.validate_reference_draft",
        "assessment.submit_reference_draft",
        "assessment.list_reference_questions",
        "assessment.get_reference_question",
      ],
    };
  }
  if (!input.chapterKey) throw new Error("AUTHORING_MCP_CHAPTER_REQUIRED");
  const chapterChoice = verifyToken<SignedTokenPayload & { kind: "chapter_choice"; courseId: string; chapterId: string }>(input.chapterKey, "chapter_choice");
  if (chapterChoice.courseId !== courseChoice.courseId) throw new Error("AUTHORING_MCP_SCOPE_MISMATCH");
  let source: Pick<SourceTokenPayload, "checksum" | "packId" | "importId" | "name" | "summary" | "courseId" | "chapterId"> | null = null;
  if (input.sourcePackToken) {
    source = verifyToken<SourceTokenPayload>(input.sourcePackToken, "source");
    assertMcpSourceScopeBinding(source, { courseId: courseChoice.courseId, chapterId: chapterChoice.chapterId });
  } else if (workflow.sourcePackRequired) {
    throw new Error("AUTHORING_MCP_SOURCE_PACK_REQUIRED");
  }

  const course = await getAuthoringCourseOption(courseChoice.courseId);
  if (!course) throw new Error("AUTHORING_MCP_COURSE_NOT_FOUND");
  const chapter = course.chapters.find((item) => item.id === chapterChoice.chapterId);
  if (!chapter) throw new Error("AUTHORING_MCP_CHAPTER_NOT_FOUND");
  const runId = `mcp-run-${randomUUID()}`;
  const runToken = issueToken({
    kind: "run",
    runId,
    workflow: workflow.key,
    courseId: course.id,
    chapterId: chapter.id,
    courseLabel: course.title,
    chapterLabel: chapter.title,
    sourcePackChecksum: source?.checksum ?? null,
    sourcePackId: source?.packId ?? null,
    sourcePackImportId: source?.importId ?? null,
    sourcePackName: source?.name ?? null,
    sourcePackSummary: source?.summary ?? null,
    bootstrap: bootstrapCheck.bootstrap,
    ttlMs: 7 * 24 * 60 * 60 * 1000,
  });
  return {
    runToken,
    runId,
    workflow,
    scope: { course: course.title, chapter: chapter.title },
    source: source
      ? {
          ...(source.importId ? { importId: source.importId } : {}),
          packId: source.packId,
          name: source.name,
          checksum: source.checksum,
        }
      : null,
    compatibility: {
      mode: bootstrapCheck.mode,
      status: bootstrapCheck.status,
      code: bootstrapCheck.code,
      warning: bootstrapCheck.warning,
      remediation: bootstrapCheck.remediation,
      playbookRevision: bootstrapCheck.bootstrap?.playbookRevision ?? null,
      playbookChecksum: bootstrapCheck.bootstrap?.playbookChecksum ?? null,
      contractRevision: bootstrapCheck.bootstrap?.contractRevision ?? computeAuthoringContractDigest().contractRevision,
      contractChecksum: bootstrapCheck.bootstrap?.contractChecksum ?? computeAuthoringContractDigest().contractChecksum,
    },
    next: workflow.key === "idea_product"
      ? ["authoring.create_idea_draft", "authoring.validate_idea_bundle", "authoring.submit_idea_bundle", "authoring.create_product_draft", "authoring.validate_product_bundle", "authoring.submit_product_bundle"]
      : [
        "assessment.list_ideas",
        "assessment.get_idea",
        "assessment.list_questions",
        "assessment.get_question",
        "assessment.list_reference_questions",
        "assessment.get_reference_question",
        "assessment.validate_quiz_draft",
        "assessment.submit_quiz_draft",
      ],
  };
}

export function readMcpRunToken(runToken: string): RunTokenPayload {
  return verifyToken<RunTokenPayload>(runToken, "run");
}

export function issueMcpRunToken(input: {
  runId?: string;
  workflow?: AuthoringWorkflow;
  courseId: string;
  chapterId?: string;
  examScope?: ExamProductScope;
  courseLabel?: string;
  chapterLabel?: string;
  sourcePackChecksum?: string | null;
  sourcePackId?: string | null;
  sourcePackImportId?: string | null;
  sourcePackName?: string | null;
  sourcePackSummary?: string | null;
  bootstrap?: McpBootstrapContext | null;
  ttlMs?: number;
}): string {
  const workflow = input.workflow ?? "idea_product";
  if (input.examScope && (workflow !== "idea_product" || input.examScope.chapterIds[0] !== input.chapterId || input.sourcePackId || input.sourcePackImportId)) throw new Error("WORKFLOW_SCOPE_INVALID");
  if (workflow !== "reference_question_ingest" && !input.chapterId) throw new Error("AUTHORING_MCP_CHAPTER_REQUIRED");
  if (workflow === "reference_question_ingest" && input.chapterId) throw new Error("WORKFLOW_SCOPE_INVALID");
  return issueToken({
    kind: "run",
    runId: input.runId ?? `mcp-run-${randomUUID()}`,
    workflow,
    courseId: input.courseId,
    ...(input.chapterId ? { chapterId: input.chapterId } : {}),
    courseLabel: input.courseLabel ?? input.courseId,
    ...(input.examScope ? { examScope: input.examScope } : {}),
    ...(input.chapterLabel || input.chapterId ? { chapterLabel: input.chapterLabel ?? input.chapterId } : {}),
    sourcePackChecksum: input.sourcePackChecksum ?? null,
    sourcePackId: input.sourcePackId ?? null,
    sourcePackImportId: input.sourcePackImportId ?? null,
    sourcePackName: input.sourcePackName ?? null,
    sourcePackSummary: input.sourcePackSummary ?? null,
    ...(input.bootstrap !== undefined ? { bootstrap: input.bootstrap } : {}),
    ttlMs: input.ttlMs ?? 7 * 24 * 60 * 60 * 1000,
  });
}

export function issueMcpConnectionToken(input: {
  userId: string;
  sessionId: string;
  clientId: string;
  resource: string;
  scopes: readonly string[];
  ttlSeconds?: number;
}) {
  return issueToken({
    kind: "connection",
    userId: input.userId,
    sessionId: input.sessionId,
    clientId: input.clientId,
    resource: input.resource,
    scopes: [...input.scopes],
    ttlMs: (input.ttlSeconds ?? MCP_CONNECTION_TOKEN_TTL_SECONDS) * 1000,
  });
}

export function readMcpConnectionToken(token: string): McpConnectionTokenPayload {
  return verifyToken<McpConnectionTokenPayload>(token, "connection");
}

export function issueMcpClientId(input: { clientName?: string; redirectUris: readonly string[] }): string {
  return issueToken({
    kind: "client",
    clientName: input.clientName?.trim() || "MCP client",
    redirectUris: [...input.redirectUris],
    ttlMs: 365 * 24 * 60 * 60 * 1000,
  });
}

export function readMcpClientId(clientId: string): McpClientPayload {
  return verifyToken<McpClientPayload>(clientId, "client");
}

export function publicMcpRun(runToken: string, principal: { actorId?: string; sessionId?: string } = {}) {
  const run = readMcpRunToken(runToken);
  if (run.bootstrap) verifyBootstrapIdentity(run.bootstrap, principal);
  const activeContract = computeAuthoringContractDigest();
  let compatibility: {
    mode: "verified" | "legacy";
    playbookFresh: boolean;
    contractFresh: boolean;
    refreshRequired: boolean;
    boundPlaybookRevision: string | null;
    boundPlaybookChecksum: string | null;
    activePlaybookRevision: string | null;
    activePlaybookChecksum: string | null;
    boundContractRevision: string | null;
    boundContractChecksum: string | null;
    activeContractRevision: string;
    activeContractChecksum: string;
  };

  if (run.bootstrap) {
    const activeStageManifest = getStagePlaybookManifest(run.bootstrap.stage);
    const playbookFresh =
      run.bootstrap.playbookChecksum === activeStageManifest.playbookChecksum &&
      run.bootstrap.playbookRevision === activeStageManifest.playbookRevision;
    const contractFresh =
      run.bootstrap.contractChecksum === activeContract.contractChecksum &&
      run.bootstrap.contractRevision === activeContract.contractRevision;
    compatibility = {
      mode: "verified",
      playbookFresh,
      contractFresh,
      refreshRequired: !playbookFresh || !contractFresh,
      boundPlaybookRevision: run.bootstrap.playbookRevision,
      boundPlaybookChecksum: run.bootstrap.playbookChecksum,
      activePlaybookRevision: activeStageManifest.playbookRevision,
      activePlaybookChecksum: activeStageManifest.playbookChecksum,
      boundContractRevision: run.bootstrap.contractRevision,
      boundContractChecksum: run.bootstrap.contractChecksum,
      activeContractRevision: activeContract.contractRevision,
      activeContractChecksum: activeContract.contractChecksum,
    };
  } else {
    compatibility = {
      mode: "legacy",
      playbookFresh: true,
      contractFresh: true,
      refreshRequired: false,
      boundPlaybookRevision: null,
      boundPlaybookChecksum: null,
      activePlaybookRevision: null,
      activePlaybookChecksum: null,
      boundContractRevision: null,
      boundContractChecksum: null,
      activeContractRevision: activeContract.contractRevision,
      activeContractChecksum: activeContract.contractChecksum,
    };
  }

  return {
    runId: run.runId,
    workflow: run.examScope ? { ...getAuthoringWorkflow(run.workflow), sourcePackRequired: false } : getAuthoringWorkflow(run.workflow),
    scope: run.examScope ? { course: run.courseLabel, examScope: run.examScope } : run.chapterLabel ? { course: run.courseLabel, chapter: run.chapterLabel } : { course: run.courseLabel },
    source: run.sourcePackId
      ? {
        ...(run.sourcePackImportId ? { importId: run.sourcePackImportId } : {}),
        packId: run.sourcePackId,
        name: run.sourcePackName,
        checksum: run.sourcePackChecksum,
        summary: run.sourcePackSummary,
      }
      : null,
    bootstrap: publicBootstrapContext(run.bootstrap),
    compatibility,
  };
}

export function quizBankScopeGuidance() {
  return {
    difficulty: ["easy", "medium", "hard"],
    cognitiveLevel: ["remember", "understand", "apply", "analyze", "evaluate", "create"],
    questionType: ["multiple_choice", "multiple_choices", "short_answer", "essay"],
    ideaRole: ["primary", "supporting", "required"],
    linkingPolicy: {
      required: true,
      primaryCount: 1,
      weightRule: "Setiap soal wajib memiliki minimal satu Idea dan tepat satu primary, dengan bobot positif berjumlah tepat 1.",
      scopeRule: "Idea yang dirujuk wajib published, satu mata kuliah, dan satu bab dengan run yang dikunci.",
    },
    tagsRule: "Tag bebas berupa string singkat; gunakan huruf kecil dan konsisten, misalnya nama subtopik bab.",
    catalogTool: "assessment.list_ideas",
    detailTool: "assessment.get_idea",
    historicalReferenceTools: {
      listTool: "assessment.list_reference_questions",
      detailTool: "assessment.get_reference_question",
      listLimit: { default: 10, maximum: 10 },
      detailLimit: { maximumPerIdea: 5 },
      lineageRoles: ["inspired_by", "adapted_from", "derived_from"],
      procedure: [
        "Kunci target Idea published dalam scope chapter.",
        "Baca bank soal Zyx original yang sudah ada.",
        "Cari maksimal 10 historical reference per Idea, lalu baca maksimal 5 detail yang relevan.",
        "Gunakan hasil itu untuk gap analysis, bukan untuk menyalin verbatim ke bank soal Zyx.",
        "Soal original yang terinspirasi harus menyimpan referenceLinks dengan role dan tetap origin zyx_original.",
      ],
    },
    coverageHint: "Setiap Idea pada katalog sebaiknya dicover minimal satu soal; MCP melaporkan gap sebagai warning.",
  };
}

export function flexibleRevisionContract(kind?: "idea" | "product") {
  return {
    schemaVersion: "authoring-revisions.v1",
    supportedKinds: kind ? [kind] : ["idea", "product"],
    minimumBundleVersion: kind === "idea" ? 2 : 3,
    ...(kind !== "product" ? { ideaEdits: {
      profiles: { "idea-bundle.v3": "stable-ID edits", "idea-bundle.v2": "English presentation edits" },
      translationExample: { op: "set", target: { entityType: "idea", entityId: "idea-id" }, field: "translations", value: { en: { canonicalStatement: "A constant velocity has zero acceleration." } } },
      review: "Read both languages at the new checksum. Continue through exact-revision review and publication with the existing stage, review and publish grants.",
    } } : {}),
    sourcePackRequired: false,
    runTokenRequired: false,
    verificationExecution: "Context and draft responses issue a fresh principal/session-bound runToken for the persisted stagingRunId and artifact scope. Full learning draft context supplies reviewContext.verificationContentHash for verify_product_bundle. Use purpose logic first and purpose pdf separately when the draft includes a Diktat. Renewing the run token preserves current evidence.",
    bootstrapRequired: true,
    bootstrapScope: "Fresh matching Idea/Product stage, bound to the current principal, session, environment and server contract. Mixed releases supply bootstrapTokens for every referenced kind.",
    tools: {
      context: "authoring.get_edit_context", create: "authoring.create_revision", patch: "authoring.patch_revision",
      plan: "authoring.plan_release", prepareVerification: "authoring.prepare_revision_verification", review: "authoring.review_revision", publish: "authoring.publish_release",
      history: "authoring.list_revisions", restore: "authoring.restore_revision",
    },
    prospectiveVerification: "When a mixed release changes Idea references needed by learning Product verification, call authoring.prepare_revision_verification explicitly with stage scope and exact entries. Its server attestation binds those immutable candidates; authoring.plan_release does not write attestations. Then use the runToken from get_edit_context for that exact draft. Preparation reports logic and PDF execution configuration; read actual attempt evidence before review.",
    toolSequence: ["authoring.get_edit_context", "authoring.create_revision", "authoring.patch_revision", "authoring.plan_release", "authoring.review_revision", "authoring.plan_release", "authoring.publish_release"],
    scopes: { read: "authoring:read", edit: "authoring:stage", review: "authoring:review", publish: "authoring:publish" },
    patch: { operations: ["set", "add", "remove", "move", ...(kind !== "idea" ? ["upgrade_article_v5"] : [])], target: ["entityType", "entityId", "sectionId", "blockId", "itemId", "unitId"], stableIdsOnly: true, numericArrayPaths: false, nestedSelectors: "steps[step-id].reasonMarkdown selects a stable nested item; selectors are never numeric offsets. Nested IDs use letters, digits, underscore, colon or hyphen. Replace the enclosing typed array for other valid IDs.", identityAndHashes: "Server managed. Actor IDs, scope, checksum and generation hashes cannot be supplied as edits." },
    limits: { operations: 128, releaseEntries: 16, entityIds: 256, requestBytes: 524288 },
    createRequiredInputs: ["kind", "baseImportId", "expectedRevision", "bootstrapToken"],
    patchRequiredInputs: ["kind", "importId", "expectedRevision", "bootstrapToken", "operations"],
    ...(kind !== "idea" ? {
      productEdits: {
        discovery: "Use authoring.list_imports with bundleType product, responseMode compact, courseId, chapterId and headsOnly true. Get the exact import/revision and target contents with authoring.get_edit_context before forking.",
        paths: [
          { target: { entityType: "article", entityId: "article-id", sectionId: "section-id" }, field: "learningObjective", op: "set", value: "Explain the role of the parameter." },
          { target: { entityType: "article", entityId: "article-id", sectionId: "section-id", blockId: "investigation-id" }, field: "parts[prediction-id].markdown", op: "set", value: "Predict the effect of increasing the parameter." },
          { target: { entityType: "article", entityId: "article-id" }, field: "visuals[scene-id].label", op: "set", value: "Changes in the 3D model" },
          { target: { entityType: "diktat", entityId: "diktat-id", unitId: "unit-id" }, field: "parts[pin-id].visualId", op: "set", value: "scene-id" },
        ],
        boundary: "Add, replace or remove a typed visual at visuals[visual-id], including learning_ui with scene_3d. Read capabilities.learning_ui.scene_3d and the visual schema for supported fields. Linked Diktats use the Article registry; standalone Diktats can own visuals. Apply registry and pin changes in one patch. The server generates staticSnapshot, projections, and dependency hashes. Use set with sections, units or parts for a whole typed array, preserving existing stable IDs. Keep a guided investigation's four parts in order.",
      },
      chapterArticleUpgrade: {
        operation: { op: "upgrade_article_v5", target: { entityType: "article", entityId: "article-id" } },
        eligible: "Start from the live Product V4 head or a never-published V4 draft with one Article V4, zero or one linked Diktat V4, and any number of standalone Diktats V4 in the same chapter. Existing standalone Diktats retain their stable IDs and remain standalone. Existing cards, sets and their dependency pins must stay identical. A withdrawn base blocks the upgrade. External dependency pins to any retiring edition block release, including pins in other candidates in the same release.",
        staging: "Fork the exact import. When using entityIds, include the Article and any Diktat you plan to edit. Send the upgrade operation and a valid guided_investigation in the same patch, along with any Diktat unit or visual changes. The server changes the envelope and Article schema, advances the existing reading editions, and preserves the revision root and stable product IDs.",
        release: "Verify current logic and request PDF separately when a Diktat is present. Review the successor, then use plan_release and publish_release. The transaction retires the V4 publication, preserves reader links for the Article and every superseded Diktat, and keeps older Article progress as history. Only exact unchanged prose earns section display credit. Cross-profile restoration is blocked.",
      },
      v3ReleaseCutover: {
        candidate: "Use a chapter product-bundle.v5 revision with Article V5 and optional Diktat V4. Fork the exact staged archive or upgrade a separate, unpublished V4 draft. Preserve the V3 reading stable IDs at strictly higher, unoccupied edition versions and carry the predecessor's other products and dependencies forward.",
        planning: "Without a live head in the candidate's own lineage, plan_release resolves one matching published V3 import in the same course and chapter. If multiple match, point replacesImportId at the intended predecessor. With this selector, supply exactly one eligible Product candidate. Check replaces.importId, replaces.sha256, withdrawals and aliases before requesting publication.",
        evidence: "Complete current logic and independent pedagogic and section review. In review_revision evidence.readerBrowserReview, give separate desktop and mobile observations from the browser for the exact Article revision (20 to 2000 characters each). Complete trusted purpose pdf with Fly for every included Diktat.",
        publication: "With explicit publication authority, use publish_release with the exact entries, latest expectedPlanHash and the same replacesImportId if supplied. Alias collisions block planning and publication. The transaction rechecks the live predecessor, publishes the candidate, withdraws the V3 import and installs reader and PDF aliases. Outstanding drafts in the retired V3 lineage are blocked by REVISION_V3_LINEAGE_SUPERSEDED. Pilot drafts marked CHAPTER_MIGRATION_RELEASE_NOT_ENABLED stay quarantined.",
      },
      legacyDiktatPdf: {
        tool: LEGACY_DIKTAT_PDF_TOOL, callName: portableMcpToolName(LEGACY_DIKTAT_PDF_TOOL), scopes: ["authoring:read", "authoring:stage"],
        input: ["importId", "expectedRevision", "productId", "bootstrapToken", "runToken", "requestId"],
        boundary: "An active authorized admin can queue the official linked Diktat PDF only for an exact Product V3 chapter revision draft. get_edit_context supplies the current runToken; productId is the stable Diktat ID. Use the same UUID after an uncertain result. An accepted request is not proof or approval; read exact readiness and plan_release before publishing separately. V4 and V5 learning profiles use trusted PDF verification.",
      },
      derivedContentReviews: {
        input: "Optional derivedContentReviews on patch_revision: 1..100 entries {entityId, sourceArticleId, expectedArticleHash, unitIds, notes}. The hash is the current 64-character lowercase SHA-256; unitIds are 1..100 unique stable IDs; notes are 20..2000 trimmed characters. operations may be empty when reviews are present.",
        permission: "Requires authoring:review as well as authoring:stage. The actor explicitly confirms the selected derived units against the exact current Article hash; other stale units remain blocked. Normal verification and release review still apply.",
      },
      refreshPrintEvidence: {
        input: "For V4 and V5 learning Product revisions, patch_revision accepts refreshPrintEvidence:true with operations:[] and no derivedContentReviews. Do not combine this recovery with content edits.",
        behavior: "The server rechecks reusable print proof in the selected or derived scope. Proven unchanged Diktats keep their version; missing or invalid proof advances only the affected print versions, without changing prose. Valid proof can return a no-op with the same import/revision. A successor still needs current verification and release review.",
        result: "impact.printVersionReuse reports preservedEntityIds, advancedEntityIds and reason verified/proof_missing/runtime_unavailable. Continue only with the identity returned by the successful operation.",
      },
    } : {}),
    releaseRequiredInputs: ["entries", "bootstrapTokens"],
    publishRequiredInputs: ["entries", "bootstrapTokens", "expectedPlanHash"],
    releaseManifest: "References exact Idea/Product imports and revisions, including V3/V4/V5 together. Per-profile ZIP validation and evidence remain intact; this is not a mixed-schema archive.",
    review: "Read each current reviewContext. Supply its explicit profile-specific evidence. To reuse unchanged units explicitly, send evidence.reuseUnchanged=true and evidence.reuseToken from the last-read context.reviewReuse alongside the final decision and new decisions for changed units. The service recomputes same-reviewer applicability and rejects a stale reuse token; changed parent, source or provenance context can require broader review. The Article rubric and current learning logic receipt remain explicit. Approval is never inferred from a successful edit.",
    publication: "An explicit authorized admin release rechecks the observed plan, revisions, dependencies, own review, trusted learning verification and standalone collection item decisions in one transaction. Any blocker preserves the previous live content.",
    restore: "Read history and the current live context, then supply historicalImportId/expectedRevision and currentImportId/currentRevision. Restoration creates a new reviewable draft, never rewrites history or implicitly publishes.",
    immutableDrafts: "Each accepted patch returns a successor importId and revision. Continue with that returned identity; earlier draft snapshots and their review audit remain immutable.",
    responseModes: {
      default: "full", supported: ["full", "compact"],
      tools: ["authoring.get_edit_context", "authoring.create_revision", "authoring.patch_revision", "authoring.restore_revision"],
      compact: "Returns identity, execution token and bounded impact without the bundle. Review and publication readiness are explicitly not evaluated. Request full context and plan_release at the review/release boundary.",
      target: "get_edit_context accepts target={entityType,entityId,sectionId?,blockId?,itemId?,unitId?} to read exactly one stable unit. Parent IDs must match. Use unitId for a Diktat unit, without sectionId, blockId or itemId. Patch its parts with stable selectors such as parts[part-id].markdown. A targeted read also defers full review/readiness, regardless of responseMode.",
    },
    failureDiagnostics: "Additive category, retryable, nextAction and bounded diagnostics distinguish content, conflict, runtime and permission failures. Existing error codes and OAuth challenges remain. A retryable runtime failure requires checking operation status before retrying the same identity; never replace the revision or rewrite content automatically.",
    recovery: "Read returned current revision, blockers and nextActions after conflicts. Resume durable drafts with a fresh session-bound bootstrap, without run adoption or a replacement Source Pack.",
    websiteRequired: false,
  };
}

export function productBundleV3Contract() {
  const execution = productV4ExecutionCapability("logic");
  const pdfExecution = productV4ExecutionCapability("pdf");
  const learning = { schemaVersion: "product-bundle.v5", articleSchemaVersion: "article.v5", orderedPartKinds: ["markdown", "math_unit", "visual_ref", "worked_example"], publicationReady: "requires the current logic receipt, anchored semantic review, explicit decisions for present Article sections, and exact canonical PDF bytes with current lineage only for present Diktats; screenshots and visual inspection are not publication gates", scopedSymbolDefinitions: true,
      schemaDocuments: productV4SchemaDocuments().map(({ body: _body, ...document }) => document),
      schemaRetrieval: "GET each path on the same origin as this MCP endpoint. Public type definitions only, no credentials required. Verify the SHA-256 of the response bytes; on 409 refresh the playbook and contract. product is the shared structural entity schema; apply the selected learning profile and semantic rules below and use authoring.validate_product_bundle for final validation.",
      semanticRules: {
        envelope: "Use product-bundle.v5 with article.v5. Include diktat.v4, flashcard_set and flashcard when requested. Diktat V4 and flashcards without an Article use product-bundle.v4. Keep article.v4 and product-bundle.v4 together for compatibility.",
        article: "Require nonempty sections, empty top-level blocks, and nonempty ordered parts in every section block. Part, relation and worked-step IDs are unique across the Article. A supplied contentMarkdown must equal the projection derived from parts; omit it to let the server derive it.",
        mathematics: "Each math_unit has meaningMarkdown and exactly one of latex or relations. Cases require conditionLatex for each relation. symbolRefs resolve within that math_unit. Use explicit math delimiters in prose and scientific multiplication by powers of ten, never numeric e notation.",
        references: "visual_ref.visualId resolves in the Article visuals registry. focusRefs resolve to Article elements. Worked-step sourceElementRefs resolve to previously available elements, not forward references.",
        visuals: "Use the visual schema for the exact family, parameters, controls and bindings. Renderer-owned behavior only; no executable code or persistent remote image URLs. Logic verification checks supported models, domains and references without browser captures. Existing assets retain admission checks. Authors still review scientific assumptions, units and meaning; a supported numerical check does not prove arbitrary mathematics.",
        diktat: "Require authored units. For a standalone Diktat, omit Article lineage and unit sourceElementRefs. Unit Idea coverage matches the Diktat Idea links. Optional Diktat-owned visuals use the typed visual registry and trusted static print assets. For a derived Diktat, supply all three sourceArticle fields, the exact bundled Article, its locked Product dependency, and valid unit sourceElementRefs with complete Article Idea and formula coverage. contentMarkdown equals the projection of units. Each top-level visual_ref requires staticMarkdown; omit staticSnapshot for server derivation or provide the current exact pin.",
        flashcards: "Cards may omit setId and use the default course/chapter collection at publication. A standalone set uses cards: []. Explicitly linked sets and cards resolve in the same bundle.",
        review: "Combine the pedagogicReview schema with v4ReviewContext for authoring.review_product_bundle. Approval binds the current revision, content fingerprint, policy and logic plan/receipt, all rubric criteria, and an approved semanticHash decision for every included Article section. Review content, reasoning, sources and supported model assumptions; browser screenshots and visual inspection are optional. For an Article-free bundle use document anchors and no section decisions. Read exact scoped content and references through authoring.get_product_review_context.",
        verification: "After authorized staging, obtain the exact content hash and staging run from authoring.get_product_review_context. verify_product_bundle and get_verification accept purpose logic (default) or pdf. Logic verifies structure, references, notation, schemas and supported models without browser, PNG or PDF work. Request purpose pdf only when preparing final Diktat artifacts. The server computes a separate print plan and reuses unchanged authenticated PDFs. Review binds the logic receipt; publication additionally requires each present Diktat's canonical current PDF. Structural validation and supported model checks do not prove all scientific claims or replace authored semantic review.",
      },
      capabilities: VISUAL_CAPABILITIES, unsupportedCapabilities: UNSUPPORTED_VISUAL_CAPABILITIES,
      verification: {
        policyVersion: PRODUCT_V4_VERIFICATION_POLICY, requestTool: "authoring.verify_product_bundle", getTool: "authoring.get_verification", origin: "server_observed", localReportsGrantReadiness: false, reviewContextTool: "authoring.get_product_review_context",
        defaultPurpose: "logic", purposes: ["logic", "pdf"],
        execution,
        logic: {
          purpose: "logic", checks: ["structure", "references", "notation", "schemas", "supported_models"],
          browserRequired: false, screenshotsRequired: false, pdfRequired: false,
          boundary: "Use during content iteration and before semantic review. The exact logic receipt is separate from PDF readiness and does not prove arbitrary mathematics or observed visual behavior.",
        },
        pdf: {
          purpose: "pdf", execution: pdfExecution, products: ["diktat"], requiredForPublication: true,
          screenshotsRequired: false, pageImagesRequired: false, visualInspectionRequired: false,
          editions: { canonical: "id", optionalAuthored: "en", independentEvidence: true },
          boundary: "Request explicitly when final Diktat PDFs are needed. The server checks exact bytes and lineage, and reuses unchanged targets with matching runtime. The plan includes a separate English target when a structured Diktat supplies printable English text. Both editions retain distinct proof. Current Indonesian canonical PDFs are required for every included Diktat. Article-only bundles need no PDF.",
        },
        localOperator: {
          purpose: "pdf",
          purposeSelection: "Fixed by the private operator; do not add a purpose field to its input file.",
          launcher: "scripts/authoring/run-product-v4-local.mjs",
          capabilitiesCommand: "node scripts/authoring/run-product-v4-local.mjs --capabilities",
          command: "node scripts/authoring/run-product-v4-local.mjs --input <absolute-input-json-path>",
          capabilitiesSchema: "zyx-product-v4-local-capabilities.v1",
          deployedRevisionCheck: "operator-prerequisite",
          inputSchema: {
            type: "object", additionalProperties: false,
            required: ["privateFile", "sourceRevision", "importId", "runId", "expectedChecksum"],
            properties: {
              privateFile: { type: "string", minLength: 1, description: "Path to private settings JSON outside the checkout or ignored by Git." },
              sourceRevision: { type: "string", pattern: "^[a-f0-9]{40}$", description: "Obtain the deployed SHA from the authorized deployment record before execution. The CLI checks local HEAD and private settings against it; it does not discover deployed Git identity." },
              importId: { type: "string", pattern: PRODUCT_V4_IMPORT_ID_PATTERN },
              runId: { type: "string", pattern: "^mcp-run-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$", description: "The run that created or replaced this exact draft." },
              expectedChecksum: { type: "string", pattern: "^[a-f0-9]{64}$" },
              retry: { type: "boolean", description: "Set true only after inspecting and correcting a prior failed attempt." },
            },
          },
          inputSchemaId: "zyx-product-v4-local-input.v1",
          resultSchemaId: "zyx-product-v4-local-result.v1",
          result: { successStatuses: ["ready", "not_ready"], attemptStatuses: ["failed", "stale", "execution_failed"], identityFields: ["importId", "runId", "checksum", "planHash", "attemptId"], readyFields: ["purpose", "sourceRevision", "receiptSignature", "browserProvider", "chromium", "requirementCount", "ready", "artifactCount", "outputDirectory", "planFile", "receiptFile", "inventory"], failure: "A sanitized JSON object with status=error, code and recovery is written to stderr; not_ready and failed attempts exit nonzero." },
          runtimePins: "Discover browser version, revision, configuredVersion, pinsMatch and runtime fingerprints from --capabilities for the exact clean deployed checkout. The launcher checks the reviewed local provider pin against the installed Playwright browser manifest; do not hard-code a version from an old contract.",
          applicable: pdfExecution.mode === "local_operator" && pdfExecution.available,
          constraints: "PDF purpose only, when verification.pdf.execution reports an available local_operator. Logic uses the server job without browser setup. Hosted PDF providers use the MCP request/status tools with purpose pdf. One local attempt at a time. Input JSON is at most 16 KiB; private settings JSON is at most 128 KiB and never belongs in a bundle or MCP response. The launcher enforces the exact target, staging audit, checksum, source revision and dependency bindings before writing.",
        },
      },
      sourceFigures: { extractTool: "source.extract_figure", getTool: "source.get_figure", provenanceRequired: true },
    };
  return {
    ...learning,
    revisions: flexibleRevisionContract("product"),
    discovery: importDiscoveryContract,
    languageAuthoring: {
      default: ["id", "en"],
      canonical: "id",
      overlayField: "translations.en",
      supportedProfiles: ["product-bundle.v3", "product-bundle.v4", "product-bundle.v5"],
      writeRule: "Author both languages on each supported prose node in the same bundle. Use the advertised schema fields and place the overlay on the node that owns the Indonesian prose. Missing translations fall back to Indonesian.",
      editRule: "Use authoring.get_edit_context and the revision workflow for the existing stable IDs. Set translations.en.<field> for a single field, or set translations to replace the complete overlay. Validate and review both languages against the new checksum.",
      identityRule: "The overlay holds presentation text. Stable IDs, ordered membership, answers, sources and dependencies use the existing canonical fields.",
      visualRule: "Check the checksum-pinned visual schema for node-local English labels, captions and accessible alternatives. Preserve visual configuration, asset identity, written math and code.",
      codingRule: "Use the existing Product revision to set translations.en.captionMarkdown on a code_example part. Keep its Python source and identity. A coding_exercise points to an independently managed problem version. Its title, prompt and objectives are translated through the course-authorized staff API.",
    },
    diktatSchemaVersion: "diktat.v4",
    compatibleReadVersions: ["product-bundle.v2", "product-bundle.v3", "product-bundle.v4", "product-bundle.v5"],
    pilot: { ...learning, schemaVersion: "product-bundle.v4", articleSchemaVersion: "article.v4", semanticRules: { ...learning.semanticRules, envelope: "Compatibility profile: product-bundle.v4 with article.v4, diktat.v4, flashcard_set and flashcard." } },
    writeEntityTypes: ["article", "diktat", "flashcard_set", "flashcard", "solution_collection"],
    articleV5: {
      schemaVersion: "product-bundle.v5", articleSchemaVersion: "article.v5", diktatSchemaVersion: "diktat.v4",
      input: "Set schemaVersion: article.v5 on every Article in create_product_draft. Keep product and section IDs stable for revisions.",
      shape: "Include at least one guided_investigation block with exactly four ordered parts: a markdown prediction/cue, visual_ref, distinct markdown interpretation accessible without the picture, and worked_example with source-linked reasoning and verification. Use typed math and scene_3d by default with a meaningful linked view2d when the schema supports it. Use planar models when depth adds no value. Explain each investigation in short Indonesian and English peer-tutor paragraphs, naming the control and expected observation.",
      siblings: ["article.v5", "diktat.v4", "flashcard_set", "flashcard"],
      gates: "Use learning-product logic verification, anchored pedagogic review and publication tools; require current PDF verification for paired Diktats. Never use solution collection review or publication for Articles.",
    },
    solutionCollection: {
      schemaVersion: "product-bundle.v5",
      productType: "solution_collection",
      productSchemaVersion: "solution_collection.v1",
      collectionSchemaVersion: "solution_collection.v1",
      schemaDocuments: productV5SchemaDocuments().map(({ body: _body, ...document }) => document),
      semanticRules: {
        envelope: "The standalone solution-collection V5 profile contains exactly one solution_collection. Its identity, title, course and chapter match its collection. Articles and Diktats use the learning profile.",
        content: "Use the declared question type, discipline and compatible template. Include prompt, appropriate options and answer, strategy, justified steps, verification, and any relevant misconceptions. Optional hintMarkdown is a separately authored short starting clue, never a copy of the strategy, final answer or full solution. Use validated Article parts and typed visuals; source figures are not supported in V5.",
        provenance: "Provide separate problem and solution provenance with attribution, and source titles and locators when adapted or reproduced. Unknown rights or release eligibility prevent approval.",
        review: "A reviewer must explicitly decide correctness, reasoning, problemProvenance, solutionProvenance and release for every item against the exact current bundle checksum. Read reviewVersion from authoring.get_solution_collection_review_context and send it as expectedReviewVersion to authoring.review_solution_collection; stale concurrent decisions are rejected, while identical retries are idempotent. Reasoning review includes checking that any hintMarkdown does not reveal the answer or full solution. Any restaging requires current decisions; validation or staging does not publish.",
        security: "Never implicitly release a protected assessment question or answer, or index this collection in public search, quizzes or Zyra. An authorized admin may explicitly publish through MCP or the Admin UI after all server gates pass.",
        validation: "JSON Schema is structural only. Use authoring.validate_product_bundle for cross-reference, security, dependency, scope and other semantic checks.",
      },
      reviewRequired: true,
      reviewTool: "authoring.review_solution_collection",
      reviewContextTool: "authoring.get_solution_collection_review_context",
      reviewContextRequiredInputs: ["runToken", "bootstrapToken", "importId", "expectedRevision"],
      publishTool: "authoring.publish_solution_collection",
      reviewSurface: "Admin UI or scoped MCP tools; review and publication use the same current admin and exact revision.",
      publicationPermitted: true,
    },
    forbiddenAssessmentEntityTypes: ["question", "solution", "assessment_blueprint"],
    scopeBoundary: {
      learnerProductsOnly: true,
      assessmentProductsForbidden: true,
      historicalReferenceWorkflow: "reference_question_ingest",
      originalQuestionWorkflow: "quiz_bank",
      compatibility: "Existing Product Bundle V2 assessment rows remain readable through legacy readers, but new MCP Product submissions cannot create them. V5 standalone learning examples are separately reviewed for release.",
    },
    assessmentWorkflowBoundary: "Questions and their historical references belong to reference_question_ingest or quiz_bank, never a new Product Bundle submission.",
    toolSequence: [
      "authoring.create_product_draft",
      "authoring.validate_product_bundle",
      "authoring.submit_product_bundle",
      "authoring.restage_product_bundle",
      "authoring.verify_product_bundle",
      "authoring.get_verification",
      "authoring.get_product_review_context",
      "authoring.review_product_bundle",
      "authoring.publish_product_bundle",
    ],
    validationTool: "authoring.validate_product_bundle",
    initialDraft: {
      tool: "authoring.create_product_draft", scope: "authoring:stage",
      requiredInputs: ["runToken", "bootstrapToken", "draftKey", "draft"],
      schemaDocument: "productDraftInput", products: ["article.v5", "article.v4", "diktat.v4", "flashcard_set", "flashcard", "solution_collection.v1"],
      englishCoverage: "Successful typed drafts report missingCount and representative examples. Complete missing supported text for new bilingual work. This advisory does not block older Indonesian-only clients.",
      limits: { products: 256, articleAndDiktatProducts: 16, solutionCollectionProducts: 1, requestBytes: 524288, ideas: 256, sources: 256, excerpts: 2048 },
      content: "Author requested content, published Idea IDs and active source/excerpt IDs. Article/Diktat use ordered parts/units. A flashcard supplies exactly one Idea, front/back, optional explanation and setId; a set may derive its cards from same-request setId links. A standalone V5 solution_collection supplies canonical items with complete problem/solution provenance and cannot mix with other products. Optional ideaLinks assigns weights and roles for exactly those ideaIds. The server owns creator, course/chapter, versions, hashes, generated IDs, Markdown projections, dependencies and ZIP bytes. Canonical semantic validation and staging policy still run.",
      retry: "Keep the same draftKey, run token and unchanged input for a lost-response retry. After staging, edit the exact returned revision with the revision tools. Reusing a key with changed content or refreshed run metadata cannot overwrite a draft; inspect its current context.",
      boundary: "For new Articles set schemaVersion: article.v5 and use ordered parts with a guided investigation. A paired Diktat uses diktat.v4 and can refer to the Article in the same request. Diktat and flashcards without an Article use the V4 envelope. A standalone V5 solution_collection uses its own typed input and review. Use archive admission for supported binary assets. Stage only, then verify, review and publish explicitly.",
    },
    examReview: {
      start: { tool: "workflow.start", workflow: "idea_product", input: { examScope: { exam: ["uts", "uas"], chapterKeys: "2 to 32 distinct signed chapter keys from one course, in reading order" } }, omit: ["chapterKey", "sourcePackId", "sourcePackImportId", "sourcePackToken"], legacyHost: "If the host does not yet expose examScope, supply chapterKey equal to exam: followed by base64url of the UTF-8 JSON examScope selection. Never send both forms." },
      products: ["article.v5", "article.v4", "diktat.v4"], flashcards: false, standaloneDiktat: true,
      diktatPages: { recommendedMin: 10, recommendedMax: 12, maximum: 15, measuredOn: "canonical PDF" },
      article: "Author a concise Article V5 synthesis across the selected chapters with a guided investigation. Anchor each chapter in published Ideas and active sources. Existing Article V4 remains supported for compatibility.",
    },
    localPreview: {
      optional: true, requiredForPublication: false, defaultAction: "preflightCommand",
      command: "bun run authoring:preview --input <draft-json> --out <preview-directory>",
      watchCommand: "bun run authoring:preview --input <draft-json> --out <preview-directory> --watch",
      preflightCommand: "bun run authoring:preview --input <draft-json> --check",
      examples: ["bun run authoring:preview --example short", "bun run authoring:preview --example long"],
      inputSchemaDocument: "productDraftInput", report: "preview-report.json", outline: "outline.json",
      viewports: [380, 1536], themes: ["light", "dark"],
      outputs: ["Article screenshots", "Diktat PDF and page images", "outline", "bounded diagnostics", "input hash"],
      supportedProducts: ["article", "diktat"],
      boundary: "Use --check for browser-free structural preflight during iteration. Rendering and --watch are optional, explicitly requested inspection tools for Article/Diktat, requiring a local checkout and Chromium. Flashcards and standalone solution collections use their staged readers and profile review. Preview uses shared renderers without login, database or network; it cannot check live references, grade answers, execute coding exercises, persist progress or issue trusted evidence. Missing preview setup, screenshots or visual inspection never blocks V4 publication. Binary figures and HTML documents retain admitted-asset checks; final canonical Diktat PDFs come from purpose pdf.",
    },
    legacyV2ValidationRecovery: { optionalInputs: ["replaceImportId", "expectedRevision"], boundary: "Pass the exact existing V2 learning-only draft and caller-observed checksum with its verified run/bootstrap when validating a restage under the structured-reader flag. New V2 submissions remain blocked." },
    submitTool: "authoring.submit_product_bundle",
    restageTool: "authoring.restage_product_bundle",
    adoptDraftRun: { tool: "authoring.adopt_product_draft_run", requiredInputs: ["runToken", "bootstrapToken", "importId", "expectedRevision", "expectedStagingRunId"], scope: "authoring:stage", boundary: "Explicit active-admin adoption of an unchanged scoped V2/V3/V4 draft. Supply the stagingRunId from current review context. It records an audit and invalidates prior PDF, verification and bundle review; verify and review again." },
    discardDraft: { tool: "authoring.discard_product_draft", requiredInputs: ["runToken", "bootstrapToken", "importId", "expectedRevision"], scope: "authoring:withdraw", boundary: "Exact caller-observed revision, verified learning-product course/chapter run. Shared artifacts are retained for safe cleanup." },
    reviewTool: "authoring.review_product_bundle",
    reviewContextTool: "authoring.get_product_review_context",
    publishTool: "authoring.publish_product_bundle",
    withdrawTool: "authoring.withdraw_product_bundle",
    withdrawRequiredInputs: ["runToken", "bootstrapToken", "importId", "expectedRevision"],
    withdrawRecovery: { recovery: "exact_import", omit: "runToken", requiredInputs: ["bootstrapToken", "importId", "expectedRevision"], sourcePackRequired: false, boundary: "Explicit withdrawal-only recovery of the exact published or withdrawn learning import, with fresh principal/session-bound bootstrap, validated course and transactional revision check." },
    reviewRequired: true,
    ideaPublicationRequired: true,
    publicationPermitted: true,
    publicationScope: "Explicit admin action with authoring:publish, a verified product bootstrap, course/chapter run and exact checksum; For Artikel V5 and Article V4 learning profiles, require valid content, current logic verification, semantic review and traceability, plus the canonical PDF for every included Diktat. Upgraded chapter revisions use authoring.publish_release. Legacy V2/V3 and standalone solution collections retain their profile gates.",
    legacyReview: "V2/V3 learning-only imports use exact-revision pedagogic review with explicit section decisions when an Article is present, or a whole-bundle decision for non-Article products. Every Article requires current PDF evidence through its linked Diktat or its direct Article-only export. V2 assessment entities are excluded.",
    legacyLocalOperator: {
      articleOnlyRecovery: "Render the current unlinked Article directly with the private local operator. Supply articleId when there is more than one export target; never create a Diktat or placeholder solely for evidence.",
      launcher: "scripts/authoring/run-product-legacy-local.mjs",
      capabilitiesCommand: "node scripts/authoring/run-product-legacy-local.mjs --capabilities",
      command: "node scripts/authoring/run-product-legacy-local.mjs --input <absolute-input-json-path>",
      capabilitiesSchemaId: "zyx-product-legacy-local-capabilities.v1",
      inputSchemaId: "zyx-product-legacy-local-input.v1",
      inputSchema: {
        type: "object", additionalProperties: false,
        not: { required: ["diktatId", "articleId"] },
        required: ["privateFile", "sourceRevision", "importId", "runId", "expectedChecksum", "actorId"],
        properties: {
          privateFile: { type: "string", pattern: "^/", description: "Absolute path to settings JSON outside the checkout or Git-ignored, never include secrets in this input." },
          sourceRevision: { type: "string", pattern: "^[a-f0-9]{40}$", description: "First verify this deployed SHA against the authorized deployment record; the command verifies the clean local checkout and matching settings, not the deployed SHA." },
          importId: { type: "string", pattern: "^impor-product-[a-f0-9]{32}$" },
          runId: { type: "string", pattern: "^mcp-run-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$", description: "Original run that last created or replaced the exact draft." },
          expectedChecksum: { type: "string", pattern: "^[a-f0-9]{64}$" },
          actorId: { type: "string", pattern: "^[a-zA-Z0-9_-]{1,200}$", description: "Explicit authorized active admin identity, checked read-only before writes." },
          diktatId: { type: "string", minLength: 1, maxLength: 256, pattern: "^(?!\\s*$)[^\\u0000]+$", description: "Select one linked Diktat. Required for this target when there is more than one export target; mutually exclusive with articleId." },
          articleId: { type: "string", minLength: 1, maxLength: 256, pattern: "^(?!\\s*$)[^\\u0000]+$", description: "Select one Article without a linked Diktat. Required for this target when there is more than one export target; mutually exclusive with diktatId." },
        },
      },
      resultSchemaId: "zyx-product-legacy-local-result.v1",
      resultSchema: {
        oneOf: [
          { type: "object", additionalProperties: false, required: ["schema", "status", "sourceRevision", "importId", "runId", "checksum", "actorId", "productId", "evidenceId", "browserProvider", "chromium", "printProfile", "pageCount", "pdfChecksum", "outputDirectory", "inventory", "next"], properties: {
            schema: { const: "zyx-product-legacy-local-result.v1" }, status: { const: "ready" }, sourceRevision: { type: "string", pattern: "^[a-f0-9]{40}$" }, importId: { type: "string" }, runId: { type: "string" }, checksum: { type: "string", pattern: "^[a-f0-9]{64}$" }, actorId: { type: "string" }, productId: { type: "string" }, evidenceId: { type: "string" }, browserProvider: { const: "local_playwright" }, chromium: { type: "object", additionalProperties: false, required: ["browserVersion", "revision"], properties: { browserVersion: { type: "string" }, revision: { type: "string" } } }, printProfile: { const: "a4-self-study-readable-v3" }, pageCount: { type: "integer", minimum: 1, maximum: 4 }, pdfChecksum: { type: "string", pattern: "^[a-f0-9]{64}$" }, outputDirectory: { type: "string" }, inventory: { type: "array", items: { type: "object", additionalProperties: false, required: ["file", "mediaType", "checksum", "byteLength"], properties: { file: { type: "string" }, mediaType: { enum: ["application/pdf", "image/png", "application/json"] }, checksum: { type: "string", pattern: "^[a-f0-9]{64}$" }, byteLength: { type: "integer", minimum: 1 }, pageNumber: { type: "integer", minimum: 1, maximum: 4 } } } }, next: { type: "string" },
          } },
          { type: "object", additionalProperties: false, required: ["schema", "status", "importId", "runId", "checksum", "productId", "evidenceId", "failureCode"], properties: { schema: { const: "zyx-product-legacy-local-result.v1" }, status: { const: "failed" }, importId: { type: "string" }, runId: { type: "string" }, checksum: { type: "string" }, productId: { type: "string" }, evidenceId: { type: "string" }, failureCode: { type: ["string", "null"] } } },
        ],
      },
      failure: { type: "object", additionalProperties: false, required: ["status", "code", "recovery"], properties: { status: { const: "error" }, code: { type: "string" }, recovery: { type: "string" } }, description: "Sanitized stderr JSON, nonzero exit. A failed result can precede this object. Other progress lines are JSON diagnostics." },
      constraints: "Private local production operator only, exact V2/V3 learning-only draft, active admin, one process at a time, 180-second hard limit. Run once per linked Diktat or unlinked Article; omit the ID only for one eligible target. Article-owned evidence uses its generation hash as self-lineage in the legacy Diktat hash column. Settings use the V4 local format. Pinned local Playwright only, no hosted fallback. PDF storage and local files are read back and checksummed. Inspect every page; quality, review and publication gates remain in force. This produces no V4 trusted receipt.",
    },
    evaluationStages: {
      authorPreflight: "Local AST compilation, schema validation, and quality policy gate checking prior to submission.",
      deterministicValid: "Pure content validity checking pedagogy references, payloads, and typed visuals. Independent from admin review and PDF evidence.",
      adminReview: "Pedagogic quality assessment across eight criteria with content anchors and approved exceptions.",
      logicVerification: "Learning verification purpose logic checks structure, references, notation and supported models without rendering. Semantic approval binds this current plan and receipt.",
      pdfEvidence: "Learning verification purpose pdf separately prepares final Diktat artifacts. States: pending, ready, failed, stale; ready requires exact artifact bytes, current lineage and the applicable page limit (4 pages for chapter Diktats, 15 for exam Diktats), without screenshot or page-image requirements.",
      publicationReady: "The V4 and V5 Article learning profiles require valid content, current logic receipt and approved semantic review with matching fingerprint/policy; included Diktats also require their current canonical PDFs. V2/V3 retain their legacy PDF policy.",
    },
    pedagogyFields: {
      section: {
        objectives: "Array of learning objectives with id, description, explanationBlockIds, and formativeCheckBlockIds.",
        prerequisites: "Array of prerequisite references with id, type (section, idea, or external), label, and supportBlockIds.",
        symbols: "Array of introduced mathematical or domain symbols with symbol, meaning, condition, and introductionBlockId.",
        timeEstimate: "Reading, worked examples, and practice minutes heuristics (readingMinutes, examplesMinutes, practiceMinutes).",
        visualRequirement: "Required with visualIds or not_required with justification reason.",
      },
      blocks: {
        parts: "Every authored Article block has ordered parts such as markdown, math_unit, visual_ref and worked_example. Read articleParts in schemaDocuments for complete fields.",
        workedExample: "Use a worked_example part with title, problemMarkdown, ordered steps (id, operationMarkdown, reasonMarkdown, sourceElementRefs, parts) and verificationMarkdown.",
        formativeCheckPayload: "Use the block formativeCheckPayload for learning checks, with answer, explanation and a matching typed evaluator when needed.",
      },
    },
    typedVisuals: {
      supportedKinds: Object.keys(VISUAL_CAPABILITIES),
      specFields: {
        id: "Unique visual identifier within article registry.",
        kind: "Use a kind declared in capabilities, including learning_ui for shared advanced quiz/solution UI or interactive_scene for custom bounded 2D geometry.",
        label: "Accessible visual title or label.",
        description: "Detailed description for screen readers and search.",
        bounds: "For epsilon_delta_graph, numeric bounding box xMin, xMax, yMin, yMax with strict ordering.",
        limitPoint: "For epsilon_delta_graph, approached limit point c.",
        limitValue: "For epsilon_delta_graph, function limit value L.",
        defaultEpsilon: "For epsilon_delta_graph, default initial epsilon tolerance band.",
        defaultDelta: "For epsilon_delta_graph, default initial delta radius.",
        functionModel: "For epsilon_delta_graph, constant (c), linear (m, b), or quadratic (a, b, c).",
        staticFallback: "For epsilon_delta_graph, table (summary, headers, rows) or text (summary, content).",
        interactive: "For learning_canvas, whether the bounded canvas exposes controls; interactive plots require a static fallback.",
        canvas: "For learning_canvas, application-owned CanvasSpec with bounded function/data/derivation/diagram/vector/chemistry payload, controls, optional animation {variableId, durationSeconds, loop} for Play/Pause time playback, labels, domain, and fallback.",
        ui: "For learning_ui, version 1 blocks rendered by the shared UI SDK. Use the exact bounded visual schema for steps, disclosures, formulas, graphs, 3D and engineering models; staticFallback is required.",
        learningObjective: "For learning_ui, the concept or relationship this interaction helps the learner understand.",
      },
      securityRestrictions: "Visual metadata and Markdown contain no executable code, raw HTML or URLs. Only interactive_document permits reviewed self-contained HTML as a separately validated archive asset. External resources, eval, remote embeds and unreviewed executable documents are unsupported.",
      visualAuthoring: interactiveVisualGuidance(),
    },
    reviewRubric: {
      criteriaCount: 8,
      criteria: [
        "concept_accuracy",
        "prerequisite_completeness",
        "explanation_sequence",
        "symbol_and_condition_clarity",
        "example_reasoning",
        "representation_or_visual",
        "misconceptions_and_limits",
        "formative_check_and_explanation",
      ],
      statuses: ["not_met", "needs_revision", "met"],
      anchorTargetTypes: ["document", "section", "block", "visual"],
      exceptionPolicy: "Non-met criteria require an explicit approved exception with justification reason.",
    },
    pdfEvidenceStates: {
      statuses: ["pending", "ready", "failed", "stale"],
      readyPageRange: { minPages: 1, maxPages: 4 },
      safeFailureCodes: [
        "RENDER_TIMEOUT",
        "LAYOUT_OVERFLOW",
        "FONT_MISSING",
        "FORMULA_RENDER_ERROR",
        "STORAGE_UNAVAILABLE",
        "INVALID_SOURCE_MARKDOWN",
        "PAGE_BUDGET_EXCEEDED",
      ],
    },
    remediationWorkflow: {
      deterministicIssues: "Resolve reported diagnostic issues pointing to specific section, block, or visual targets.",
      staleReview: "Resubmit modified draft and record fresh review matching the updated content fingerprint.",
      stalePdfEvidence: "For V4 and V5 learning drafts, request purpose pdf for final Diktat artifacts after content is settled; the server reuses unchanged current targets and generates changed ones. Do not render during every edit. V2/V3 retain their legacy PDF recovery.",
    },
  };
}

type WorkflowContractOptions = {
    bootstrapToken?: string;
    actorId?: string;
    sessionId?: string;
    skill?: AuthoringMcpSkill;
    bootstrapProtocol?: number;
    pluginVersion?: string;
    clientCapabilities?: AuthoringClientCapabilities;
  } & ContractResponseOptions;
type WorkflowContractResponse = ReturnType<typeof workflowContractInternal>;
export function workflowContract(runToken: string, options: WorkflowContractOptions & { responseMode: "compact" }): Extract<WorkflowContractResponse, { responseMode: "compact" }>;
export function workflowContract(runToken: string, options?: WorkflowContractOptions & { responseMode?: "full" }): Exclude<WorkflowContractResponse, { responseMode: "compact" }>;
export function workflowContract(runToken: string, options: WorkflowContractOptions): WorkflowContractResponse;
export function workflowContract(runToken: string, options: WorkflowContractOptions = {}): WorkflowContractResponse {
  return workflowContractInternal(runToken, options);
}

function workflowContractInternal(runToken: string, options: WorkflowContractOptions) {
  const run = readMcpRunToken(runToken);
  const definition = workflowStaticDefinition(run.workflow);
  const contractDigest = computeAuthoringContractDigest();
  const stageManifests = listAllStagePlaybookManifests();

  const bootstrapCheck = verifyMcpExecutionBootstrap({
    actorId: options.actorId,
    sessionId: options.sessionId,
    bootstrapToken: options.bootstrapToken,
    run,
    expectedWorkflow: run.workflow,
    ...(run.examScope ? { requiredStage: "product" as const } : {}),
  });

  if (options.bootstrapToken && !run.bootstrap) {
    throw new Error("AUTHORING_MCP_LEGACY_RUN_RESTART_REQUIRED");
  }
  const replacementRunToken = options.bootstrapToken && bootstrapCheck.bootstrap
    ? issueToken({ ...run, bootstrap: bootstrapCheck.bootstrap, ttlMs: run.expiresAt - Date.now() }, run.expiresAt)
    : runToken;

  const defaultStageForWorkflow: AuthoringPlaybookStage =
    run.workflow === "idea_product"
      ? (bootstrapCheck.bootstrap?.stage ?? "idea")
      : run.workflow === "quiz_bank"
        ? "quiz"
        : "reference";
  const activePlaybook = stageManifests[defaultStageForWorkflow];

  return {
    version: AUTHORING_MCP_VERSION,
    runToken: replacementRunToken,
    toolNaming: MCP_TOOL_NAMING,
    environment: resolveAuthoringMcpEnvironment(),
    serverRevision: resolveAuthoringServerRevision(),
    contractRevision: contractDigest.contractRevision,
    contractChecksum: contractDigest.contractChecksum,
    playbookRevision: activePlaybook.playbookRevision,
    playbookChecksum: activePlaybook.playbookChecksum,
    workflow: definition.workflow,
    scope: run.examScope ? { course: run.courseLabel, examScope: run.examScope } : run.chapterLabel ? { course: run.courseLabel, chapter: run.chapterLabel } : { course: run.courseLabel },
    source: run.sourcePackId ? { packId: run.sourcePackId, checksum: run.sourcePackChecksum } : null,
    compatibility: {
      mode: bootstrapCheck.mode,
      status: bootstrapCheck.status,
      code: bootstrapCheck.code,
      warning: bootstrapCheck.warning,
      remediation: bootstrapCheck.remediation,
      boundBootstrap: publicBootstrapContext(bootstrapCheck.bootstrap),
    },
    ...compactContractView({ stage: defaultStageForWorkflow, rules: definition.rules, outputs: definition.outputs }, options),
  };
}

export type AuthoringMcpRun = ReturnType<typeof publicMcpRun>;

export function decodeMcpArtifact(value: string, maxBytes: number): Uint8Array {
  return decodeBase64(value, maxBytes);
}
