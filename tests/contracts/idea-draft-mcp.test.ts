import { expect, test } from "bun:test";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAuthoringMcpServer } from "@/lib/authoring/mcp-server";
import { issueMcpBootstrapToken } from "@/lib/authoring/mcp-workflows";
import { issueBoundMcpRunToken } from "../helpers/mcp-run";
import { ideaDraftFixture } from "../helpers/idea-draft";

const principal = { userId: "author", actorId: "author", sessionId: "session", authMethod: "session" as const, scopes: ["authoring:read", "authoring:stage"] };

async function call(toolName: string, scopes: string[], args: Record<string, unknown>) {
  const server = createAuthoringMcpServer({ ...principal, scopes });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request("http://localhost/api/mcp/authoring", {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: args } }),
    }));
    expect(response.status).toBe(200);
    return await response.json() as { result?: { isError?: boolean; structuredContent?: Record<string, unknown> } };
  } finally { await server.close(); }
}

function request(actorId = "author") {
  const { input, sourcePack } = ideaDraftFixture();
  const bootstrapToken = issueMcpBootstrapToken({ actorId, sessionId: "session", stage: "idea",
    clientCapabilities: { independentSubagents: true, localArtifactFiles: true, pdfRendering: true } });
  const runToken = issueBoundMcpRunToken({ courseId: "course", chapterId: "chapter",
    sourcePackId: sourcePack.manifest.packId, sourcePackImportId: "source-import", sourcePackChecksum: sourcePack.archive.checksum,
  }, bootstrapToken);
  return { runToken, bootstrapToken, draftKey: "first", draft: input };
}

test("legacy authoring.create_idea_draft returns BUNDLE_AUTHORING_DISABLED with direct idea tool guidance", async () => {
  const body = await call("authoring.create_idea_draft", principal.scopes, request());
  expect(body.result).toMatchObject({
    isError: true,
    structuredContent: {
      ok: false,
      error: "BUNDLE_AUTHORING_DISABLED",
      legacyTool: "authoring.create_idea_draft",
    },
  });
});

test("legacy authoring.submit_idea_bundle returns BUNDLE_AUTHORING_DISABLED", async () => {
  const req = request();
  const body = await call("authoring.submit_idea_bundle", principal.scopes, {
    runToken: req.runToken,
    filename: "idea.zip",
    bundleBase64: "UEsDBAo=",
    bootstrapToken: req.bootstrapToken,
  });
  expect(body.result).toMatchObject({
    isError: true,
    structuredContent: {
      ok: false,
      error: "BUNDLE_AUTHORING_DISABLED",
      legacyTool: "authoring.submit_idea_bundle",
    },
  });
});
