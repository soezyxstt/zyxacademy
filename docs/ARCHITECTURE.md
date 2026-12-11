# Zyx Academy Architecture

Zyx Academy is a full-stack, multi-platform learning management system built with Next.js 16.5 (App Router), React 19, TypeScript, Drizzle ORM, Neon PostgreSQL, Neon Object Storage, Neon Functions, Cloudflare Edge/AI services, Capacitor 7 (mobile), and Tauri v2 (desktop).

## 1. System Topology and Boundaries

```text
Clients: Web Browser | Capacitor 7 (Android/iOS) | Tauri v2 (Windows/macOS/Linux)
  |
  v
Web Tier: Two-Deployment Split (Marketing + LMS)
  |-- Marketing (apps/marketing):
  |     |-- Staging (live): https://staging.zyxacademy.com
  |     |-- Production (rollout pending): https://www.zyxacademy.com
  |-- LMS (Next.js 16.5 App Router):
  |     |-- Staging (live): https://app-staging.zyxacademy.com (Cloud Run Bangkok asia-southeast3 behind Cloudflare Edge Worker)
  |     |-- Production (rollout pending): https://app.zyxacademy.com (Cloud Run Bangkok asia-southeast3 behind Cloudflare Edge Worker; www.zyxacademy.com remains current origin until cutover)
  |-- Route groups: (student), (tutor), (admin), /api/*, /api/mcp/authoring, /offline (plus legacy (marketing) routes during cutover)
  |
  +--> Data Layer (Drizzle ORM -> PostgreSQL only, no SQLite/Turso fallback)
  |      |-- Neon PostgreSQL (separate staging & production branches)
  |      |-- Neon Object Storage (private S3-compatible buckets, STORAGE_PROVIDER_MODE=neon)
  |
  +--> Background Compute & Queues
  |      |-- Queue Abstraction (QUEUE_PROVIDER): Google Cloud Tasks + Scheduler (default) | noop | memory
  |      |-- Worker Runtime: Neon Functions (workers/neon-background, function zyxcompute)
  |
  +--> Cloudflare Edge & AI Platform
         |-- Cloudflare AI Gateway (multi-provider routing, BYOK aliases, query-key fallback)
         |-- Cloudflare Vectorize (768d canonical-content-v2 & admin_ops_knowledge namespaces)
         |-- Cloudflare Workers KV (12h AI model catalog cache, profile-free tutor cache)
         |-- Cloudflare Workers: vector-api, zyra-control-plane, realtime, diktat-renderer, python-runtime, staging-web-edge
```

### Core Architectural Invariants
- **PostgreSQL only**: `lib/db/index.ts` requires PostgreSQL (`DATABASE_URL`). Isolated contract tests use PGlite.
- **Private object storage**: Serving staging and production use private Neon S3-compatible buckets (`STORAGE_PROVIDER_MODE=neon`). Authorized files are served through access-checked routes or short-lived signed URLs; no public asset proxy exposes private academic or user objects.
- **Non-blocking heavy work**: Ingestion, vector sync, PDF rendering, mastery recomputation, calendar sync, and AI batch generation execute via the queue abstraction (`QUEUE_PROVIDER`) and `workers/neon-background`.
- **Web vs Worker separation**: Modules consumed by `workers/neon-background` must remain framework-neutral (no Next.js or React imports). Verified by `bun run audit:web-boundaries` and `bun run worker:deno:audit`.

## 2. Multi-Platform UI and Client Data Architecture

### Separated Mobile and Desktop LMS Shells
LMS surfaces separate mobile and desktop navigation and views under `features/` (`student-dashboard`, `student-assessment`, `student-profile`, `student-schedule`, `tutor-dashboard`, `tutor-schedule`, `admin-home`, `discussions`, `grading`), verified by `bun run audit:ui-separation`:
- **Navigation**: Desktop uses hybrid domain-grouped sidebars; mobile uses `MobileNavbar`, bottom navigation tabs, and sheet drawers with history-backed overlay dismissal (Android Back closes the top dialog/sheet/sidebar before navigating back).
- **Sticky Tabs**: `components/ui/tabs.tsx` provides full-width sticky horizontal tabs. On mobile (`< 768px`) they use a horizontally scrollable strip with edge fades and scroll arrows; on desktop (`>= 768px`) overflow collapses into a `More` / `Lebih` popover.
- **Global Search**: Unified command-menu search (`cmdk`) scoped by role and access permissions.

### Client Data Fetching (`@tanstack/react-query`)
Client data ownership follows [data-fetching.md](data-fetching.md):
- Account-scoped query keys prevent cross-account cache leaks during account switching.
- Server Components (RSC) handle initial page hydration and streaming boundaries; TanStack Query manages interactive client reads, optimistic updates, and mutation invalidation.
- Request-scoped session and read deduplication avoid redundant database queries within a single request.

