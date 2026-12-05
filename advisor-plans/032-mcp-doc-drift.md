# Plan 032: Fix MCP doc drift (catalog count + conditional scopes)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets. Docs + one test assertion only; no MCP behavior change.

## Drift 1 (finder MED): `docs/operations/mcp-host-compatibility.md:43,53` claims 194 tools / 194 input schemas.
Static enumeration across registrars wired at `lib/authoring/mcp-server.ts:4654,4665` yields >=226 distinct literal names (>=232 incl mcp-v4-tools helper at :60). Test `tests/contracts/mcp-json-schema.test.ts:36` asserts only >190. Longest-name 59 claim still holds (authoring.prepare_revision_verification).
Fix: regenerate exact count from real tools/list (run existing catalog test harness / server registration in test), put exact count in test assertion (strict equality on sorted names count or exact number with comment to regenerate), and make doc reference the test as source of truth instead of a hard-coded stale number (doc may state current count + test name).

## Drift 2 (finder HIGH): `docs/operations/admin-mcp.md` tool table incomplete.
- users.get/users.list listed users:read only (163) but `includeEmail` requires users:pii:read (`lib/admin-mcp/access-tools.ts:30,43`; descriptor conditionalScopes `operation-contracts.ts:36`).
- forms exports listed forms:responses:export only (101) but also require forms:responses:read (`operation-contracts.ts:25`).
Fix: annotate conditional/secondary scopes in table mirroring operation-contracts.ts exactly. Enforcement already correct; docs only.

## Scope
In: `docs/operations/mcp-host-compatibility.md`, `docs/operations/admin-mcp.md`, `tests/contracts/mcp-json-schema.test.ts`. If docs/README status needed (files stay ACTIVE, no status change expected).
Out: tool registration, scopes enforcement (plan 031 owns ingest scope).

## Verify
Test passes with exact count; grep doc counts match test output; table rows match descriptors diff-proven. STOP if real tools/list count cannot be obtained from harness (then doc must drop exact number and point to dynamic assertion; report).
