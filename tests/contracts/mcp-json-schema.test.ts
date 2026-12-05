import { beforeAll, describe, expect, mock, test } from "bun:test";
import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { limitChapterUpgrade } from "../fixtures/authoring/chapter-article-upgrade";
mock.module("server-only", () => ({}));
const { createAuthoringMcpServer } = await import("@/lib/authoring/mcp-server");

const principal = { userId: "fixture", actorId: "fixture", sessionId: "fixture", authMethod: "oauth" as const, scopes: ["authoring:read", "authoring:stage"] };
const dialects = [
  { name: "Draft-07", meta: "http://json-schema.org/draft-07/schema#", validator: new Ajv({ allErrors: true, strict: false, strictNumbers: true }) },
  { name: "Draft 2020-12", meta: "https://json-schema.org/draft/2020-12/schema", validator: new Ajv2020({ allErrors: true, strict: false, strictNumbers: true }) },
];

async function rpc(method: string, params: Record<string, unknown>, scopes = principal.scopes) {
  const server = createAuthoringMcpServer({ ...principal, scopes });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request("http://localhost/api/mcp/authoring", {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }));
    expect(response.status).toBe(200);
    return await response.json();
  } finally { await server.close(); }
}

let tools: Tool[];
beforeAll(async () => {
  const listed = await rpc("tools/list", {});
  expect(listed.error).toBeUndefined();
  tools = listed.result.tools;
  // Exact count from the real tools/list above; regenerate when tools change and update docs/operations/mcp-host-compatibility.md in the same change.
  expect(tools.length).toBe(232);
});