### Shared Learning and AI UI (web)
`@ui-sdk/react` primitives and the local `components/ui-sdk/` adapters provide controls for Zyra, Ops AI and inline learning conversations. `AiMessageRenderer` composes readable answer text, optional validated `uiSpec` and legacy canvas content through `AssessmentUiRenderer`, the renderer used by quizzes and solutions. `safeLearningUiSpecSchema` deeply validates the version 1 block-array subset: steps, disclosures, formulas, callouts, graphs, bounded 3D and supported simulation models. AI and Product `learning_ui` specs cannot carry raw HTML, JavaScript, image URLs or document assets; existing admitted visual families keep their own paths.

Article selection opens a compact conversation after its source block; Playground selection and coaching use the same inline component beside the editor. Custom Ask only opens and focuses that local composer; selection presets send directly. Closing a thread stops its active request and retains its local messages under the same source anchor. Replies use the page's reading flow. A deterministic client rule selects the existing help intent from the explicit question and active host context, without a Tutor/Python selector. Generated code stays a proposal until the learner applies it through the guarded editor bridge. AI Markdown renders under a static code boundary so it cannot inherit or overwrite an Article example draft.

Prompt execution propagates typed retry disposition through the Tutor harness, RAG result and inline stream. Pending requests keep their ID; confirmed failures permit a fresh ID only on an explicit retry. Unavailable receipts and uncertain outcomes do not invite a futile same-ID loop or an automatic redispatch. Context-change and quota errors retain distinct status and access checks.

Requests bind the account, course and source context, preserve the request identity for recovery, and use owned server history. Server assessment, coding assistance, quota and replay policy remain authoritative. This web interaction contract is pending staging rollout; native clients retain their existing composer and reader flows. No new API, MCP tool, scope, consent or authoring schema is introduced by this interaction revision.

### Native Wrappers and Offline Reader
- **Mobile (`apps/mobile`)**: Capacitor 7 shell loading the live origin with native bridges for FCM/APNs push notifications, local study reminders, camera restore recovery, OS share/files, haptics, pull-to-refresh, Android App Links (`/.well-known/assetlinks.json`), iOS Universal Links, and offline fallback (`/offline`).
- **Desktop (`apps/desktop`)**: Tauri v2 shell with single-instance deep-link routing (`zyxacademy://`, `zyxacademy-nightly://`), persisted side-by-side window geometry, desktop push bridge, and signed `tauri-plugin-updater` / delta updates.
- **Offline Shell**: Decoupled offline service worker and native offline reader store saved readings in account-scoped private storage and clean up on sign-out or account switch.

## 3. Identity, RBAC, and Saved Account Sessions

### Better Auth + Canonical RBAC
- Better Auth (`user`, `session`, `account`, `verification`) uses Google OAuth with PKCE and supports username and password on web for existing verified accounts. PostgreSQL stores a unique lowercase username and a Better Auth password hash under the account's `credential` provider. Credential setup requires a recent session and commits both fields and the hash together.
- Canonical domain authorization uses `pengguna`, `peran` (`admin`, `tutor`, `murid`), and `pengguna_peran` (many-to-many role assignments), allowing multi-role users.
- Active sessions visiting marketing entry routes redirect to their role dashboard using the canonical public origin.

### Saved Account Sessions
The sidebar account menu supports up to 5 concurrent saved Zyx sessions:
- **Web & Desktop**: Saved sessions switch active cookies without re-authenticating with Google; adding an account uses system-browser OAuth with `login_hint`.
- **Android**: Uses the `ZyxGoogleAuth` Credential Manager plugin with explicit browser fallback on cancellation or older APKs.
- **Isolation on switch**: Switching or removing an account clears account-scoped TanStack Query caches, private offline reader caches, guarded coding drafts, and active Zyra conversation overrides, while pausing receiving-tab interactions until the new session identity settles.

## 4. Canonical Content and Authoring Pipeline

Zyx separates authoring from publication using deterministic, versioned bundles:

```text
Source PDFs / Documents
  -> Source Pack (lossless transcription, page checksums, figure extraction)
  -> Idea Bundle V3 (atomic Ideas, provenance, learning sections, relations)
  -> Product Bundle V4 (structured scientific Articles, authored Diktats, flashcards)
  -> Product Bundle V5 (standalone reviewed solution collections)
  -> Flexible Revisions (stable-ID MCP edits, selective review reuse, atomic release, restore)
```

