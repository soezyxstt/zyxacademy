# Admin operation coverage audit

Status: `OPEN / IN PROGRESS`

Audit date: 2026-11-29, Asia/Jakarta.

Baseline: staging commit `452df137b847e770f8ffaf0ea3c2e55da7b0e55c`.

## Scope and result

This is a source audit of Admin web actions and API routes against MCP registrations and the browser Ops AI adapter. It identifies missing operations, input limits and differences in behavior. It does not certify live OAuth consent, a deployed model, provider delivery, database contents or complete parity with every Admin interaction.

The baseline does not cover all everyday operations. Basic course and chapter edits, group management, forms, blogs, links, videos and academic events have registered tools. Tutorial scheduling writes, course access settings, several content and media actions, monitoring and cache control still need work. Ops AI has further limits beyond the MCP catalog.

The custom token fix belongs to this PR. The other findings below remain open unless a later change supplies focused evidence and updates this document. A source method, legacy AI function or catalog row alone does not mean the model can call that operation.

## Method and counts

The audit enumerated literal `read`, `write` and `register` calls in `lib/admin-mcp/*tools.ts`, followed the registrar calls in `registerAuthoringMcpTools`, read the browser filters in `lib/admin-ops-ai/registered-operations.ts`, and compared the affected domains with Admin actions and API route handlers. It also checked whether apparent gaps were retired routes or intentionally separate workflows.

| Baseline measurement | Count | Meaning and limits |
| --- | ---: | --- |
| Literal additional Admin MCP registrations | 113 | Distinct names in `lib/admin-mcp/*tools.ts`. Includes `admin.capabilities` and `admin.operation_receipt`; excludes `admin.environment` and the separate authoring registrars. |
| Domains in those registrations | 24 | Counts each name's first segment. This is breadth, not complete support within each domain. |
| Additional identity operation | 1 | `admin.environment` registers in `lib/authoring/mcp-server.ts`. |
| Source entries in `operationsCatalog` | 189 | Includes learner, native and account surfaces outside this audit's Admin target. |
| Entries whose source starts with `app/(admin)` or `app/api/admin` | 98 | 41 `excluded`, 46 `partial`, 9 `existing-authoring`, 2 `implemented`. These labels describe files, not individual operations. |
| Admin API route files | 74 | All `app/api/admin/**/route.ts` files in the baseline, including retired handlers. |
| Admin API route files with an explicit source entry in the catalog | 13 | The other 61 files need inventory reconciliation. Some already share a registered operation, and some are retired. They are not 61 proven missing features. |

Registration counts can be reproduced by reading the baseline files and matching `\b(read|write|register)\(\s*"([a-z][a-z0-9_.]+)"`, then deduplicating the second capture. The registration helpers use literal names in the audited directory. Full authoring and modular assessment tools are separate and are not included in the 113 count.

No percentage of overall operation coverage is claimed. Several course page entries list the same broad set of 24 related tools, even for analytics and flashcard pages. That is not an action-level mapping. The catalog test checks source existence, declared status and selected invariants; it does not prove every action in a `partial` source has a callable equivalent.

### Local registry measurement during this change

A companion local registry check instantiated the real MCP and Ops registrars with a mocked database and no business queries. It observed 198 MCP registrations, including authoring. The Ops shared bridge exposed 184 of them before the token fix and 185 after it: 104 read-policy entries and 81 approval-governed entries. Ops also has 26 directly callable tools, including reads, retrieval and proposal helpers. Those overlap shared domains and must not be added to 185 as a count of distinct business capabilities.

The helper and JSON output under `artifacts/admin-operations-audit/` are local workspace receipts, not shipped repository artifacts. The helper mocks the database, registers tools and reads metadata; it does not invoke a registered operation. It also records 26 hidden legacy mutation definitions, which do not count as model-callable capabilities.

After exposing `tokens.create`, the 13 MCP registrations absent from the shared Ops bridge are:

