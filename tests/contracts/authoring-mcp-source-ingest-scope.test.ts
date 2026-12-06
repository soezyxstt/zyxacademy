import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

const stageSourcePackSpy = mock(async (input: any) => ({
  importId: "import-ingest-scope-test",
  packId: input.sourcePack.manifest.packId as string,
  checksum: input.sourcePack.archive.checksum as string,
  sourceKey: "overhaul/source-packs/ingest-scope-test.zip",
  created: true,
  status: "validated" as const,
  documentCount: input.sourcePack.documents.length as number,
}));

mock.module("server-only", () => ({}));
mock.module("@/lib/bundle/source-staging", () => ({
  stageSourcePack: stageSourcePackSpy,
  normalizeSourcePackChecksum: (value: string) => value,
  reconcileSourcePackImportIds: (values: string[]) => values,
  reconcileSourcePackChecksums: async (values: unknown[]) => values,
  listSourcePackImports: async () => [],
  resolveSourcePackImport: async () => { throw new Error("SOURCE_PACK_IMPORT_NOT_FOUND"); },
  getSourcePackImport: async () => null,
  downloadSourcePackBytes: async () => { throw new Error("SOURCE_PACK_BYTES_NOT_AVAILABLE"); },
  readStoredSourcePack: async () => { throw new Error("SOURCE_PACK_NOT_AVAILABLE"); },
  readStoredSourcePackDocument: async () => { throw new Error("SOURCE_PACK_DOCUMENT_NOT_AVAILABLE"); },
}));

const { createAuthoringMcpServer } = await import("@/lib/authoring/mcp-server");

process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-for-source-ingest-scope";

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sourcePack(original: Uint8Array): Uint8Array {
  const markdown = strToU8("<!-- source-unit: 1 -->\n# Vektor\nBesaran memiliki arah.\n");
  const coverage = {
    documentId: "source-doc-001",
    status: "complete",
    expectedUnits: 1,
    processedUnits: [1],
    inventory: { headings: 1, formulas: 0, tables: 0, examples: 0, applications: 0, visuals: 0, questions: 0, solutions: 0 },
    outputCounts: { headings: 1, formulas: 0, tables: 0, examples: 0, applications: 0, visualExplanations: 0, questions: 0, solutions: 0 },
    unresolved: [],
    reviewPasses: ["inventory", "transcription", "visual", "reconciliation"],
  };
  const manifest = {
    schemaVersion: "zyx-source-pack.v1",
    packId: "source-pack-ingest-scope",
    name: "Ingest Scope",
    language: "id",
    createdAt: "2026-08-28T00:00:00.000Z",
    generator: { provider: "google", model: "test", promptVersion: "stored-source.v1" },
    documents: [{
      id: "source-doc-001",
      title: "Materi Vektor",
      originalFilename: "materi.pdf",
      originalMediaType: "application/pdf",
      originalSha256: digest(original),
      role: "material",
      unitKind: "page",
      expectedUnits: 1,
      markdownPath: "documents/001-materi.md",
      coveragePath: "coverage/source-doc-001.json",
      markdownSha256: digest(markdown),
    }],
  };
  return zipSync({
    "manifest.json": strToU8(`${JSON.stringify(manifest)}\n`),
    "documents/001-materi.md": markdown,
    "coverage/source-doc-001.json": strToU8(`${JSON.stringify(coverage)}\n`),
  });
}

async function callSourceIngest(scopes: string[]) {
  const original = strToU8("stored pdf bytes");
  const server = createAuthoringMcpServer({
    userId: "test-admin",
    actorId: "test-admin",
    sessionId: "test-session",
    scopes,
    authMethod: "session" as const,
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request("http://localhost/api/mcp/authoring", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "source.ingest",
          arguments: {
            filename: "source-pack.zip",
            contentBase64: Buffer.from(sourcePack(original)).toString("base64"),
            originals: [{ documentId: "source-doc-001", contentBase64: Buffer.from(original).toString("base64") }],
          },
        },
      }),
    }));
    return await response.json() as { result?: { isError?: boolean; structuredContent?: any } };
  } finally {
    await server.close();
  }
}

describe("source.ingest scope", () => {
  beforeEach(() => {
    stageSourcePackSpy.mockClear();
  });

  it("rejects a read-only principal before any staging call", async () => {
    const body = await callSourceIngest(["authoring:read"]);
    expect(body.result?.isError).toBe(true);
    expect(body.result?.structuredContent).toMatchObject({
      error: "AUTHORING_MCP_SCOPE_REQUIRED",
      detail: "authoring:stage",
      requiredScope: "authoring:stage",
    });
    expect(stageSourcePackSpy).not.toHaveBeenCalled();
  });

  it("keeps staging unchanged for a stage principal", async () => {
    const body = await callSourceIngest(["authoring:read", "authoring:stage"]);
    expect(body.result?.isError).not.toBe(true);
    expect(body.result?.structuredContent).toMatchObject({
      ok: true,
      persisted: { importId: "import-ingest-scope-test", packId: "source-pack-ingest-scope", created: true },
    });
    expect(stageSourcePackSpy).toHaveBeenCalledTimes(1);
  });
});
