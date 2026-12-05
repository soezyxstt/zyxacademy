export const MCP_TOOL_NAME_MAX_LENGTH = 40;
export const LEGACY_DIKTAT_PDF_TOOL = "authoring.request_legacy_diktat_pdf";

export const MCP_TOOL_NAMING = {
  pattern: "^[a-zA-Z0-9_-]{1,40}$",
  maxLength: MCP_TOOL_NAME_MAX_LENGTH,
  rule: "replace dots with underscores",
  aliases: {
    "authoring.get_solution_collection_review_context": "authoring_solution_review_context",
  },
  canonicalOperationIdsPreserved: true,
  legacyCallsAccepted: true,
} as const;

export const MCP_SERVER_IDS = {
  staging: "zyx-stg",
  production: "zyx-prd",
  local: "zyx-local",
} as const;

export const MODULAR_ASSESSMENT_TOOL_NAMES = [
  "authoring.upsert_assessment",
  "authoring.list_assessment_questions",
  "authoring.upsert_question",
  "authoring.update_question_explanation",
] as const;

export const DIRECT_AUTHORING_TOOL_NAMES = [
  "idea.list",
  "idea.get",
  "idea.upsert",
  "idea.upsert_section",
  "idea.upsert_relation",
  "idea.set_status",
  "article.list",
  "article.get_outline",
  "article.get_block",
  "article.upsert",
  "article.upsert_section",
  "article.patch_block",
  "article.set_status",
  "diktat.list",
  "diktat.get",
  "diktat.upsert",
  "diktat.patch",
  "diktat.set_status",
  "flashcard.list_sets",
  "flashcard.get_set",
  "flashcard.upsert_set",
  "flashcard.upsert_card",
  "flashcard.set_status",
  "solution.list",
  "solution.get",
  "solution.upsert",
  "solution.patch_item",
  "solution.set_status",
  "content.migration_status",
  "content.migrate_bundle_draft",
] as const;

const portableNamePattern = new RegExp(MCP_TOOL_NAMING.pattern);

/** Call names are portable; persisted operation IDs and OAuth scopes stay unchanged. */
export function portableMcpToolName(canonicalName: string): string {
  const aliases: Readonly<Record<string, string>> = MCP_TOOL_NAMING.aliases;
  const name = Object.hasOwn(aliases, canonicalName) ? aliases[canonicalName] : canonicalName.replaceAll(".", "_");
  if (!portableNamePattern.test(name)) throw new Error(`MCP_TOOL_NAME_INVALID:${canonicalName}`);
  return name;
}

/** Each server builds this map during registration, before any stateless request. */
export class McpToolNameMap {
  private readonly aliases = new Map<string, string>();
  private readonly canonicalNames = new Map<string, string>();

  assertAvailable(canonicalName: string): string {
    const alias = portableMcpToolName(canonicalName);
    if (this.canonicalNames.has(canonicalName)) throw new Error(`MCP_TOOL_NAME_DUPLICATE:${canonicalName}`);
    if (this.aliases.has(alias) || this.aliases.has(canonicalName) || this.canonicalNames.has(alias)) {
      throw new Error(`MCP_TOOL_NAME_COLLISION:${canonicalName}`);
    }
    return alias;
  }

  register(canonicalName: string): void {
    const alias = this.assertAvailable(canonicalName);
    this.canonicalNames.set(canonicalName, alias);
    this.aliases.set(alias, canonicalName);
  }

  portableName(canonicalName: string): string {
    const alias = this.canonicalNames.get(canonicalName);
    if (!alias) throw new Error(`MCP_TOOL_NAME_UNREGISTERED:${canonicalName}`);
    return alias;
  }

  canonicalName(callName: string): string {
    return this.aliases.get(callName) ?? callName;
  }
}