| Omitted from Ops bridge | Reason in the current adapter |
| --- | --- |
| `forms.responses.list`, `forms.responses.get`, `forms.responses.export`, `forms.responses.sheet_state`, `forms.responses.export_sheet` | Sensitive response reads, export scopes and/or external effects. |
| `media.upload`, `meet.create`, `meet.end`, `generation.start` | External mutations require the existing OAuth-bound outbox; the browser principal is session-based. |
| `notifications.audience`, `notifications.send` | The bridge excludes `notifications:send`; send also has an external effect. |
| `tokens.reveal` | The bridge excludes `access:secrets:read`. |
| `admin.capabilities` | The Ops adapter supplies `discover_admin_operations` instead. This is a discovery replacement, not a missing business function. |

These counts measure registration and policy only. They do not prove an execution, model choice or provider result. An operation available through MCP but absent from Ops is not missing from both channels. It is an Ops parity gap, relevant only when the requested workflow must run in that interface.

## Token and quota correction in this PR

At the baseline, MCP `tokens.create` already accepts `packageType: "custom"`, `totalQuotaSessions` and `weeklyQuotaSessions`. Its group helper also accepts zero. Therefore, saying the MCP schema only permits preset quantities would be inaccurate. The problem spans tool exposure, input guidance and inconsistent quota handling.

| Baseline issue | Evidence | Current change scope |
| --- | --- | --- |
| Ops AI hides shared `tokens.create`. Its older token proposal has no explicit total or weekly quota fields. | `lib/admin-ops-ai/registered-operations.ts`, `excludedOperations`; `lib/admin-ops-ai/runtime-tools.ts`, `propose_create_token`; `lib/admin-ops-ai/tools.ts`, `propose_create_token`. | Expose the reviewed shared operation through the existing approval flow, preserve custom quota fields through older proposal paths, and describe zero and arbitrary totals. |
| MCP custom totals such as 5 or 10 fail when weekly quota is omitted. The custom preset supplies weekly quota 15, then the helper rejects weekly greater than total. Zero follows a separate forced-zero branch and does not have this exact failure. | `lib/admin-mcp/group-tools.ts:19-25` at the baseline, `packageValues`; `lib/group-constants.ts`, `PACKAGE_PRESETS.custom`. | Default the weekly quota to the resolved total, while preserving an explicit valid weekly value, including zero. |
| The hidden legacy direct token helper uses preset quotas and silently clamps member capacity to 1 through 5. | `lib/admin-ops-ai/domain-groups.ts`, `executeCreateEnrollmentToken`; `lib/admin-ops-ai/contracts.ts`, `create_enrollment_token`. | Align supported inputs and validate them. This legacy definition alone does not establish model-callable support. Do not claim a custom quantity succeeded if persistence used a preset. |
| MCP custom package with no total can fall back to the custom preset instead of rejecting an incomplete request. | `lib/admin-mcp/group-tools.ts`, `groupDefinition` and `packageValues`; `lib/group-constants.ts`. | Define one quota policy, keep existing preset behavior, and require enough input to resolve a custom quantity. |
| Shared group record writes change zero total and weekly quotas to one. | `lib/groups/study-group-records.ts:26-27,47-48` at the baseline. | Preserve zero when a valid request sets it. Verify create and update paths against the same policy. |

Completion evidence for this change must include zero, 5, 10, another custom total, preset compatibility, invalid numbers, missing custom totals and persistence. This audit is not the test receipt. The PR and focused test output record the final result.

## Priority gaps and differences

Priority reflects how directly a finding blocks ordinary Admin work or can produce a result different from the website. It does not authorize bypassing existing permissions.

