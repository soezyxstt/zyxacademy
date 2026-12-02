import { expect, mock, test } from "bun:test";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { FORMS_PREVIEW_URI, FORMS_SUMMARY_URI } from "@/lib/admin-mcp/forms-ui";
import { LEGACY_DIKTAT_PDF_TOOL, MCP_SERVER_IDS } from "@/lib/authoring/mcp-tool-names";
import { flexibleRevisionContract } from "@/lib/authoring/mcp-workflows";
mock.module("server-only", () => ({}));
const { createAuthoringMcpServer } = await import("@/lib/authoring/mcp-server");
const principal = { userId: "fixture", actorId: "fixture", sessionId: "fixture", authMethod: "oauth" as const, scopes: ["authoring:read"] };
async function rpc(method: string, params?: unknown) {
  const server = createAuthoringMcpServer(principal);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(new Request("http://localhost/api/mcp/authoring", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
    return await response.json();
  } finally { await server.close(); }
}
test("tool catalog publishes mutation schemas and UI binding; original tools coexist", async () => {
  const response = await rpc("tools/list", {});
  expect(response.error).toBeUndefined();
  const tools = response.result.tools;
  expect(new Set(tools.map((tool: any) => tool.name)).size).toBe(tools.length);
  expect(tools.some((tool: any) => tool.name.startsWith("pka_"))).toBe(false);
  for (const tool of tools) {
    expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,40}$/);
    for (const id of Object.values(MCP_SERVER_IDS)) expect(`mcp_${id}_${id}_${tool.name}`).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  }
  const adminTools = tools.filter((tool: any) => /^(forms|shortlinks|courses|chapters|materials|videos|groups|tokens|users|links|blog|schedules|tutorial|enrollments|notifications|media|analytics|settings|adminjobs|jobs|meet|generation)_/.test(tool.name));
  expect(adminTools.length).toBeGreaterThan(100);
  for (const tool of adminTools) {
    expect(tool.inputSchema.required).toContain("expectedEnvironment");
    expect(tool.inputSchema.required).toContain("expectedOrigin");
  }
  const create = tools.find((tool: any) => tool.name === "forms_create");
  expect(create.annotations.readOnlyHint).toBe(false);
  expect(create.inputSchema.required).toContain("requestKey");
  expect(create.inputSchema.required).toContain("expectedEnvironment");
  expect(create.inputSchema.required).toContain("expectedOrigin");
  expect(tools.some((tool: any) => tool.name === "admin_environment")).toBe(true);
  expect(tools.find((tool: any) => tool.name === "forms_preview")._meta.ui.resourceUri).toBe(FORMS_PREVIEW_URI);
  expect(tools.some((tool: any) => tool.name === "workflow_get_playbook")).toBe(true);
  expect(tools.some((tool: any) => tool.name === "authoring_solution_review_context")).toBe(true);
});
test("transport lists and accepts the legacy Diktat PDF operation under its advertised name", async () => {
  const descriptor = flexibleRevisionContract("product").legacyDiktatPdf!;
  expect(descriptor.tool).toBe(LEGACY_DIKTAT_PDF_TOOL);
  const listed = await rpc("tools/list", {});
  const tool = listed.result.tools.find((item: { name: string }) => item.name === descriptor.callName);
  expect(tool.inputSchema.required).toEqual(expect.arrayContaining([...descriptor.input]));
  for (const name of [descriptor.tool, descriptor.callName]) {
    const called = await rpc("tools/call", { name, arguments: { importId: "legacy-draft", expectedRevision: "a".repeat(64), productId: "diktat", bootstrapToken: "stub", runToken: "stub", requestId: "11111111-1111-4111-8111-111111111111" } });
    expect(called.result.structuredContent).toMatchObject({ ok: false, error: "AUTHORING_MCP_SCOPE_REQUIRED", requiredScope: "authoring:stage" });
  }
  const patch = listed.result.tools.find((item: { name: string }) => item.name === "authoring_patch_revision");
  expect(JSON.stringify(patch.inputSchema)).toContain("upgrade_article_v5");
  expect(JSON.stringify(patch.inputSchema)).toContain("parts[pin-id].visualId");
});
test("UI resources remain readable after skills registration, even with no skill artifact", async () => {
  for (const uri of [FORMS_PREVIEW_URI, FORMS_SUMMARY_URI]) {
    const response = await rpc("resources/read", { uri });
    expect(response.error).toBeUndefined();
    expect(response.result.contents[0].mimeType).toBe("text/html;profile=mcp-app");
    expect(response.result.contents[0].text).toContain("form-action 'none'");
  }
  const listed = await rpc("resources/list", {});
  expect(listed.result.resources.map((resource: any) => resource.uri)).toContain(FORMS_PREVIEW_URI);
});
test("original authoring grant cannot execute a new admin mutation", async () => {
  for (const name of ["forms_create", "forms.create"]) {
    const response = await rpc("tools/call", { name, arguments: { expectedEnvironment: "local", expectedOrigin: "http://localhost:3000", requestKey: "fixture-create", definition: { title: "Fixture", slug: "fixture", questions: [{ title: "Name", type: "TEXT" }] } } });
    expect(response.result.isError).toBe(true);
    expect(response.result.structuredContent.error).toBe("AUTHORING_MCP_SCOPE_REQUIRED");
  }
});
