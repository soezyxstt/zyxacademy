# Plan 031: `source.ingest` must require stage scope (MCP P2)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder HIGH)
`lib/authoring/mcp-server.ts:1719` `source.ingest` requires only `authoring:read`, yet persists: `stageSourcePack` (1784) -> artifact upload (`lib/bundle/source-staging.ts:142`) + DB transaction (171). Contrast `source.read_file` pages mode requires `authoring:stage` additionally (1636) and entity upserts require stage (`lib/authoring/direct-mcp.ts:214`). Narrow read-only grants are possible (`lib/authoring/mcp-oauth.ts:78`), so read-only consent can still write storage+DB, defeating consent granularity.

## Scope
In: `lib/authoring/mcp-server.ts` source.ingest scope check, MCP tests/playbooks/catalog if they encode old scope, `docs/operations/admin-mcp.md` or authoring MCP docs only if they list ingest scope.
Out: OAuth grant defaults (stage is already preselected default per finder, so default clients unaffected; verify, do not change defaults), other tools scopes.

## Steps
1. Require `authoring:stage` for source.ingest (in addition to read if pattern elsewhere is additive; mirror read_file pages-mode shape at 1636 exactly).
2. Grep capabilities/playbooks/skills/host prompts for ingest scope statements; update every affected contract in same change (AGENTS.md MCP rule). Check packaged skills list.
3. Test: read-only principal rejected at ingest before any storage/DB write (assert no staging call via doubles); stage principal unchanged.

## Verify
typecheck/lint exit 0; MCP focused tests pass; grep shows no doc still advertising read-only ingest. STOP if a packaged skill/playbook flow depends on read-only ingest (report flow, do not silently break).