describe("public MCP JSON Schema compatibility", () => {
  test("validates every advertised input and output schema against both official meta-schemas", () => {
    const failures: Array<{ tool: string; schema: string; dialect: string; errors: unknown }> = [];
    for (const tool of tools) {
      for (const [key, schema] of [["inputSchema", tool.inputSchema], ["outputSchema", tool.outputSchema]] as const) {
        if (schema === undefined) continue;
        for (const { name, meta, validator } of dialects) {
          if (!validator.validate(meta, schema)) failures.push({ tool: tool.name, schema: key, dialect: name, errors: validator.errors });
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test("the 2020-12 meta-schema rejects the legacy tuple syntax", () => {
    const legacyTuple = { type: "array", items: Array.from({ length: 4 }, () => ({ type: "number" })) };
    expect(dialects[0].validator.validate(dialects[0].meta, legacyTuple)).toBe(true);
    expect(dialects[1].validator.validate(dialects[1].meta, legacyTuple)).toBe(false);
  });

  test("the published figure crop accepts exactly four normalized numbers in both dialects", () => {
    const figure = tools.find(tool => tool.name === "source_extract_figure");
    expect(figure).toBeDefined();
    const crop = figure!.inputSchema.properties!.crop as Record<string, unknown>;
    expect(crop).toMatchObject({ type: "array", items: { type: "number", minimum: 0, maximum: 1 }, minItems: 4, maxItems: 4 });
    expect(Array.isArray(crop.items)).toBe(false);
    for (const { validator } of dialects) {
      const validate = validator.compile(crop);
      expect(validate([0, 0, 0.5, 1])).toBe(true);
      for (const invalid of [[], [0, 0, 1], [0, 0, 1, 1, 1], [0, 0, "1", 1], [-0.1, 0, 1, 1], [0, 0, 1.1, 1]]) {
        expect(validate(invalid)).toBe(false);
      }
    }
  });

  test("the SDK rejects malformed and reversed crops before the source handler", async () => {
    const input = {
      fileKey: "fixture", pageNumber: 1, attribution: "Fixture", permission: "owned", sourceVisualId: "figure",
      sourcePackChecksum: "a".repeat(64), sourcePackImportId: "pack", sourceDocumentId: "source",
      runToken: "invalid-run", bootstrapToken: "invalid-bootstrap",
    };
    for (const crop of [[0, 0, 1], [0, 0, 1, 1, 1], [0, 0, "1", 1], [-0.1, 0, 1, 1], [0, 0, 0, 1], [0, 1, 1, 0]]) {
      const response = await rpc("tools/call", { name: "source_extract_figure", arguments: { ...input, crop } });
      expect(response.result.isError).toBe(true);
      expect(response.result.structuredContent).toBeUndefined();
      expect(response.result.content[0].text).toContain("crop");
    }
    const validCrop = await rpc("tools/call", { name: "source_extract_figure", arguments: { ...input, crop: [0, 0, 0.5, 1] } });
    expect(validCrop.result.structuredContent.error).toBe("AUTHORING_MCP_TOKEN_INVALID");
  });

  test("the registered patch tool accepts a chapter upgrade and its paired edits", async () => {
    const tool = tools.find(tool => tool.name === "authoring_patch_revision")!;
    const { bundle } = buildLocalVerificationFixture();
    const article = bundle.products.find(product => product.productType === "article")!;
    const diktat = bundle.products.find(product => product.productType === "diktat")!;
    const operations = limitChapterUpgrade(article, diktat);
    // Match a client's JSON encoding, including omitted optional fields.
    const input = JSON.parse(JSON.stringify({
      kind: "product", importId: "v4-draft", expectedRevision: bundle.checksum, bootstrapToken: "fixture",
      responseMode: "compact", operations,
    }));
    const { $schema: _dialect, ...patchSchema } = tool.inputSchema;
    for (const { validator } of dialects) {
      const validate = validator.compile(patchSchema);
      expect(validate(input)).toBe(true);
      expect(validate({ ...input, operations: [{ ...operations[0], field: "schemaVersion" }] })).toBe(false);
      expect(validate({ ...input, operations: [{ ...operations[0], target: { entityType: "diktat", entityId: diktat.id } }] })).toBe(false);
    }
    for (const name of [tool.name, "authoring.patch_revision"]) {
      const response = await rpc("tools/call", { name, arguments: input }, ["authoring:read"]);
      expect(response.result.structuredContent).toMatchObject({ error: "AUTHORING_MCP_SCOPE_REQUIRED", requiredScope: "authoring:stage" });
    }
  });

  test("patch discovery and calls reject invalid cross-field combinations", async () => {
    const tool = tools.find(tool => tool.name === "authoring_patch_revision")!;
    const input = { kind: "product", importId: "draft", expectedRevision: "a".repeat(64), bootstrapToken: "fixture" };
    const target = { entityType: "article", entityId: "article" };
    const edit = { op: "set", target, field: "title", value: "Revised title" };
    const review = { entityId: "diktat", sourceArticleId: "article", expectedArticleHash: "b".repeat(64), unitIds: ["unit"], notes: "The formula still matches the source." };
    const invalid = [
      { ...input, kind: "idea", operations: [{ op: "upgrade_article_v5", target }] },
      { ...input, operations: [] },
      { ...input, operations: [edit], refreshPrintEvidence: true },
      { ...input, operations: [], derivedContentReviews: [review], refreshPrintEvidence: true },
    ];
    const { $schema: _dialect, ...patchSchema } = tool.inputSchema;
    for (const { validator } of dialects) {
      const validate = validator.compile(patchSchema);
      for (const args of invalid) expect(validate(args)).toBe(false);
      expect(validate({ ...input, kind: "idea", operations: [], refreshPrintEvidence: true })).toBe(false);
      expect(validate({ ...input, kind: "idea", operations: [], derivedContentReviews: [review] })).toBe(false);
      expect(validate({ ...input, kind: "idea", operations: [edit], derivedContentReviews: [review] })).toBe(false);
      expect(validate({ ...input, kind: "idea", operations: [edit] })).toBe(true);
      expect(validate({ ...input, kind: "idea", operations: [edit], refreshPrintEvidence: false })).toBe(true);
      expect(validate({ ...input, operations: [], derivedContentReviews: [review] })).toBe(true);
      expect(validate({ ...input, operations: [], refreshPrintEvidence: true })).toBe(true);
    }
    for (const args of invalid) {
      const response = await rpc("tools/call", { name: tool.name, arguments: args });
      expect(response.result).toMatchObject({ isError: true, structuredContent: { error: "REVISION_INPUT_INVALID" } });
    }
  });
});
