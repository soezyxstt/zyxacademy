# Plan 011: Enforce key safety on every R2Provider operation (CORR-05)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it.

## Why
`lib/storage/r2.ts` documents `INVALID_OBJECT_KEY` for unsafe keys and `upload`/`download`/`inspectUploadedObject`/`listPage` call `assertSafeKey`, but `delete` (line 102), `exists` (line 128), `copy` (line 181), `getSignedUrl` (line 197), and `list` (line 228) do not. A caller bug passing `../` or absolute paths reaches S3 unsigned/copy/delete untouched.

## Current state (verified firsthand)
- `assertSafeKey` live at `lib/storage/keys.ts` (imported line 13). `listPage` already asserts on prefix (line 222) so `list` should match.
- `copy` builds `CopySource: ${bucket}/${sourceKey}`; both source and dest need assertions.

## Scope
In: `lib/storage/r2.ts` only, plus tests if a storage test harness exists.
Out: key formats, `getUrl` behavior (legacy URL handling at lines 110-126 stays), callers.

## Steps
1. `delete`: `assertSafeKey(key)` first line.
2. `exists`: assert BEFORE try block (assert failures must throw INVALID_OBJECT_KEY, not be swallowed as false; keep 404->false behavior).
3. `copy`: assert both sourceKey and destKey before building command.
4. `getSignedUrl`: assert key before branching on operation.
5. `list`: assert prefix the same way `listPage` does (strip trailing slash variant); keep behavior otherwise.
6. Grep every other StorageProvider implementation for the same gap; if another provider lacks assertions, report it (fix only if it is in `lib/storage/` same pattern, else STOP/report).
7. MCP review: storage provider is shared infra; note any MCP tool using delete/copy/signedUrl and confirm stricter keys do not break their contract (they should already pass safe keys).

## Verify
typecheck/lint exit 0; new/unit cases: each method rejects `../evil`, `/abs`, `a\\b`, empty with INVALID_OBJECT_KEY; valid keys unchanged. STOP if a legitimate caller passes keys that assertSafeKey rejects (that indicates legacy keys needing the documented legacy-read path, not a silent bypass).