- **Product V4 (default for Article & Diktat)**: Supports ordered scientific blocks, KaTeX math, typed `zyx-visual` Markdown embeds, sandboxed `interactive_document` widgets (with theme/resize/offscreen-pause messaging), source figure assets, and static 1 to 4 page Diktat PDFs. The additive `learning_ui` visual uses `ui: { version: 1, blocks: [...] }`, a learning objective and a required text/table fallback, referenced through existing Article/Diktat `visual_ref` parts. Product and assessment versions remain unchanged; flashcards and V5 retain their schemas.
- **Canonical learning UI print**: `learning-ui-static.ts` expands steps and disclosures, renders supported models at their default state, includes the complete model data and authored fallback, and binds the result to `zyx-learning-ui-static-v1` snapshots. Diktat `staticMarkdown`, lineage, hashes, canonical renderer identity and the A4 budget still apply. Oversized or invalid content fails the PDF request.
- **V4 Verification and Review**: The default `logic` purpose checks structure, references, notation and supported models without a browser or PDF. Semantic review binds its exact receipt. An explicit `pdf` purpose prepares final Diktat artifacts through the configured renderer and reuses valid unchanged targets. Publication requires current logic and review plus exact canonical PDFs for included Diktats, with no screenshot, page-capture or visual-review gate. Legacy V2/V3 keep their separate policy.
- **MCP Surface (`/api/mcp/authoring`)**: Streamable HTTP MCP server hosted on the LMS origin (`https://app-staging.zyxacademy.com/api/mcp/authoring` live on staging; `https://app.zyxacademy.com/api/mcp/authoring` target for pending production split), exposing authoring, assessment, and admin operations with OAuth PKCE consent, 4 default OAuth scopes plus explicit publication/admin grants, capability discovery, and operation receipts.
- **Authoring distribution**: The live schema and playbooks describe the same `learning_ui` contract as canonical skill source 0.5.9. `authoring-skills.lock.json` binds server resources to an immutable mirror commit. Source changes, mirror publication, deployed server resources and installed host packages have separate release evidence.

## 5. Zyra AI Architecture and Multi-Provider Routing

### Cloudflare AI Gateway and Dynamic Model Registry
All LLM requests route through Cloudflare AI Gateway (`CF_AI_GATEWAY_URL`, `CF_AI_GATEWAY_TOKEN`):
- Supports multi-provider BYOK aliases and query-key fallback configured per feature or globally in `/admin/ops/models`.
- Dynamic model-list discovery caches provider catalogs in Workers KV for 12 hours (14-day stale-usable window) and sorts newest first by verified release date then provider `created` timestamp.
- Scheduled (00:00 and 12:00 UTC) and manual 3-sample median latency probes monitor provider responsiveness.
- Three consecutive failures trigger a 5-minute alias cooldown with automatic fallback to healthy aliases.

### Zyra Distributed Quota Coordinator
`workers/zyra-control-plane` (Cloudflare Worker with SQLite Durable Objects) coordinates distributed allowance leases, fairness across project slots, and masked health diagnostics:
- Every learner generation acquires a lease before provider dispatch and commits or refunds idempotently on completion or terminal failure.
- Standard student daily turns scale by gamification rank bonus (15 to 18 turns per Jakarta day).
- Operational telemetry uses fixed-column `zyra_operational_events` and never stores prompts, responses, raw keys, object keys, or learner identities.

### Grounded Retrieval and Vector Synchronization
- **Canonical learning index**: 768-dimensional cosine Cloudflare Vectorize index (`canonical-content-v2`). Legacy namespaces (`learning`, `practice`, `past_exams`, `idea`, `product`) are retired and quarantined (`VECTOR_SYNC_LEGACY_NAMESPACE_RETIRED`); no legacy KO retrieval fallback exists.
- **Transactional outbox (`vector_sync_queue`)**: Canonical publication, withdrawal, and question mutations enqueue deterministic outbox rows. Workers reread canonical state under advisory locks before provider writes, isolate failures by vector identity, and enforce assessment answer safety (no answer keys in shared caches or active-attempt retrieval).
- **Admin Ops Knowledge**: Separate `admin_ops_knowledge` Vectorize namespace and prebuilt `lib/admin-ops-ai/ops-docs-index.json` index curated documentation (`CURATED_ADMIN_KNOWLEDGE_ALLOWLIST`), never mixing with student tutoring namespaces.
- **Zyra streaming & pedagogy**: Live SSE streaming with response progress indicators, KaTeX macro normalization, subtle follow-up quick actions, automatic AI thread titles, and in-memory per-session language overrides (bounded to 32 sessions).

