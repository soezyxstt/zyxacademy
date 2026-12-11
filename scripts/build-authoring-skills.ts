import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import lock from "../authoring-skills.lock.json";
import { MCP_TOOL_NAMING } from "../lib/authoring/mcp-tool-names";
import { loadSkillCatalog, safeSkillPath, skillDigest, skillUri, validateSkillEntry, type SkillEntry, type SkillManifest } from "../lib/authoring/skill-catalog";

export function parseSkillFrontmatter(bytes: Uint8Array): SkillEntry["frontmatter"] {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error("Missing YAML frontmatter");
  const parsed = Bun.YAML.parse(match[1]);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid YAML frontmatter");
  // JSON is the wire representation; reject YAML values that cannot be represented faithfully.
  const json = JSON.parse(JSON.stringify(parsed));
  if (!json.name || !json.description) throw new Error("Missing skill name or description");
  return json;
}

function filesUnder(root: string, path = ""): string[] {
  if (lstatSync(root).isSymbolicLink()) throw new Error("Symlink source root");
  return readdirSync(path ? safeSkillPath(root, path) : root).sort().flatMap((name) => {
    const rel = path ? `${path}/${name}` : name;
    const target = safeSkillPath(root, rel);
    const stat = lstatSync(target);
    if (stat.isSymbolicLink()) throw new Error("Symlink source file");
    if (stat.isDirectory()) return filesUnder(root, rel);
    if (!stat.isFile()) throw new Error("Unsupported source file");
    return [rel];
  });
}

export function localSkillSourceDigest(source: string): string {
  const paths = ["release.json", ...filesUnder(resolve(source, "skills")).map((path) => `skills/${path}`)];
  return skillDigest(Buffer.from(JSON.stringify(paths.map((path) => [path, skillDigest(readFileSync(safeSkillPath(source, path)))]))));
}

