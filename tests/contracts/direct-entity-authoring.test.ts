import { describe, expect, test } from "bun:test";
import {
  DIRECT_AUTHORING_TOOL_NAMES,
  MCP_TOOL_NAME_MAX_LENGTH,
  portableMcpToolName,
} from "@/lib/authoring/mcp-tool-names";
import {
  applyTextReplace,
  assertExpectedRevision,
  assertStatusTransitionScope,
  computeRevisionToken,
  decodeArticleVisuals,
  decodeBlockContent,
  decodeSectionPedagogy,
  DirectAuthoringError,
  encodeArticleVisuals,
  encodeBlockContent,
  encodeSectionPedagogy,
  resolvePublishTarget,
} from "@/lib/authoring/direct";
import { bundleDisabledResponse, registerDirectAuthoringTools } from "@/lib/authoring/direct-mcp";
import { PortableMcpServer } from "@/lib/authoring/mcp-portable-server";
import type { McpPrincipal } from "@/lib/authoring/mcp-auth";

describe("Direct entity authoring contracts", () => {
  test("all direct authoring tool names satisfy portable naming rules and register cleanly", () => {
    const portableNames = new Set<string>();
    for (const canonical of DIRECT_AUTHORING_TOOL_NAMES) {
      const portable = portableMcpToolName(canonical);
      expect(portable.length).toBeLessThanOrEqual(MCP_TOOL_NAME_MAX_LENGTH);
      expect(portableNames.has(portable)).toBe(false);
      portableNames.add(portable);
    }

    const server = new PortableMcpServer({ name: "zyx-test", version: "1.0.0" }, { capabilities: { tools: {} } });
    const principal: McpPrincipal = {
      userId: "admin-1",
      actorId: "admin-1",
      sessionId: "sess-1",
      scopes: ["authoring:read", "authoring:stage", "authoring:publish", "authoring:withdraw"],
      authMethod: "session",
    };
    expect(() => registerDirectAuthoringTools(server, principal)).not.toThrow();
  });

  test("applyTextReplace performs safe targeted paragraph edits", () => {
    const original = "Paragraf pertama tentang integral.\n\nParagraf kedua membahas turunan parsial.";
    const edited = applyTextReplace(original, {
      find: "membahas turunan parsial",
      replace: "membahas aturan rantai",
    });
    expect(edited).toContain("membahas aturan rantai");
    expect(edited).toContain("Paragraf pertama tentang integral.");

    expect(() => applyTextReplace(original, { find: "tidak ada", replace: "baru" })).toThrow(DirectAuthoringError);
    try {
      applyTextReplace(original, { find: "tidak ada", replace: "baru" });
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("TEXT_TARGET_NOT_FOUND");
    }

    const dup = "foo bar foo";
    try {
      applyTextReplace(dup, { find: "foo", replace: "baz" });
      expect.unreachable();
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("TEXT_TARGET_AMBIGUOUS");
    }
    expect(applyTextReplace(dup, { find: "foo", replace: "baz", replaceAll: true })).toBe("baz bar baz");

    // Preserve LaTeX dollar patterns ($$, $', $&) literally
    const mathSrc = "Rumus lama: $f(x) = x^2$.";
    const mathEdited = applyTextReplace(mathSrc, {
      find: "$f(x) = x^2$",
      replace: "$$f'(x) = 2x$$ dan $&$",
    });
    expect(mathEdited).toBe("Rumus lama: $$f'(x) = 2x$$ dan $&$.");
  });

  test("article reader markers round-trip cleanly without losing structured payloads", () => {
    const visuals = [{ id: "vis-1", type: "graph" }];
    const encodedMd = encodeArticleVisuals("# Judul Artikel", visuals);
    expect(encodedMd).toContain("<!--__ZYX_V3_ARTICLE_VISUALS__:");
    const decodedMd = decodeArticleVisuals(encodedMd);
    expect(decodedMd.cleanMarkdown).toBe("# Judul Artikel");
    expect(decodedMd.visuals).toEqual(visuals);

    const encodedSec = encodeSectionPedagogy("Memahami limit", { emphasis: "core" });
    const decodedSec = decodeSectionPedagogy(encodedSec);
    expect(decodedSec.cleanObjective).toBe("Memahami limit");
    expect(decodedSec.pedagogy).toEqual({ emphasis: "core" });

    const parts = [{ id: "p-1", kind: "markdown" as const, markdown: "Halo dunia" }];
    const encodedBlk = encodeBlockContent({
      payloadVersion: "4",
      cleanContent: "Ringkasan blok",
      visualIds: ["vis-1"],
      parts,
    });
    expect(encodedBlk).toContain("<!--__ZYX_V4_BLOCK_PAYLOAD__:");
    const decodedBlk = decodeBlockContent(encodedBlk);
    expect(decodedBlk.cleanContent).toBe("Ringkasan blok");
    expect(decodedBlk.visualIds).toEqual(["vis-1"]);
    expect(decodedBlk.parts).toEqual(parts);

    // Removing parts downgrades payload marker to V3 so reader does not throw ARTICLE_V4_PAYLOAD_INVALID
    const downgraded = encodeBlockContent({
      payloadVersion: "4",
      cleanContent: "Hanya teks dan visual",
      visualIds: ["vis-1"],
      parts: undefined,
    });
    expect(downgraded).toContain("<!--__ZYX_V3_BLOCK_PAYLOAD__:");
  });

  test("optimistic locking detects stale revisions", () => {
    const revA = computeRevisionToken(["art-1", 1, "published", "hash-a"]);
    const revB = computeRevisionToken(["art-1", 1, "published", "hash-b"]);
    expect(() => assertExpectedRevision(revA, revA)).not.toThrow();
    try {
      assertExpectedRevision(revB, revA);
      expect.unreachable();
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("REVISION_CONFLICT");
    }
  });

  test("resolvePublishTarget allows direct live edits on published items when authorized", () => {
    expect(resolvePublishTarget({ isNew: true, canPublish: true })).toBe("draft");
    expect(resolvePublishTarget({ isNew: true, publish: true, canPublish: true })).toBe("published");
    expect(resolvePublishTarget({ isNew: false, currentStatus: "published", canPublish: true })).toBe("published");
    expect(resolvePublishTarget({ isNew: false, currentStatus: "published", publish: false, canPublish: true })).toBe("draft");

    try {
      resolvePublishTarget({ isNew: false, currentStatus: "published", canPublish: false });
      expect.unreachable();
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
    }

    // Stage-only caller cannot unpublish live content either
    try {
      resolvePublishTarget({ isNew: false, currentStatus: "published", publish: false, canPublish: false });
      expect.unreachable();
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
    }

    try {
      assertStatusTransitionScope({ currentStatus: "published", targetStatus: "draft", canPublish: false, canWithdraw: false });
      expect.unreachable();
    } catch (error) {
      expect((error as DirectAuthoringError).code).toBe("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
    }
  });

  test("bundleDisabledResponse returns structured error with direct tool guidance", () => {
    const res = bundleDisabledResponse("authoring.create_product_draft");
    expect(res.isError).toBe(true);
    const payload = res.structuredContent as Record<string, unknown>;
    expect(payload.error).toBe("BUNDLE_AUTHORING_DISABLED");
    expect(payload.legacyTool).toBe("authoring.create_product_draft");
    expect(payload.recommendedTools).toBeDefined();
  });
});