### Additive response and history contracts
Optional `uiSpec` and SSE `data-ui` events extend the existing text/canvas flow. Clients validate UI before display and retain the text when a spec is absent or invalid. Tutor history writes `zyra-chat-sources-v3` when UI is present and still reads legacy source arrays and v2 canvas envelopes through the existing JSON field, without a database migration. Ops AI adds optional UI to `OpsAiMessageV2` and its account-scoped history. Tutor cache keys include the updated prompt/schema versions, and stored UI passes the same validation on read. Assessment safety checks cover structured UI as well as prose.

Grounded Zyra turns can recover complete response fields from malformed provider JSON within the original provider attempt. A missing or incomplete optional visual can leave a prose-only answer after server validation. Teaching-state requirements for citations and checkpoints still apply, and protected assessment replies use the existing text guard and answer-leak checks.

Zyra chat and inline explanations render named disclosures, interactive steps, and a keyboard-accessible table for typed chart values. Open controls keep their state and focus as prose streams. Post-submit review shows its results table only after release. Protected tutor turns use text hints and bypass shared response caches. The inline review tool validates its UI within the existing authorized learner session.

Ops AI's internal `render_response_ui` tool returns a safe response spec to the web stream. It executes no domain mutation and adds no public MCP tool or scope. Citations, work traces and action proposals keep their existing authority and confirmation paths. This repository contract does not establish deployment or native renderer support.

Ops AI seeds the first model call with matching local excerpts from the curated documentation index. Official citations come from `retrieve_admin_knowledge`, which queries the isolated semantic index and hydrates the candidate source records in one batch. The web client renders complete, validated response specs as they arrive and exposes chart values in a keyboard-accessible disclosure. Text streams independently of rendered blocks.

Authenticated web and native admin chat requests send the selected interface language as an optional `responseLanguage` of `id` or `en`. Ops AI uses it for generated responses, follow-ups, session titles, work traces, and browser bridge summaries. The default for requests without a language is Indonesian. Exact operation IDs, schemas, source text, and approval bindings keep their original values.

## 6. Assessment, Coding, Discussions, and Scheduling

- **Assessments**: Canonical `soal`, `asesmen`, `percobaan_asesmen`, and `jawaban_murid` with compatibility projections (`quiz_templates`, `student_quiz_attempts`). Timed quizzes accept timeout/late submissions and cap recorded duration at `timeLimitSeconds`; untimed quizzes omit deadlines.
- **Live Classroom (`FEATURE_LIVE`)**: `workers/realtime` WebSocket sessions authenticated with `LIVE_HMAC_SECRET`.
- **Python Learning**: Editable Python blocks in Articles, viewport-aware Playground editor, browser Pyodide runtime, staging WASI terminal via `workers/python-runtime`, explicit Submit grading (`CODING_BROWSER_PROVIDER`), and contextual inline Zyra coaching. See [coding-foundation.md](coding-foundation.md) for the web interaction contract and rollout status.
- **Discussions**: 13 PostgreSQL tables with GIN full-text search (`0041`), bilingual scoped channels, immutable retry keys, `@Zyra` AI dispatch with cooldowns, mention handles, and emoji status. See [discussions.md](discussions.md).
- **Google Calendar Sync**: `google_calendar_sync` (`0040`) syncs personal offline OAuth calendars and the shared Zyx host primary calendar via daily queue dispatch and manual toolbar actions.

## 7. Student Social Identity Projection

Gamification and social features are student-only (admin gamification pages were removed):
- **Projection boundary**: Public student profiles (`/students/[publicId]`), `StudentProfileDialog`, and people search expose only authorized public fields (public ID, display name, photo/frame, rank, featured badges, equipped owned Zyra mascot, follow counts). LP balances, emails, internal account IDs, and private academic stats are never exposed.
- **Privacy & moderation**: Enforces member visibility (`0037_member_profile_visibility.sql`), bidirectional block filtering, report controls, and leaderboard opt-in.
- **Public Demo**: `/demo` reuses the exact student shell and renderers with `StudentAccountBoundary` and browser-local fictional state, never mutating live accounts or spending AI quota.

## 8. Bilingual Locale and Routing

- Supported locales: `id` and `en` via `next-intl` and paired JSON catalogs under `messages/id/` and `messages/en/`.
- `proxy.ts` handles finite public locale rewrites while preserving canonical origins.
- Preference precedence: authenticated `account_locale_preferences` -> cookie/browser locale -> default `id`.
- Background email and notification templates are worker-safe (no React/Next.js imports).

## Versioned offline data

The [offline data contract](operations/offline-data-sync.md) defines the app-managed cache and native library. PostgreSQL mutations write a durable scoped change log in the same transaction using a commit-ordered cursor. The shared client reconciles manifests, authenticates conditional reads, stages complete packages and isolates account, environment and language. The event stream is only a hint; startup, resume, reconnect and periodic checks recover missed changes. Native transport uses fixed offline routes with internal WebView cookies.
