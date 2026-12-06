# Plan 040: Enrollment-token plaintext surface follow-ups from plan 004

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets (token values never in logs/tests fixtures beyond obvious fakes). Depends on plan 004 branch concepts (hash column); base on integration branch, coordinate merge order with 004.

## Why (from 004 executor verified report)
Plan 004 kept plaintext column because readers beyond redemption exist. Concrete defects to fix now (separate from operator DECISION on dropping plaintext column entirely):

1. MCP `tokens.create` (`lib/admin-mcp/group-tools.ts:119`) inserts plaintext without token_hash (redeems via legacy fallback forever). Store hash at creation using plan 004 `hashEnrollmentTokenCode`.
2. Redaction regexes assume 8-char tokens, silently miss new 32-char tokens: `group-tools.ts:28` redactActivationToken, `lib/admin-mcp/sensitive-data.ts:3`, `lib/admin-mcp/operations-tools.ts:66`. Widen to `{32}` legacy-compatible (`{8}|{32}` or `{8,}` after reading each pattern context; must not over-redact ordinary hex strings in logs: keep Zyx- prefix anchoring if present).
3. Weak second issuer `lib/admin-ops-ai/domain-groups.ts:191-206`: 8-hex-char tokens from randomUUID slice, embeds token in group name AND notes, plaintext insert no hash. Route through lifecycle generator/hash (plan 004) and non-secret group naming; preserve tool response contract fields (token returned to authorized caller as today).
4. `scripts/search-backfill.ts:446` indexes `t.token` plaintext into search documents: tokens must not be searchable documents. Remove token from indexed content (replace with redacted form if index schema needs field; read indexer first). Historical indexes re-build is operator action, note it.

## Intentional plaintext displays (DECISION NEEDED, do not remove here)
`tokens.reveal` MCP (group-tools:111), admin tokens actions getEnrollmentTokens, student leader primaryToken view, native activation service: these intentionally show token to authorized roles. Dropping plaintext column requires product decision to remove/replace reveal with reissue flow. Record decision needed in handoff; this plan only ensures anything NOT intentionally displaying gets hash/no-index treatment.

## Scope
In: `lib/admin-mcp/group-tools.ts`, `lib/admin-mcp/sensitive-data.ts`, `lib/admin-mcp/operations-tools.ts`, `lib/admin-ops-ai/domain-groups.ts`, `scripts/search-backfill.ts`, related tests.
Out: schema changes, reveal feature removal, plan 004 redemption path.

## Verify
typecheck/lint exit 0; tests: create stores hash (row token_hash set, redemption by hash), redaction masks 32-char fixtures, domain-groups issued token length 32 hex + group name/notes contain no token, backfill indexing excludes token (unit assertion on document builder if harness exists, else grep proof + builder test). MCP review is the point of this plan: list every MCP tool touched + scope check (tokens.create/reveal scopes unchanged).