| Priority | Workflow | What works at the baseline | Remaining gap or difference | Source evidence |
| --- | --- | --- | --- | --- |
| P1 | Zero weekly quota during rescheduling | Group records and MCP quota adjustment can represent zero. | Two Tutor move/approval paths use `weeklyQuotaSessions || 2`. An explicit zero becomes two in those checks. A custom zero policy needs consistent scheduling behavior, not just correct storage. | `app/(tutor)/tutor/schedule/actions.ts:1874,2547`; `lib/admin-mcp/group-tools.ts`, `groups.adjust_quota`. |
| P1 | Ops token-disclosure policy | The shared bridge excludes `tokens.reveal` and its `access:secrets:read` scope. Ordinary token creation has a separate approved proposal and exact-result copy card. | The preexisting direct `list_enrollment_tokens` tool remains model-callable without confirmation and returns raw activation codes from the latest 50 records. Shared scope exclusion therefore does not establish a universal no-disclosure policy for Ops AI. Reconcile the policy and narrow reads explicitly; do not use a bulk list to retrieve one newly created code. | Baseline `lib/admin-ops-ai/contracts.ts:432-439`; `lib/admin-ops-ai/domain-groups.ts:259-290`, `executeListEnrollmentTokens`; `lib/admin-ops-ai/runtime-tools.ts`, `list_enrollment_tokens`. |
| P1 | Tutorial slots and bookings | MCP can list slots, course assignments and group bookings, and read one booking. | No registered tutorial write for availability create/delete, assign to an existing slot, move, cancel, or tutor-course assignment. Legacy Ops methods exist but the corresponding mutations have `isModelCallable: false`; their source presence is not model support. | `lib/admin-mcp/tutorial-tools.ts:12-28`; `app/(admin)/admin/(academic)/schedules/actions.ts`, `executeAdminCreateTutorAvailability`, `executeAdminDeleteTutorAvailability`, `executeAdminAssignTutorialSession`, `executeAdminMoveTutorialSession`, `executeAdminCancelTutorialSession`, `executeAdminUpdateTutorCourses`; `lib/admin-ops-ai/contracts.ts:367-383`. |
| P1 | Course identity and canonical-only courses | The Admin UI reads active `mataKuliah` records and can edit a course that has no legacy row. | MCP `courses.list` reads only `courses`; `courses.get/update` require a legacy row. Canonical-only courses can disappear from this operation family or fail with `NOT_FOUND`. The authoring catalog and Ops legacy read helpers have different projections, so an agent may discover an ID that another operation rejects. | `app/(admin)/admin/(academic)/courses/actions.ts:46-73,176-193`; `lib/admin-mcp/operations-tools.ts:35-36`; `lib/admin-mcp/academic-tools.ts:20-23,34-47`; `lib/admin-ops-ai/domain-academic.ts`, `executeListCourses`. |
| P1 | Academic event side effects | MCP has `schedules.create/update/delete` with revisions and signed plans. | MCP writes the table directly. The Admin actions also request immediate central Google Calendar sync. MCP/Ops writes therefore do not follow that immediate side-effect path. Provider success must remain a separate result from the database mutation. | `lib/admin-mcp/scheduling-tools.ts:16-29`; `app/(admin)/admin/(academic)/schedules/actions.ts:987-1035`; `lib/schedule/academic-event.ts`. |
| P1 | Finding the target to operate on | Bounded list tools and exact-ID reads exist. | MCP users, groups, tokens, academic schedules and jobs have little or no search/status/course/date filtering. The UI can filter several of these. Finding one target may require many pages; do not infer absence from the first page. | `lib/admin-mcp/access-tools.ts:29-36`; `lib/admin-mcp/operations-tools.ts:43-54`; `app/(admin)/admin/(academic)/groups/actions.ts`, `AdminGroupsQuery`; `app/(admin)/admin/(academic)/users/actions.ts`, `AdminUsersQuery`. |
| P1 | Ops AI provider actions | MCP can queue media upload, Meet create/end, notification send, generation and form export when OAuth consent allows them. | Browser Ops filters external mutations. Removing that filter is insufficient: `enqueueAdminOperation` requires OAuth client/resource consent while browser operations use `authMethod: "session"`. A session-bound, reviewed delegation adapter is needed. | `lib/admin-ops-ai/registered-operations.ts`, `excludedScopes`, `excludedOperations` and registration filters; `lib/admin-mcp/external-jobs.ts:13-26`. |
| P2 | Course access settings and public demo selection | `courses.update` changes title, category and description. | No registered operation for free access windows/pricing category or the singleton public demo selection. Admin web/native already have shared validation and revision-aware services that should be reused. | `lib/admin-mcp/academic-tools.ts`, `courseDefinition`; `app/(admin)/admin/(academic)/courses/actions.ts:156-212,250-305`; `lib/native/academic/course-settings-service.ts`, `updateCourseSettingsFromNative`, `updateNativeDemoSelection`. |
| P2 | Materials and documents | MCP can list/read uploaded material metadata and update title, type, subcategory, year and chapter links. Authoring has its own source and bundle workflows. | Admin PDF intake, catalog removal, manual text document edits/status and title standardization are not equivalent to `materials.update_metadata`. Some published V3+ products support authoring revisions. Legacy Admin Diktat PDF regeneration is UI-only. V4 and V5 bundle-owned Diktats use the authoring PDF verification workflow. | `lib/admin-mcp/academic-tools.ts`, `materials.update_metadata`; `app/(admin)/admin/(academic)/courses/actions.ts`, `saveCourseMaterial`, `deleteCourseMaterial`, `updateDocumentStatusAction`, `updateArticleContentAction`, `standardizeDocumentTitleAction`, `batchStandardizeDocumentsAction`; `app/api/admin/course-materials/batch/*/route.ts`. |
| P2 | Video playlists and upload sources | MCP supports playlist create/list and individual video create/update/delete. | Playlist rename/update and deletion are missing. MCP video creation accepts an HTTPS source; existing Admin upload and stored-media flows are broader. A new tool must preserve file ownership and course checks rather than accept arbitrary storage keys. | `lib/admin-mcp/academic-tools.ts`, `videoDefinition`, `videos.playlists.create`; `app/actions/video-actions.ts:294-378`, `updateVideoPlaylistAction`, `deleteVideoPlaylistAction`, `saveCourseVideoAction`. |
| P2 | Media Library | MCP supports list, resolve and new-file upload up to 512 KiB. | Admin UI permits larger files and folder/create, rename, move, copy, replace and delete actions. MCP needs a scoped upload-handle or staged-file path for larger assets, not an unrestricted payload increase. | `lib/admin-mcp/external-contracts.ts:36`; `lib/admin-mcp/external-tools.ts:15`; `lib/media.ts:69` defines the UI 200 MiB limit; `app/api/admin/media/ops/route.ts:137-261`. |
| P2 | Flashcard maintenance | Product bundle authoring can produce flashcards under its review and publish workflow. | No equivalent registered manual set/card create, update or delete operation for the existing Admin flashcard catalog. Do not use bundle creation as a claim of full manual parity. | `app/(admin)/admin/(academic)/courses/flashcard-actions.ts:263-337`; `lib/admin-mcp/operations-catalog.ts`, native academic route reason. |
| P2 | Assessment maintenance and grading | Existing authoring covers question creation/revision and quiz assembly. Modular assessment has its own workflow and quality gates. | Admin question deletion, quiz-template deletion, attempt inspection/grading and the UI's quiz analysis are separate actions. `reset_quiz_attempt` is a disabled legacy model mutation, not a current capability. Audit dependencies, disclosure and score/reward effects before enabling new tools. | `app/api/admin/questions/[id]/route.ts:58-71`; `app/actions/tutor-management.ts:446,1475`; `app/actions/tutor-quiz-grading.ts:19,76`; `app/api/admin/quiz-insights/[id]/attempts/route.ts`; `app/api/admin/quiz-insights/[id]/analyze/route.ts`; `lib/admin-ops-ai/contracts.ts:347-355`. |
| P2 | Group metadata and membership workflows | MCP supports create/update/status, add/remove member and quota correction. | The MCP group definition requires a complete name/year/semester/date/course payload and omits UI fields such as notes and a custom package label. Individual membership changes work, but there is no atomic initial-member payload. Full deletion deliberately differs from archival. | `lib/admin-mcp/group-tools.ts`, `groupDefinition`, `groups.create/update`; `app/(admin)/admin/(academic)/groups/actions.ts:255-271,338-354,382-397`. |
| P2 | Zero quotas across group editors | MCP and token storage can represent total zero or a positive total with weekly zero. Native group edits preserve an existing zero-total, zero-weekly group. | The web group form still sends `Math.max(1, formWeeklyQuota)` on create and edit. It changes positive-total weekly zero to one, and the corrected shared validator rejects total zero with that forced weekly one. Native group validation permits zero only when editing an existing zero-total, zero-weekly group; it rejects group creation with zero and metadata edits of a positive-total, zero-weekly group. These preexisting UI restrictions remain outside the token fix. | `components/admin/groups-dashboard.tsx:258,313`; `packages/academic/study-group-edit.ts:25-29`; `lib/native/academic/administration/study-group-service.ts:82-92`. |
| P2 | Existing token maintenance and direct enrollment | MCP can create/reveal/revoke tokens and read enrollments. Group member changes can grant course enrollment and group edits can extend access. | There is no `tokens.update` for an existing token's capacity/expiry, no issuance to an existing group, and no direct enrollment grant/extension/revoke tool. These are capability gaps, not all verified UI parity gaps. Existing group operations cover only some outcomes. | `lib/admin-mcp/group-tools.ts`, `tokens.get/reveal/create/revoke`; `lib/admin-mcp/enrollment-tools.ts:11-20`. |
| P2 | Broadcast scale and visibility | MCP uses explicit active-recipient snapshots and supports app/FCM broadcast with consent. | Audience discovery rejects more than 1000 recipients and has no snapshot continuation. Ops cannot send through this path. History lacks UI filtering and recipient detail. Future batching must preserve the approved recipient set, not widen the audience. | `lib/admin-mcp/external-tools.ts:40-58`; `lib/admin-mcp/external-contracts.ts`, `notificationPayload`; `app/(admin)/admin/(academic)/notifications/actions.ts:47-111`. |
| P2 | Cache policy and refresh | Admin can read/update offline policy and invalidate a course or resource. | No shared MCP/Ops operation exposes these controls. They need revision checks and bounded scope already present in the HTTP paths. | `app/api/admin/offline/policy/route.ts`, `GET/PATCH`; `app/api/admin/offline/revalidate/route.ts`, `POST`; `app/api/admin/offline/catalog/route.ts`. |
| P2 | Monitoring and model settings | MCP has two aggregate analytics reads and feature-flag status. Ops has a few additional read helpers. | Web analytics sync, detailed Zyra/AI metrics, tutor activity inspection, model assignments/reset and latency refresh lack complete shared operation coverage. Latency refresh is billed provider work and must be explicit. | `lib/admin-mcp/system-tools.ts:14-25`; `app/api/admin/analytics/sync/route.ts`; `app/api/admin/zyra/ops/route.ts`; `app/(admin)/admin/ops/tutor-activity/actions.ts`; `app/(admin)/admin/ops/models/actions.ts:53-137`. |
| P3 | Other operational surfaces | Forms/blogs/links have broad support; Meet metadata and create/end are present. | Discussion moderation, general spreadsheet exports beyond form responses, discount vouchers and Meet record maintenance remain separate Admin workflows. Plan one bounded domain at a time rather than adding a general SQL/HTTP executor. | `app/(admin)/admin/discussions/page.tsx`; `app/api/admin/export-spreadsheet/route.ts`; `app/(admin)/admin/pricing/actions.ts`; `app/api/admin/meet/records/[id]/delete/route.ts`; `lib/admin-mcp/operations-catalog.ts`. |

