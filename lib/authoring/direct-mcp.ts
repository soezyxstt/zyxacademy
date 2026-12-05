import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { requireMcpScope, type McpPrincipal } from "./mcp-auth";
import { insufficientScopeChallenge } from "./mcp-oauth";
import {
  DirectAuthoringError,
  getDirectArticleBlock,
  getDirectArticleOutline,
  getDirectDiktat,
  getDirectFlashcardSet,
  getDirectIdea,
  getDirectMigrationStatus,
  getDirectSolution,
  listDirectArticles,
  listDirectDiktats,
  listDirectFlashcardSets,
  listDirectIdeas,
  listDirectSolutions,
  mapDirectDbError,
  migrateBundleDraftToDirect,
  patchDirectArticleBlock,
  patchDirectDiktat,
  patchDirectSolutionItem,
  setDirectArticleStatus,
  setDirectDiktatStatus,
  setDirectFlashcardStatus,
  setDirectIdeaStatus,
  setDirectSolutionStatus,
  upsertDirectArticle,
  upsertDirectArticleSection,
  upsertDirectDiktat,
  upsertDirectFlashcard,
  upsertDirectFlashcardSet,
  upsertDirectIdea,
  upsertDirectIdeaRelation,
  upsertDirectLearningSection,
  upsertDirectSolution,
  type DirectDb,
} from "./direct";
import { db as defaultDb } from "@/lib/db";

const idSchema = z.string().trim().min(1).max(256);
const optionalRevisionSchema = z.string().trim().min(8).max(64).optional();
const replaceTextSchema = z.object({
  find: z.string().min(1).max(10_000),
  replace: z.string().max(20_000),
  replaceAll: z.boolean().optional(),
});

function formatDirectResult(data: unknown, isError = false): CallToolResult {
  const payload = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : { result: data };
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

const SCOPE_ERROR_PREFIX = "AUTHORING_MCP_SCOPE_REQUIRED:";

function extractRequiredScope(value: string, fallback: string): string {
  const extracted = value.slice(SCOPE_ERROR_PREFIX.length).trim();
  return extracted || fallback;
}

async function runDirectTool(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await fn();
    return formatDirectResult({ ok: true, ...(typeof result === "object" && result !== null ? result : { data: result }) });
  } catch (error) {
    if (error instanceof DirectAuthoringError) {
      if (error.code.startsWith(SCOPE_ERROR_PREFIX)) {
        const scope = extractRequiredScope(error.code, "authoring:publish");
        return {
          content: [{ type: "text", text: JSON.stringify({ ok: false, error: error.code, message: error.message }) }],
          _meta: { "mcp/www_authenticate": [insufficientScopeChallenge(scope)] },
          isError: true,
        };
      }
      return formatDirectResult(
        {
          ok: false,
          error: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
        true,
      );
    }
    const mappedDb = mapDirectDbError(error);
    if (mappedDb) {
      return formatDirectResult({ ok: false, error: mappedDb.code, message: mappedDb.message }, true);
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith(SCOPE_ERROR_PREFIX)) {
      const scope = extractRequiredScope(message, "authoring:read");
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: false, error: message }) }],
        _meta: { "mcp/www_authenticate": [insufficientScopeChallenge(scope)] },
        isError: true,
      };
    }
    return formatDirectResult({ ok: false, error: "DIRECT_AUTHORING_ERROR", message: "The direct authoring operation failed." }, true);
  }
}

export function bundleDisabledResponse(legacyToolName: string): CallToolResult {
  return formatDirectResult(
    {
      ok: false,
      error: "BUNDLE_AUTHORING_DISABLED",
      legacyTool: legacyToolName,
      message:
        "Bundle-based Idea and Product creation is disabled. Use direct entity tools instead: idea.*, article.*, diktat.*, flashcard.*, solution.*, and content.migration_status / content.migrate_bundle_draft.",
      recommendedTools: {
        idea: ["idea.list", "idea.get", "idea.upsert", "idea.upsert_section", "idea.upsert_relation", "idea.set_status"],
        article: ["article.list", "article.get_outline", "article.get_block", "article.upsert", "article.upsert_section", "article.patch_block", "article.set_status"],
        diktat: ["diktat.list", "diktat.get", "diktat.upsert", "diktat.patch", "diktat.set_status"],
        flashcard: ["flashcard.list_sets", "flashcard.get_set", "flashcard.upsert_set", "flashcard.upsert_card", "flashcard.set_status"],
        solution: ["solution.list", "solution.get", "solution.upsert", "solution.patch_item", "solution.set_status"],
        migration: ["content.migration_status", "content.migrate_bundle_draft"],
      },
    },
    true,
  );
}