export function buildSkillArtifact(source: string, output: string, provenance: SkillManifest["source"]): SkillManifest {
  const sourceRoot = resolve(source, "skills");
  const outputRelative = relative(sourceRoot, resolve(output));
  if (!isAbsolute(outputRelative) && outputRelative !== ".." && !outputRelative.startsWith(`..${sep}`)) throw new Error("Output must be outside skills source");
  // Never overwrite an artifact: a deployment reads one immutable build snapshot.
  mkdirSync(output, { recursive: false });
  const all: SkillEntry[] = [];
  const compactFiles: Record<string, Uint8Array> = {};
  const names = readdirSync(sourceRoot).sort();
  const release = JSON.parse(readFileSync(resolve(source, "release.json"), "utf8"));
  if (JSON.stringify([...release.skills].sort()) !== JSON.stringify(names)) throw new Error("Release skill inventory mismatch");
  const routerName = provenance.environment === "staging" ? "zyx-authoring-stg" : "zyx-authoring";
  const pipelineName = provenance.environment === "staging" && names.includes("zyx-authoring-pipeline-stg")
    ? "zyx-authoring-pipeline-stg"
    : "zyx-authoring-pipeline";
  if (!names.includes(pipelineName)) throw new Error(`Missing ${provenance.environment} environment authoring pipeline skill: ${pipelineName}`);
  for (const name of names) {
    const root = safeSkillPath(sourceRoot, name);
    const paths = filesUnder(root);
    const bytes = readFileSync(safeSkillPath(root, "SKILL.md"));
    const frontmatter = parseSkillFrontmatter(bytes);
    if (frontmatter.name !== name) throw new Error("Skill directory and name differ");
    const connection = bytes.toString("utf8");
    const endpoints = provenance.environment === "production"
      ? ["https://www.zyxacademy.com/api/mcp/authoring", "https://app.zyxacademy.com/api/mcp/authoring"]
      : ["https://staging.zyxacademy.com/api/mcp/authoring", "https://app-staging.zyxacademy.com/api/mcp/authoring"];
    if (!endpoints.some((endpoint) => connection.includes(`endpoint \`${endpoint}\``))) throw new Error("Skill environment mismatch");
    const resources = paths.map((path) => {
      const content = readFileSync(safeSkillPath(root, path));
      const target = `all/${name}/${path}`;
      mkdirSync(resolve(safeSkillPath(output, target), ".."), { recursive: true });
      writeFileSync(safeSkillPath(output, target), content);
      compactFiles[`references/${name}/${path}`] = content;
      return { uri: skillUri(target), digest: skillDigest(content), size: content.length };
    });
    const entry = { uri: skillUri(`all/${name}/SKILL.md`), frontmatter, resources };
    validateSkillEntry(entry);
    all.push(entry);
  }
  const description = "Author and revise bilingual Zyx learning content, manage blog drafts, forms and media through MCP, and recover existing operations. Choose the focused workflow for the requested task.";
  const callNameGuidance = `Call the advertised name from tools/list. Dotted references here and in nextActions are canonical operation IDs: ${MCP_TOOL_NAMING.rule}; fixed aliases: ${JSON.stringify(MCP_TOOL_NAMING.aliases)}. Keep dotted IDs inside operation arguments, confirmation tokens, receipts and retry records.`;
  const stagingSuffix = provenance.environment === "staging" ? "-stg" : "";
  const visualSkill = `visual-teknik${stagingSuffix}`;
  const visualGuidance = names.includes(visualSkill)
    ? `\n\nUse Artikel V5 with guided_investigation for new Articles and Diktat V4 when a Diktat is requested. Read references/${visualSkill}/SKILL.md for supported 3D-by-default scenes with meaningful linked 2D views and print defaults. Use natural Indonesian and English, and check the final checksum in the learner reader.`
    : "";
  const router = `---\nname: ${routerName}\ndescription: ${description}\n---\n\n# Zyx authoring\n\nUse only the ${provenance.environment} MCP connection. Read the matching workflow file before reading source documents, drafting, or mutating data. Follow its environment identity, skill ID, bootstrap, capabilities, and publication gates exactly. For staged academic workflows, call workflow.get_playbook before each stage and when resuming. For direct quiz and tryout authoring, use the modular workflow and the advertised tool schemas. For admin workflows, call admin.environment, use admin.capabilities for the relevant domain, and follow the matching focused skill, scopes, signed mutation plan and job contracts. Recover lost responses using the original operation and request key. Existing task authorization remains valid; these skills do not authorize unrelated publication or external messages. Staging host skill names end in -stg; the explicit skill argument in each workflow remains its canonical bootstrap role ID. Never use this router name as a bootstrap skill ID.\n\n${callNameGuidance}\n\nFor initial academic authoring or its checkpoint resume, read references/${pipelineName}/SKILL.md first. Prefer direct Idea/Product drafts only when the selected server advertises them, cache schema bytes by checksum, and use compact target reads while editing. Local Product preview is separate from trusted verification; final review needs full current context. Author new Products and assessments in Indonesian and English using the fields advertised by the active server. Use the focused revision workflow when adding a language to a stored Product. For an existing-content edit, blog, form, media task or operation recovery, read its focused workflow below. Never start a new Source Pack merely to edit stored content or to manage a blog. Relative links between workflow directories remain valid.${visualGuidance}\n\n${all.map((entry) => `- [${entry.frontmatter.name}](references/${entry.frontmatter.name}/SKILL.md): ${entry.frontmatter.description}`).join("\n")}\n`;
  compactFiles["SKILL.md"] = Buffer.from(router);
  const resources = Object.entries(compactFiles).sort(([a], [b]) => a.localeCompare(b)).map(([path, bytes]) => {
    const target = `chatgpt/${routerName}/${path}`;
    mkdirSync(resolve(safeSkillPath(output, target), ".."), { recursive: true });
    writeFileSync(safeSkillPath(output, target), bytes);
    return { uri: skillUri(target), digest: skillDigest(bytes), size: bytes.length };
  });
  const compact = { uri: skillUri(`chatgpt/${routerName}/SKILL.md`), frontmatter: parseSkillFrontmatter(Buffer.from(router)), resources };
  validateSkillEntry(compact);
  const archive = zipSync(Object.fromEntries(Object.entries(compactFiles).map(([path, bytes]) => [`${routerName}/${path}`, bytes])), { level: 6, mtime: new Date(1980, 0, 1) });
  if (archive.length > 8 * 1024 * 1024) throw new Error("Scan archive exceeds 8 MiB");
  writeFileSync(resolve(output, "chatgpt-skills.zip"), archive);
  const manifest: SkillManifest = { schemaVersion: 1, source: provenance, catalogs: { all, chatgpt: [compact] } };
  writeFileSync(resolve(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  loadSkillCatalog(output, "all");
  loadSkillCatalog(output, "chatgpt");
  return manifest;
}

function git(args: string[], cwd: string): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`Skills git command failed: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

function hasGit(): boolean {
  try {
    const result = Bun.spawnSync(["git", "--version"], { stdout: "pipe", stderr: "pipe" });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

async function fetchLockedTarball(repository: string, commit: string, source: string): Promise<void> {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/.exec(repository);
  if (!match || !/^[0-9a-f]{40}$/i.test(commit)) {
    throw new Error(`Cannot fetch skills tarball without git for ${repository}@${commit}`);
  }
  const url = `https://github.com/${match[1]}/${match[2]}/archive/${commit}.tar.gz`;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Skills tarball fetch failed (${response.status}) for ${url}`);
  const archiveBytes = new Uint8Array(await response.arrayBuffer());
  mkdirSync(source, { recursive: true });
  const tarball = resolve(source, ".skills-archive.tar.gz");
  writeFileSync(tarball, archiveBytes);
  try {
    const extract = Bun.spawnSync(["tar", "-xzf", tarball, "--strip-components=1", "-C", source], { stdout: "pipe", stderr: "pipe" });
    if (extract.exitCode !== 0) throw new Error(`Skills tarball extract failed: ${extract.stderr.toString()}`);
  } finally {
    rmSync(tarball, { force: true });
  }
  writeFileSync(resolve(source, ".locked-commit"), `${commit}\n`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { environment: { type: "string" }, source: { type: "string" }, output: { type: "string" }, "local-candidate": { type: "boolean", default: false } }, strict: true });
  if (values["local-candidate"] && (!values.source || !values.output || process.env.CI || process.env.VERCEL)) throw new Error("Local candidate requires explicit source/output outside CI and deployment");
  const environment = values.environment ?? process.env.ZYX_MCP_ENVIRONMENT ?? (process.env.VERCEL_GIT_COMMIT_REF === "main" ? "production" : process.env.VERCEL_GIT_COMMIT_REF === "staging" ? "staging" : process.env.VERCEL_ENV === "production" ? "production" : "staging");
  if (environment !== "staging" && environment !== "production") throw new Error("Unknown skills environment");
  const commit = lock[environment];
  const source = resolve(values.source ?? `artifacts/skills-source-${environment}-${commit}`);
  const gitAvailable = hasGit();
  if (!values.source) {
    if (gitAvailable) {
      const isCachedAtCommit = existsSync(resolve(source, ".git")) && (() => {
        const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: source, stdout: "pipe", stderr: "pipe" });
        if (head.exitCode !== 0 || head.stdout.toString().trim() !== commit) return false;
        const status = Bun.spawnSync(["git", "status", "--porcelain", "--untracked-files=all"], { cwd: source, stdout: "pipe", stderr: "pipe" });
        return status.exitCode === 0 && status.stdout.toString().trim() === "";
      })();
      if (!isCachedAtCommit) {
        mkdirSync(source, { recursive: true });
        git(["init"], source);
        git(["fetch", "--depth=1", lock.repository, commit], source);
        git(["checkout", "--detach", "FETCH_HEAD"], source);
      }
    } else {
      const marker = resolve(source, ".locked-commit");
      const isTarballCached = existsSync(marker) && readFileSync(marker, "utf8").trim() === commit;
      if (!isTarballCached) {
        rmSync(source, { recursive: true, force: true });
        await fetchLockedTarball(lock.repository, commit, source);
      }
    }
  }
  if (!values["local-candidate"]) {
    if (gitAvailable && existsSync(resolve(source, ".git"))) {
      if (git(["rev-parse", "HEAD"], source) !== commit || git(["status", "--porcelain", "--untracked-files=all"], source)) throw new Error("Skills source must be clean at locked commit");
    } else {
      const marker = resolve(source, ".locked-commit");
      if (!existsSync(marker) || readFileSync(marker, "utf8").trim() !== commit) {
        throw new Error("Skills source must be clean at locked commit");
      }
    }
  }
  const output = resolve(values.output ?? "dist/skills");
  if (values["local-candidate"] && output === resolve("dist/skills")) throw new Error("Local candidate must use a separate output");
  const parent = resolve(output, "..");
  mkdirSync(parent, { recursive: true });
  const temporary = mkdtempSync(resolve(parent, ".skills-build-"));
  const staged = resolve(temporary, "skills");
  const provenance: SkillManifest["source"] = values["local-candidate"]
    ? { kind: "local-candidate", repository: `workspace:${relative(process.cwd(), source).split(sep).join("/")}`, baseCommit: git(["rev-parse", "HEAD"], process.cwd()), digest: localSkillSourceDigest(source), environment }
    : { repository: lock.repository, commit, environment };
  const manifest = buildSkillArtifact(source, staged, provenance);
  const previous = resolve(temporary, "previous");
  if (existsSync(output)) {
    const old = loadSkillCatalog(output, "all").manifest;
    loadSkillCatalog(output, "chatgpt");
    const owned = new Set(["manifest.json", "chatgpt-skills.zip", ...Object.values(old.catalogs).flatMap((entries) => entries.flatMap((entry) => entry.resources.map((r) => r.uri.slice("skill://zyx-authoring/".length))))]);
    if (filesUnder(output).some((path) => !owned.has(path))) throw new Error("Refusing to replace unmanaged skills output");
    renameSync(output, previous);
  }
  try { renameSync(staged, output); }
  catch (error) { if (existsSync(previous)) renameSync(previous, output); throw error; }
  // Only the verified generated tree inside this build's temporary directory is removed.
  rmSync(temporary, { recursive: true });
  console.log(JSON.stringify({ source: manifest.source, skills: manifest.catalogs.all.length, importedSkills: manifest.catalogs.chatgpt.length }));
}