### Findings that are not missing active operations

- `app/api/admin/authoring-context/route.ts` returns `BROWSER_MANUAL_AUTHORING_RETIRED` with HTTP 410. It is not an active workflow to restore merely because no MCP mapping exists.
- `app/api/admin/material-instances/[id]/retry/route.ts` and `app/api/admin/assessments/[id]/re-ingest/route.ts` return the shared retirement response. Do not count them as missing retry operations for the current authoring workflow.
- Source extraction, bundle validation, review and publication already have separate authoring tools. Their permission and exact-revision gates are part of support, not a gap to bypass.
- `groups.members.remove` leaves existing course enrollment intact by contract. `tokens.revoke` stops new enrollment without deleting group history. Those operations must not be presented as access revocation or group deletion.

## Exclusions and boundaries

The baseline records PKA as explicitly excluded from the Admin MCP expansion by an earlier product decision in `docs/operations/admin-mcp.md` and `operations-catalog.ts`. Ops still exposes the direct read `list_pka_registrations` (`lib/admin-ops-ai/contracts.ts:479-486`), while its PKA announcement and schedule mutations are not model-callable. This is a policy and inventory difference to reconcile; the MCP exclusion is not proof that every interface excludes all PKA reads. This PR does not reinterpret the earlier decision. A later explicit request can change it through a scoped design and review.