export function registerDirectAuthoringTools(
  server: McpServer,
  principal: McpPrincipal,
  db: DirectDb = defaultDb,
): void {
  const canPublish = principal.scopes.includes("authoring:publish");
  const canWithdraw = principal.scopes.includes("authoring:withdraw");
  const reg = server as unknown as {
    registerTool: (
      name: string,
      config: {
        title?: string;
        description: string;
        inputSchema: Record<string, z.ZodTypeAny>;
        annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
      },
      handler: (args: any) => Promise<CallToolResult>,
    ) => void;
  };

  // ---------------- IDEA TOOLS ----------------
  reg.registerTool(
    "idea.list",
    {
      title: "List Ideas",
      description: "List Ideas directly from the database by course, optional chapter, status, and search query. Returns compact summaries with revision tokens.",
      inputSchema: {
        courseId: idSchema,
        chapterId: idSchema.optional(),
        status: z.enum(["draft", "published", "needs_review", "withdrawn", "superseded"]).optional(),
        query: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return listDirectIdeas(db, input);
      }),
  );

  reg.registerTool(
    "idea.get",
    {
      title: "Get Idea",
      description: "Read a single Idea with its relations, learning sections, and current revision token.",
      inputSchema: { id: idSchema },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ id }) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectIdea(db, id);
      }),
  );

  reg.registerTool(
    "idea.upsert",
    {
      title: "Create or edit Idea",
      description:
        "Create a new Idea (draft by default, or published with publish: true) or update an existing Idea directly in the database. Small edits on an already published Idea go live immediately with an audit snapshot when authoring:publish is granted.",
      inputSchema: {
        id: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        courseId: idSchema.optional(),
        chapterId: idSchema.optional(),
        code: z.string().trim().min(1).max(120).optional(),
        stableKey: z.string().trim().min(1).max(200).optional(),
        canonicalStatement: z.string().trim().min(1).max(4000).optional(),
        conciseExplanation: z.string().trim().min(1).max(8000).optional(),
        translations: z.any().optional(),
        latex: z.string().max(4000).nullable().optional(),
        knowledgeKind: z.enum(["definition", "principle", "formula", "procedure", "example", "constraint", "misconception", "other"]).optional(),
        instructionalRole: z.enum(["core", "prerequisite", "enrichment", "assessment_support", "reference"]).optional(),
        difficultyMetadata: z.record(z.string(), z.unknown()).optional(),
        sourcePolicy: z.enum(["source_grounded", "tutor_authored"]).optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectIdea(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "idea.upsert_section",
    {
      title: "Create or edit learning section",
      description: "Create or update a learning section (bagian_pembelajaran) and optionally bind its Idea links.",
      inputSchema: {
        id: idSchema.optional(),
        courseId: idSchema,
        chapterId: idSchema,
        title: z.string().trim().min(1).max(300),
        learningObjective: z.string().trim().min(1).max(2000),
        orderIndex: z.number().int().min(0),
        slug: z.string().trim().min(1).max(160).optional(),
        ideaLinks: z.array(z.object({ ideaId: idSchema, role: z.enum(["primary", "supporting"]) })).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:publish");
        return upsertDirectLearningSection(db, { ...input, actorId: principal.actorId });
      }),
  );

  reg.registerTool(
    "idea.upsert_relation",
    {
      title: "Create, update, or remove Idea relation",
      description: "Create, update, or remove a directed relation between two Ideas.",
      inputSchema: {
        sourceIdeaId: idSchema,
        targetIdeaId: idSchema,
        relationType: z.enum(["prerequisite", "related", "extends", "example_of", "misconception_of"]),
        explanation: z.string().max(2000).nullable().optional(),
        remove: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectIdeaRelation(db, { ...input, actorId: principal.actorId });
      }),
  );

  reg.registerTool(
    "idea.set_status",
    {
      title: "Set Idea status",
      description: "Publish, revert to draft, or withdraw an Idea directly.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        status: z.enum(["draft", "published", "withdrawn"]),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        if (input.status === "published") requireMcpScope(principal, "authoring:publish");
        else if (input.status === "withdrawn") requireMcpScope(principal, "authoring:withdraw");
        else requireMcpScope(principal, "authoring:stage");
        return setDirectIdeaStatus(db, { ...input, actorId: principal.actorId, canPublish, canWithdraw });
      }),
  );

  // ---------------- ARTICLE TOOLS ----------------
  reg.registerTool(
    "article.list",
    {
      title: "List Articles",
      description: "List Articles directly from the database by course, optional chapter, status, and search query.",
      inputSchema: {
        courseId: idSchema,
        chapterId: idSchema.optional(),
        status: z.enum(["draft", "in_review", "published", "withdrawn"]).optional(),
        query: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return listDirectArticles(db, input);
      }),
  );

  reg.registerTool(
    "article.get_outline",
    {
      title: "Get Article outline",
      description:
        "Read an Article's compact outline: metadata, revision token, sections, and block IDs/keys/part IDs with short previews. Use article.get_block to read a single block before editing.",
      inputSchema: { articleId: idSchema },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ articleId }) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectArticleOutline(db, articleId);
      }),
  );

  reg.registerTool(
    "article.get_block",
    {
      title: "Get single Article block",
      description: "Read one Article block in full (clean markdown content, structured parts, visuals, translations, and article revision token).",
      inputSchema: {
        articleId: idSchema,
        blockId: idSchema.optional(),
        blockKey: idSchema.optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectArticleBlock(db, input);
      }),
  );

  reg.registerTool(
    "article.upsert",
    {
      title: "Create or edit Article metadata",
      description: "Create a new structured Article or update an existing Article's title, slug, translations, visuals, or Idea links.",
      inputSchema: {
        id: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        courseId: idSchema.optional(),
        chapterId: idSchema.nullable().optional(),
        slug: z.string().trim().min(1).max(160).optional(),
        title: z.string().trim().min(1).max(300).optional(),
        contentMarkdown: z.string().max(100_000).optional(),
        translations: z.any().optional(),
        visuals: z.array(z.unknown()).optional(),
        ideaLinks: z.array(z.object({ ideaId: idSchema, weight: z.number().positive().max(1).optional() })).optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectArticle(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "article.upsert_section",
    {
      title: "Create, edit, or remove Article section",
      description: "Add, update, or remove one section in an Article directly.",
      inputSchema: {
        articleId: idSchema,
        expectedRevision: optionalRevisionSchema,
        sectionId: idSchema.optional(),
        sectionKey: idSchema.optional(),
        sectionKind: z.enum(["overview", "topic", "summary"]).optional(),
        title: z.string().trim().min(1).max(300).optional(),
        learningObjective: z.string().trim().min(1).max(2000).optional(),
        translations: z.any().optional(),
        pedagogy: z.unknown().optional(),
        orderIndex: z.number().int().min(0).optional(),
        estimatedReadingMinutes: z.number().int().min(1).max(180).optional(),
        slug: z.string().trim().min(1).max(160).optional(),
        remove: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectArticleSection(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "article.patch_block",
    {
      title: "Patch single Article block or paragraph",
      description:
        "Edit a single block or paragraph in an Article in one step: use replaceText ({ find, replace }) for targeted paragraph/typo fixes, partId + partMarkdown/replaceText for structured V4/V5 parts, or content/parts to replace the block. Edits on a published Article go live immediately with an audit snapshot when authoring:publish is granted.",
      inputSchema: {
        articleId: idSchema,
        expectedRevision: optionalRevisionSchema,
        op: z.enum(["upsert", "delete"]).optional(),
        sectionId: idSchema.nullable().optional(),
        blockId: idSchema.optional(),
        blockKey: idSchema.optional(),
        blockType: z.string().trim().min(1).max(80).optional(),
        title: z.string().max(300).nullable().optional(),
        orderIndex: z.number().int().min(0).optional(),
        content: z.string().max(100_000).optional(),
        replaceText: replaceTextSchema.optional(),
        partId: idSchema.optional(),
        partMarkdown: z.string().max(50_000).optional(),
        parts: z.array(z.any()).optional(),
        visualIds: z.array(idSchema).optional(),
        translations: z.any().optional(),
        ideaIds: z.array(idSchema).optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return patchDirectArticleBlock(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "article.set_status",
    {
      title: "Set Article status",
      description: "Publish, revert to draft, or withdraw an Article and its active sections/blocks directly.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        status: z.enum(["draft", "published", "withdrawn"]),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        if (input.status === "published") requireMcpScope(principal, "authoring:publish");
        else if (input.status === "withdrawn") requireMcpScope(principal, "authoring:withdraw");
        else requireMcpScope(principal, "authoring:stage");
        return setDirectArticleStatus(db, { ...input, actorId: principal.actorId, canPublish, canWithdraw });
      }),
  );

  // ---------------- DIKTAT TOOLS ----------------
  reg.registerTool(
    "diktat.list",
    {
      title: "List Diktats",
      description: "List Diktats directly from the database by course, optional chapter, status, and search query.",
      inputSchema: {
        courseId: idSchema,
        chapterId: idSchema.optional(),
        status: z.enum(["draft", "in_review", "published", "withdrawn"]).optional(),
        query: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return listDirectDiktats(db, input);
      }),
  );

  reg.registerTool(
    "diktat.get",
    {
      title: "Get Diktat",
      description: "Read a Diktat in full with its current revision token and PDF fileKey.",
      inputSchema: { id: idSchema },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ id }) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectDiktat(db, id);
      }),
  );

  reg.registerTool(
    "diktat.upsert",
    {
      title: "Create or edit Diktat",
      description: "Create a new Diktat or update an existing Diktat directly in the database.",
      inputSchema: {
        id: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        courseId: idSchema.optional(),
        chapterId: idSchema.nullable().optional(),
        title: z.string().trim().min(1).max(300).optional(),
        contentMarkdown: z.string().max(200_000).optional(),
        translations: z.any().optional(),
        fileKey: z.string().max(500).nullable().optional(),
        ideaLinks: z.array(z.object({ ideaId: idSchema, weight: z.number().positive().max(1).optional() })).optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectDiktat(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "diktat.patch",
    {
      title: "Patch Diktat text",
      description: "Make a targeted text edit on a Diktat using replaceText ({ find, replace }). Live Diktats update immediately with an audit snapshot.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        title: z.string().trim().min(1).max(300).optional(),
        replaceText: replaceTextSchema.optional(),
        contentMarkdown: z.string().max(200_000).optional(),
        translations: z.any().optional(),
        fileKey: z.string().max(500).nullable().optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return patchDirectDiktat(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "diktat.set_status",
    {
      title: "Set Diktat status",
      description: "Publish, revert to draft, or withdraw a Diktat directly.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        status: z.enum(["draft", "published", "withdrawn"]),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        if (input.status === "published") requireMcpScope(principal, "authoring:publish");
        else if (input.status === "withdrawn") requireMcpScope(principal, "authoring:withdraw");
        else requireMcpScope(principal, "authoring:stage");
        return setDirectDiktatStatus(db, { ...input, actorId: principal.actorId, canPublish, canWithdraw });
      }),
  );

  // ---------------- FLASHCARD TOOLS ----------------
  reg.registerTool(
    "flashcard.list_sets",
    {
      title: "List Flashcard sets",
      description: "List Flashcard sets directly from the database by course, optional chapter, and status.",
      inputSchema: {
        courseId: idSchema,
        chapterId: idSchema.optional(),
        status: z.enum(["draft", "in_review", "published", "retired"]).optional(),
        query: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return listDirectFlashcardSets(db, input);
      }),
  );

  reg.registerTool(
    "flashcard.get_set",
    {
      title: "Get Flashcard set and cards",
      description: "Read a Flashcard set with all its cards and revision tokens.",
      inputSchema: { setId: idSchema },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ setId }) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectFlashcardSet(db, setId);
      }),
  );

  reg.registerTool(
    "flashcard.upsert_set",
    {
      title: "Create or edit Flashcard set",
      description: "Create a new Flashcard set or update an existing set's title/translations.",
      inputSchema: {
        id: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        courseId: idSchema.optional(),
        chapterId: idSchema.nullable().optional(),
        title: z.string().trim().min(1).max(300).optional(),
        translations: z.any().optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectFlashcardSet(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "flashcard.upsert_card",
    {
      title: "Create, edit, or delete single Flashcard",
      description: "Create, update, or remove a single Flashcard inside a set. Supports replaceFront/replaceBack and goes live immediately if the card is published.",
      inputSchema: {
        setId: idSchema,
        cardId: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        front: z.string().trim().min(1).max(4000).optional(),
        back: z.string().trim().min(1).max(8000).optional(),
        explanation: z.string().max(8000).nullable().optional(),
        replaceFront: replaceTextSchema.optional(),
        replaceBack: replaceTextSchema.optional(),
        translations: z.any().optional(),
        ideaIds: z.array(idSchema).optional(),
        publish: z.boolean().optional(),
        remove: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectFlashcard(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "flashcard.set_status",
    {
      title: "Set Flashcard or Set status",
      description: "Publish, revert to draft, or retire a Flashcard set or a single card.",
      inputSchema: {
        targetType: z.enum(["set", "card"]),
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        status: z.enum(["draft", "published", "retired"]),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        if (input.status === "published") requireMcpScope(principal, "authoring:publish");
        else if (input.status === "retired") requireMcpScope(principal, "authoring:withdraw");
        else requireMcpScope(principal, "authoring:stage");
        return setDirectFlashcardStatus(db, { ...input, actorId: principal.actorId, canPublish, canWithdraw });
      }),
  );

  // ---------------- SOLUTION COLLECTION TOOLS ----------------
  reg.registerTool(
    "solution.list",
    {
      title: "List Solution collections",
      description: "List standalone Solution collections directly from the database by course, chapter, and status.",
      inputSchema: {
        courseId: idSchema,
        chapterId: idSchema.optional(),
        status: z.enum(["draft", "published", "withdrawn"]).optional(),
        query: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return listDirectSolutions(db, input);
      }),
  );

  reg.registerTool(
    "solution.get",
    {
      title: "Get Solution collection or single item",
      description: "Read a Solution collection (set outlineOnly: true for a compact list of item/step IDs, or pass itemId to inspect one item).",
      inputSchema: {
        id: idSchema,
        itemId: idSchema.optional(),
        outlineOnly: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectSolution(db, input);
      }),
  );

  reg.registerTool(
    "solution.upsert",
    {
      title: "Create or edit Solution collection",
      description: "Create a new Solution collection directly (no bundle required) or update an existing collection.",
      inputSchema: {
        id: idSchema.optional(),
        expectedRevision: optionalRevisionSchema,
        courseId: idSchema.optional(),
        chapterId: idSchema.optional(),
        title: z.string().trim().min(1).max(300).optional(),
        translations: z.any().optional(),
        items: z.array(z.any()).optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return upsertDirectSolution(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "solution.patch_item",
    {
      title: "Patch single Solution item or step",
      description: "Add, update, delete, or apply replaceText on a single item or step inside a Solution collection. Live collections update immediately with an audit snapshot.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        op: z.enum(["upsert", "delete"]).optional(),
        itemId: idSchema,
        item: z.any().optional(),
        stepId: idSchema.optional(),
        replaceText: replaceTextSchema.optional(),
        title: z.string().trim().min(1).max(300).optional(),
        hintMarkdown: z.string().trim().min(1).max(1200).optional(),
        publish: z.boolean().optional(),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        return patchDirectSolutionItem(db, { ...input, actorId: principal.actorId, canPublish });
      }),
  );

  reg.registerTool(
    "solution.set_status",
    {
      title: "Set Solution collection status",
      description: "Publish, revert to draft, or withdraw a Solution collection directly.",
      inputSchema: {
        id: idSchema,
        expectedRevision: optionalRevisionSchema,
        status: z.enum(["draft", "published", "withdrawn"]),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        if (input.status === "published") requireMcpScope(principal, "authoring:publish");
        else if (input.status === "withdrawn") requireMcpScope(principal, "authoring:withdraw");
        else requireMcpScope(principal, "authoring:stage");
        return setDirectSolutionStatus(db, { ...input, actorId: principal.actorId, canPublish, canWithdraw });
      }),
  );

  // ---------------- MIGRATION TOOLS ----------------
  reg.registerTool(
    "content.migration_status",
    {
      title: "Check non-bundle migration status",
      description:
        "Inspect how many existing Ideas, Articles, Diktats, Flashcards, and Solution Collections are ready for direct editing and list any pending legacy bundle drafts that can be migrated.",
      inputSchema: {
        courseId: idSchema.optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:read");
        return getDirectMigrationStatus(db, input);
      }),
  );

  reg.registerTool(
    "content.migrate_bundle_draft",
    {
      title: "Migrate legacy bundle draft to direct entities",
      description:
        "Convert a pending unpublished Idea or Product bundle import (impor_bundle) into directly editable non-bundle draft entities in the database, then mark the legacy bundle draft as withdrawn.",
      inputSchema: {
        importId: idSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ importId }) =>
      runDirectTool(async () => {
        requireMcpScope(principal, "authoring:stage");
        requireMcpScope(principal, "authoring:withdraw");
        return migrateBundleDraftToDirect(db, { actorId: principal.actorId, importId });
      }),
  );
}
