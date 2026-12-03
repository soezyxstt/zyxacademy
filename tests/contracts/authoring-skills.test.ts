import { afterAll, describe, expect, it } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { unzipSync } from "fflate";
import { registerAuthoringSkills } from "../../lib/authoring/mcp-skills";
import { loadSkillCatalog, safeSkillPath, skillDigest, validateSkillEntry, type SkillCatalogProfile } from "../../lib/authoring/skill-catalog";
import { buildSkillArtifact, localSkillSourceDigest, parseSkillFrontmatter } from "../../scripts/build-authoring-skills";
import { smokeAuthoringSkills } from "../../scripts/smoke-authoring-skills";
import { buildPlaybookResponse, evaluatePlaybookCompatibility } from "../../lib/authoring/mcp-playbook";

mkdirSync(resolve("artifacts/authoring-skills-tests"), { recursive: true });
const temporary = mkdtempSync(resolve("artifacts/authoring-skills-tests", "run-"));
afterAll(() => rmSync(temporary, { recursive: true, force: true }));
const source = resolve(temporary, "source");
const canonicalNames = ["zyx-authoring-pipeline", ...Array.from({ length: 20 }, (_, i) => `workflow-${i}`)];
const names = canonicalNames.map((name) => `${name}-stg`);
mkdirSync(resolve(source, "skills"), { recursive: true });
writeFileSync(resolve(source, "release.json"), JSON.stringify({ skills: names }));
for (const name of names) {
  mkdirSync(resolve(source, "skills", name, "references"), { recursive: true });
  writeFileSync(resolve(source, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: |\n  Author ${name}.\nmetadata:\n  owner: Zyx\n---\nUse endpoint \`https://staging.zyxacademy.com/api/mcp/authoring\`.\n`);
  writeFileSync(resolve(source, "skills", name, "references", "evidence.bin"), Buffer.from([0xff, 0, 0xfe]));
}
const root = resolve(temporary, "artifact");
const provenance = { repository: "https://github.com/soezyxstt/zyx-authoring-mcp.git", commit: "a".repeat(40), environment: "staging" as const };
const manifest = buildSkillArtifact(source, root, provenance);

async function rpc(profile: SkillCatalogProfile, method: string, params: object = {}, artifactRoot = root, environment?: "local" | "staging" | "production") {
  const server = new McpServer({ name: "skills-test", version: "1.0.0" });
  registerAuthoringSkills(server, profile, artifactRoot, environment);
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

describe("authoring skills distribution", () => {
  it("advertises the extension in initialization, outside experimental", async () => {
    const { result } = await rpc("chatgpt", "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(result.capabilities.extensions).toEqual({ "io.modelcontextprotocol/skills": {} });
    expect(result.capabilities.resources).toEqual({});
    expect(result.capabilities.experimental).toBeUndefined();
  });

  it("keeps more than 20 independently discoverable skills and paginates deterministically", async () => {
    const entries = [];
    let cursor;
    do {
      const { result } = await rpc("all", "skills/list", cursor ? { cursor } : {});
      expect(result.skills.length).toBeLessThanOrEqual(5);
      entries.push(...result.skills);
      cursor = result.nextCursor;
    } while (cursor);
    expect(entries).toEqual(manifest.catalogs.all);
    expect(entries.length).toBe(21);
    for (const entry of entries) expect((await rpc("all", "skills/get", { uri: entry.uri })).result.skill).toEqual(entry);
  });

  it("imports all workflow bytes through one router, with working relative directory layout", async () => {
    const { result } = await rpc("chatgpt", "skills/list");
    expect(result.skills).toEqual(manifest.catalogs.chatgpt);
    expect(result.nextCursor).toBeUndefined();
    const entry = result.skills[0];
    expect(entry.resources.length).toBe(43);
    const zip = unzipSync(readFileSync(resolve(root, "chatgpt-skills.zip")));
    for (const name of names) {
      expect(Buffer.from(zip[`zyx-authoring-stg/references/${name}/SKILL.md`])).toEqual(readFileSync(resolve(source, "skills", name, "SKILL.md")));
    }
  });

  it("keeps staging and production skill identities, router archives and references distinct", () => {
    const productionSource = resolve(temporary, "production-source");
    mkdirSync(resolve(productionSource, "skills"), { recursive: true });
    writeFileSync(resolve(productionSource, "release.json"), JSON.stringify({ skills: canonicalNames }));
    for (const name of canonicalNames) {
      mkdirSync(resolve(productionSource, "skills", name), { recursive: true });
      writeFileSync(resolve(productionSource, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: Author ${name}.\n---\nUse endpoint \`https://www.zyxacademy.com/api/mcp/authoring\`.\n`);
    }
    const productionRoot = resolve(temporary, "production-artifact");
    const production = buildSkillArtifact(productionSource, productionRoot, { ...provenance, environment: "production" });
    for (const profile of ["all", "chatgpt"] as const) {
      const productionNames = new Set(production.catalogs[profile].map((entry) => entry.frontmatter.name));
      const productionUris = new Set(production.catalogs[profile].flatMap((entry) => entry.resources.map((resource) => resource.uri)));
      for (const entry of manifest.catalogs[profile]) {
        expect(entry.frontmatter.name.endsWith("-stg")).toBe(true);
        expect(productionNames.has(entry.frontmatter.name)).toBe(false);
        for (const resource of entry.resources) expect(productionUris.has(resource.uri)).toBe(false);
      }
    }
    for (const [artifact, routerName, pipelineName] of [
      [root, "zyx-authoring-stg", "zyx-authoring-pipeline-stg"],
      [productionRoot, "zyx-authoring", "zyx-authoring-pipeline"],
    ]) {
      const zip = unzipSync(readFileSync(resolve(artifact, "chatgpt-skills.zip")));
      const router = Buffer.from(zip[`${routerName}/SKILL.md`]).toString();
      expect(router).toContain(`name: ${routerName}\n`);
      expect(router).toContain(`references/${pipelineName}/SKILL.md`);
      expect(zip[`${routerName}/references/${pipelineName}/SKILL.md`]).toBeDefined();
    }
  });

  it("serves every file with one matching URI and exact digest, preserving frontmatter", async () => {
    for (const profile of ["all", "chatgpt"] as const) {
      for (const entry of manifest.catalogs[profile]) {
        for (const resource of entry.resources) {
          const { result } = await rpc(profile, "resources/read", { uri: resource.uri });
          expect(result.contents).toHaveLength(1);
          const content = result.contents[0];
          expect(content.uri).toBe(resource.uri);
          const bytes = content.text === undefined ? Buffer.from(content.blob, "base64") : Buffer.from(content.text);
          expect(skillDigest(bytes)).toBe(resource.digest);
          expect(bytes.length).toBe(resource.size);
          if (resource.uri === entry.uri) expect(parseSkillFrontmatter(bytes)).toEqual(entry.frontmatter);
        }
      }
    }
  });

  it("rejects unknown resources, profile leaks, traversal, and invalid cursors", async () => {
    for (const uri of ["file:///etc/passwd", "skill://zyx-authoring/../secret", "skill://zyx-authoring/%2e%2e/secret", manifest.catalogs.all[0].uri]) {
      expect((await rpc("chatgpt", "resources/read", { uri })).error.code).toBe(-32602);
    }
    expect((await rpc("chatgpt", "skills/get", { uri: manifest.catalogs.all[0].uri })).error.code).toBe(-32602);
    for (const cursor of ["-1", "NaN", "1", "999", "05", ""]) {
      expect((await rpc("all", "skills/list", { cursor })).error.code).toBe(-32602);
    }
    for (const path of ["../secret", "/secret", "x\\secret", "x/%2e%2e", "x/./a", "x//a", "x/a.", "x/a?b", "x/cafe\u0301"]) expect(() => safeSkillPath(root, path)).toThrow();
  });

  it("rejects missing frontmatter, directory mismatch, file/count/size limits, and normalization conflicts", () => {
    expect(() => parseSkillFrontmatter(Buffer.from("name: missing"))).toThrow();
    const entry = structuredClone(manifest.catalogs.all[0]);
    expect(() => validateSkillEntry({ ...entry, frontmatter: { ...entry.frontmatter, name: "wrong" } })).toThrow();
    expect(() => validateSkillEntry({ ...entry, resources: Array(101).fill(entry.resources[0]) })).toThrow();
    expect(() => validateSkillEntry({ ...entry, resources: [{ ...entry.resources[0], size: 1024 * 1024 + 1 }] })).toThrow();
    expect(() => validateSkillEntry({ ...entry, resources: [entry.resources[0], { ...entry.resources[0], uri: entry.resources[0].uri.toUpperCase().replace("SKILL://ZYX-AUTHORING/", "skill://zyx-authoring/") }] })).toThrow();
    const tooBig = { ...entry, resources: [entry.resources.find((r) => r.uri === entry.uri)!, ...Array.from({ length: 6 }, (_, i) => ({ uri: entry.uri.replace("SKILL.md", `file-${i}`), digest: `sha256:${"a".repeat(64)}`, size: 1024 * 1024 }))] };
    expect(() => validateSkillEntry(tooBig)).toThrow();
  });

  it("detects changed bytes instead of serving stale manifest digests", () => {
    const copy = resolve(temporary, "tampered");
    buildSkillArtifact(source, copy, provenance);
    const path = safeSkillPath(copy, manifest.catalogs.all[0].uri.slice("skill://zyx-authoring/".length));
    writeFileSync(path, "tampered");
    expect(() => loadSkillCatalog(copy, "all")).toThrow("integrity");
  });

  it.skipIf(process.platform === "win32")("rejects symlinks instead of reading outside the snapshot", () => {
    const copy = resolve(temporary, "symlinked");
    buildSkillArtifact(source, copy, provenance);
    const outside = resolve(temporary, "outside");
    mkdirSync(outside);
    const linked = resolve(copy, "all", manifest.catalogs.all[0].frontmatter.name, "references");
    rmSync(linked, { recursive: true });
    symlinkSync(outside, linked, "junction");
    expect(() => loadSkillCatalog(copy, "all")).toThrow();
  });

  it("produces deterministic snapshots and rejects environment drift", () => {
    const second = resolve(temporary, "second");
    expect(buildSkillArtifact(source, second, provenance)).toEqual(manifest);
    expect(readFileSync(resolve(second, "manifest.json"))).toEqual(readFileSync(resolve(root, "manifest.json")));
    expect(() => buildSkillArtifact(source, resolve(temporary, "wrong-env"), { ...provenance, environment: "production" })).toThrow("environment");
  });

  it("passes the read-only HTTP import smoke against every catalog entry", async () => {
    const liveServers: McpServer[] = [];
    const http = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
      const server = new McpServer({ name: "smoke", version: "1" });
      liveServers.push(server);
      registerAuthoringSkills(server, new URL(request.url).searchParams.get("skills") === "all" ? "all" : "chatgpt", root);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      return transport.handleRequest(request);
    } });
    try {
      expect(await smokeAuthoringSkills(http.url.toString())).toEqual({ skills: 1, files: 43, chatgptCountCompatible: true });
      expect(await smokeAuthoringSkills(`${http.url}?skills=all`)).toEqual({ skills: 21, files: 42, chatgptCountCompatible: false });
    } finally {
      http.stop(true);
      await Promise.all(liveServers.map((server) => server.close()));
    }
  }, 30000);

  it("validates the actual locked build", () => {
    const actual = loadSkillCatalog(resolve("dist/skills"), "all");
    expect(actual.entries.length).toBeGreaterThan(5);
    expect(loadSkillCatalog(resolve("dist/skills"), "chatgpt").entries.length).toBeLessThanOrEqual(5);
  });

  it("builds and serves the local Product and revision skills, rejecting candidate serving in deployed environments", async () => {
    const canonicalSource = resolve("plugins/zyx-authoring-mcp");
    const candidateSource = resolve(temporary, "rendered-staging-source");
    const render = Bun.spawnSync(["python3", resolve(canonicalSource, "scripts/configure_environment.py"), "build", "--plugin-root", canonicalSource, "--environment", "staging", "--output-dir", candidateSource, "--json"], { stdout: "pipe", stderr: "pipe" });
    if (render.exitCode !== 0) throw new Error(`Plugin rendering failed: ${render.stderr.toString()}`);
    const candidateRoot = resolve(temporary, "v4-candidate");
    const candidate = buildSkillArtifact(candidateSource, candidateRoot, {
      kind: "local-candidate", repository: "workspace:plugins/zyx-authoring-mcp", baseCommit: "b".repeat(40),
      digest: localSkillSourceDigest(candidateSource), environment: "staging",
    });
    expect(candidate.catalogs.all).toHaveLength(16);
    for (const name of ["zyx-blog-mcp-stg", "zyx-content-revisions-stg", "zyx-forms-mcp-stg", "zyx-media-mcp-stg", "zyx-operation-recovery-stg", "visual-teknik-stg"]) {
      expect(candidate.catalogs.all.some(entry => entry.frontmatter.name === name)).toBe(true);
    }
    expect(candidate.catalogs.all.every((entry) => entry.frontmatter.name.endsWith("-stg"))).toBe(true);
    expect(candidate.catalogs.all.some((entry) => entry.frontmatter.name === "zyx-admin-operations-stg")).toBe(true);
    expect(candidate.catalogs.chatgpt[0].frontmatter.name).toBe("zyx-authoring-stg");
    const { resources } = loadSkillCatalog(candidateRoot, "all");
    const product = resources.get("skill://zyx-authoring/all/zyx-product-bundle-mcp-stg/SKILL.md")!.text!;
    const visual = resources.get("skill://zyx-authoring/all/visual-teknik-stg/SKILL.md")!.text!;
    const revisions = resources.get("skill://zyx-authoring/all/zyx-content-revisions-stg/SKILL.md")!.text!;
    const idea = resources.get("skill://zyx-authoring/all/zyx-idea-bundle-mcp-stg/SKILL.md")!.text!;
    expect(idea).toContain("Source Pack bersama dapat dipakai");
    for (const required of ["upgrade_article_v5", "Muat ulang `tools/list`", 'purpose: "logic"', "sectionDecisions", 'purpose: "pdf"', "receipt PDF terpisah"]) expect(revisions).toContain(required);
    expect(revisions.match(/[^.]*expectedReviewVersion[^.]*\./g)).toEqual([expect.stringContaining("hanya berlaku untuk Pembahasan V5 mandiri")]);
    const release = JSON.parse(readFileSync(resolve(candidateSource, "release.json"), "utf8"));
    for (const required of ["productDraftInput", "authoring.create_product_draft", "authoring:preview", "workflow.get_contract", "productBundle.verification.execution", release.version]) expect(product).toContain(required);
    expect(product).toContain('skill: "zyx-product-bundle-mcp"');
    expect(product).toContain("../visual-teknik-stg/SKILL.md");
    expect(product.match(/^## Ringkasan UTS\/UAS lintas bab$/gm)).toHaveLength(1);
    expect(revisions).toContain("../zyx-product-bundle-mcp-stg/SKILL.md#diktat-v4-untuk-review-cepat");
    expect(product).toContain("## Diktat V4 untuk review cepat");
    const router = loadSkillCatalog(candidateRoot, "chatgpt").resources.get("skill://zyx-authoring/chatgpt/zyx-authoring-stg/SKILL.md")!.text!;
    expect(router).toContain("3D-by-default");
    expect(router).toContain("references/visual-teknik-stg/SKILL.md");
    expect(router).toContain("Indonesian and English");
    const [modular, bank] = ["zyx-modular-assessment-mcp-stg", "zyx-question-authoring-mcp-stg"]
      .map(name => resources.get(`skill://zyx-authoring/all/${name}/SKILL.md`)!.text!);
    expect(product).toContain("translations.en");
    expect(revisions).toContain("parts[prediksi-gradien].translations");
    expect(modular).toContain("titleEn");
    expect(bank).toContain("english: { prompt, options, explanation }");

    const productPlaybook = buildPlaybookResponse({ skill: "zyx-product-bundle-mcp" }).instructionsMarkdown;
    for (const required of ["product-bundle.v5", "guided_investigation", "view2d", "math_unit", "visual_ref"]) expect(productPlaybook).toContain(required);
    for (const guidance of [product, productPlaybook]) {
      for (const label of [
        "Pilih metode dan cek hasil", "Choose a method and check results",
        "Cek cepat jawaban", "Quick answer check",
      ]) expect(guidance).toContain(label);
      expect(guidance).not.toMatch(/Cek sebelum mengumpulkan|before submitting/i);
    }
    for (const guidance of [product, visual, productPlaybook]) {
      for (const required of [
        "`interactive_scene`", "`geometry_2d`", "`scene_3d.view2d`", "centroid",
        "((x1+x2+x3)/3, (y1+y2+y3)/3)",
        '`textAnchor: "end"`', "`x_0`", "min/default/max",
      ]) expect(guidance).toContain(required);
      expect(guidance).toMatch(/12 (?:unit `viewBox`|`viewBox` units)/);
    }
    for (const detail of [
      "tombol ikon tanpa teks tampil sebaris di samping judul visual",
      "Nama aksesibel dan tooltip mengikuti bahasa pembaca",
      "**Tampilkan alternatif**", "**Tutup alternatif**", "**Show alternative**", "**Hide alternative**",
      "**Atur ulang** (**Reset** dalam bahasa Inggris)",
      "nonaktif saat semua parameter bernilai awal dan animasi tidak berjalan",
    ]) {
      expect(visual).toContain(detail);
    }
    expect(candidate.source).toHaveProperty("kind", "local-candidate");
    expect(evaluatePlaybookCompatibility({ bootstrapProtocol: release.bootstrapProtocol, pluginVersion: release.version, stage: "product", clientCapabilities: { independentSubagents: true, localArtifactFiles: true, pdfRendering: false } }).status).toBe("compatible");
    expect((await rpc("all", "skills/list", {}, candidateRoot, "staging")).error).toBeDefined();
    for (const profile of ["all", "chatgpt"] as const) {
      const entries = candidate.catalogs[profile];
      expect((await rpc(profile, "skills/list", {}, candidateRoot, "local")).result.skills).toEqual(entries.slice(0, 5));
      for (const entry of entries) {
        expect((await rpc(profile, "skills/get", { uri: entry.uri }, candidateRoot, "local")).result.skill).toEqual(entry);
        for (const resource of entry.resources) {
          const content = (await rpc(profile, "resources/read", { uri: resource.uri }, candidateRoot, "local")).result.contents[0];
          expect(skillDigest(Buffer.from(content.text))).toBe(resource.digest);
        }
      }
    }
    const before = localSkillSourceDigest(source);
    const changed = resolve(source, "skills", names[0], "references", "evidence.bin");
    const bytes = readFileSync(changed);
    try { writeFileSync(changed, "changed"); expect(localSkillSourceDigest(source)).not.toBe(before); }
    finally { writeFileSync(changed, bytes); }
  }, 30000);
});