Provider credential management, OAuth account approval, personal account/session switching and device permission are distinct authority boundaries. Adding an operational tool must not turn an existing Admin session into another account's consent or expose credentials.

Sensitive reads, token disclosure, administrative role grants, broadcasts and exports are not interchangeable with ordinary reads. MCP has separate scopes for several of these. Ops intentionally excludes some scopes or operations at the baseline. These are current policy and implementation choices, not proof that the product can never support a reviewed approval path.

Those bridge exclusions do not govern every direct legacy read. In particular, `list_enrollment_tokens` still returns token strings, as recorded above. This is an existing policy discrepancy to review, not a reason to expose more secrets or an authorization path for the shared `tokens.create` result.

Pricing, model assignment, media deletion and similar entries marked `excluded` in the catalog are also current coverage decisions. Only PKA has the explicit prior-product-decision statement found during this audit. The generic catalog reason, "mutations require service invariants and concurrency review," is not an immutable prohibition.

The configured 1 MB tool result/input bound, list pagination, 512 KiB media upload, 1000-recipient broadcast snapshot and 5000-response form-summary/export snapshot serve bounded execution. Some constrain useful work. Replace them with scoped pagination, staged assets and durable batches where needed; do not simply remove limits.

## Receipt and provider-result semantics

`admin.operation_receipt` proves a database commit recorded under the original operation and request key. It does not prove Google, FCM, storage or generation completed. A `queued` result only confirms enqueue. After a timeout or unknown provider outcome, read the original receipt and job; do not create a new key to repeat a possible side effect.

