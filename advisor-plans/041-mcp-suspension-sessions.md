# Plan 041: MCP-initiated suspension must also revoke sessions (follow-up from 003)

> Operator constraint: no breaking changes, no new flags, always-on. Do not edit advisor-plans/README.md. Never em/en dashes/secrets.

## Why (003 executor verified)
Plan 003 deletes Better Auth session rows inside `updateAdminUserStatus` (lib/admin/user-status.ts) on suspension. But MCP `users.set_status` (`lib/admin-mcp/access-tools.ts:48-55` per 003 report; verify live lines) updates `pengguna.status` directly, bypassing that function, so MCP-suspended users keep live sessions (mitigated only where routes now use hasPeran; session-possession endpoints remain exposed, plus 5-min cookie cache window noted in 003).

## Scope
In: `lib/admin-mcp/access-tools.ts` (set_status path), reuse from `lib/admin/user-status.ts` preferred over duplicating deletion logic, MCP admin tests.
Out: MCP tool contracts/scopes (users.set_status scope unchanged), HTTP admin path (003 done), schema.

## Steps
1. Read both suspension paths fully (lock ordering in user-status: lockAdminUserStatusActors sorted FOR UPDATE; self-suspension guard; offline invalidation record).
2. Route MCP suspension through the same core: either call updateAdminUserStatus within MCP tool tx (preferred if signatures fit: actor/target/status semantics incl. self-suspend guard) or add identical in-tx session deletion + offline record with same lock order. Reactivation must not recreate sessions (mirror 003).
3. Preserve MCP response shape/errors for authorized callers. If updateAdminUserStatus errors (SELF_SUSPENSION etc.) need mapping to existing MCP error shape, map without leaking raw internals (fixed messages).
4. MCP review (this IS the MCP surface): confirm catalog/descriptors/playbooks unchanged except behavior alignment; update docs/operations/admin-mcp.md only if set_status description claims session behavior inaccurately.

## Verify
Tests: MCP suspend deletes target sessions (only target), self-suspend via MCP rejected same as HTTP, reactivate no recreation, active MCP admin unaffected. typecheck/lint exit 0. STOP if MCP tx/lock structure cannot reuse without contract change (report exact mismatch).