The existing external outbox binds the actor, live session, environment, OAuth client/resource and required scopes. It rechecks authority before provider work. Browser Ops needs a deliberate session-based equivalent if it is to support those same effects. Reusing internal credentials or deleting the OAuth check is not a parity fix. The queue adapter and deployment configuration determine the runner; historical provider names in documentation do not establish the active provider.

## Recommended implementation order

1. Complete the token/quota fix and preserve zero through create, proposal, confirmation and storage. Test the remaining Tutor reschedule zero fallback separately. Keep custom group/token semantics in one shared helper.
2. Reconcile the coverage inventory at action level. Map each active action to a registered operation, a bounded sequence, an explicit exclusion or a dated gap. Record the browser Ops policy separately. Exclude retired routes from active parity metrics.
3. Add bounded target filters and align canonical/legacy IDs. Agent tasks should find the same course, group, token and user as the Admin UI without scanning the entire dataset.
4. Expose tutorial availability, booking and tutor-course actions through shared domain services with revisions, collision and quota checks, audit receipts and replay tests. Preserve notifications and Calendar side effects.
5. Align course access settings, document maintenance, playlists and flashcards. Reuse current projections, dependencies and authoring quality gates. Prefer explicit partial edits where the UI already supports them.
6. Design browser Ops provider delegation, staged upload handles and approved recipient batches. Verify database outcome and provider outcome separately, including partial success, lost responses, revoked consent and retry behavior.
7. Extend monitoring, offline policy, grading, exports and the remaining domains with their own scoped contracts. Keep irreversible deletion, role changes, disclosure, billing/provider spend and public publication explicit.

For each addition, update the MCP schema, scope/consent, capability discovery, browser policy, packaged skill/host guidance and action-level inventory together. Verify the exact staging environment and report repository, package and deployed-server status separately.

## Verification state

This audit used repository reads and static enumeration, with the companion no-query registry measurement described above. It did not write business data, contact providers, open a browser or execute a live model prompt. It introduced no schema, role, scope, deployment or credential changes. The custom token implementation and its focused regression tests are separate work in the same PR. All remaining rows above are open until evidence confirms otherwise.

## Follow-up: bounded target lookup and playlist operations

This follow-up adds optional filters before pagination for users, legacy courses, groups, tokens, schedules, jobs, materials and videos. Token expiry is not a capacity check. Group text search operates on a redacted label. Playlist get/update/delete-empty use the existing video scopes, revision checks and offline catalog invalidation; nonempty playlist deletion and storage deletion remain separate. Two Tutor reschedule checks preserve weekly quota zero, and the web group editor no longer forces a minimum of one. Native editor restrictions, canonical-only course parity, tutorial writes, provider effects, and the other audit findings remain open. Registration and CI evidence are recorded in the corresponding PR; no live deployment is asserted here.
