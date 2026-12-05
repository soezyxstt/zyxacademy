# Zyx Academy Documentation Index

Master index, taxonomy, and lifecycle status registry for all technical documentation under `docs/` and active implementation plans under `plans/`.

## 1. Documentation Taxonomy

```text
docs/
├── README.md                                 # Master Index and Status Authority (this file)
├── ARCHITECTURE.md                           # System Architecture, Multi-Platform Boundaries, and Data Flow
├── features.md                               # Product Feature Catalog (Student, Tutor, Admin, Public, Native, MCP)
├── DATABASE.md                               # Neon PostgreSQL Environments, Adapters, and Migration Workflow
├── DB_SCHEMA.md                              # PostgreSQL Schema Reference
├── DEVELOPMENT.md                            # Local Setup, Commands, CI Scope, Env Vars, and Feature Flags
├── DEPLOYMENT.md                             # Production/Staging Topology, Workers, AI Gateway, and Native Releases
├── FILE_NAMING_CONVENTIONS.md                # Academic Asset Naming Formula and Directory Hierarchy
├── assessment-ui-scene-3d.md                 # Shared Assessment Scene Schema and 3D Viewer Recovery
├── data-fetching.md                          # Client Data Fetching and TanStack Query Standard
├── native-readiness.md                       # Expo readiness evidence and scope
├── mobile-native.md                          # Expo and Next.js Mobile Migration Roadmap
├── coding-foundation.md                      # Python Learning, Contextual Inline Zyra, Code Proposals, and Live Quiz
├── discussions.md                            # Bilingual Scoped Discussions Contract
├── gamification.md                           # Student Gamification, Pet Studio, Achievements, and Social Identity
├── notifications.md                          # Contextual Activity Notifications, Preferences, and Delivery
├── notifications-quiet-hours.md              # Quiet-Hour Digests, Push Isolation, and Device Sessions
├── public-showcase.md                        # Public Engineering Case Study
│
├── bundle/                                   # Canonical Authoring and Bundle Contracts
│   ├── authoring-agent-workflow.md           # Agent-Friendly Drafts, Compact Reads, Logic Checks, and Final PDFs
│   ├── authoring-context-pack-v1.md          # Authoring Context Pack V1 Export & Security Contract
│   ├── authoring-job-pack-v1.md              # Authoring Job Pack V1 and Source Pack Provenance
│   ├── authoring-revisions.md                # Stable-ID Revisions, Purpose-Bound Evidence, Atomic Releases, and Restore
│   ├── chapter-migration-preflight.md        # Read-only Staging Checks Before a Chapter Migration
│   ├── chapter-reading-edition-display.md    # Current Chapter Edition Selection in the Student Catalogue
│   ├── chapter-reading-migration-alias.md    # Scoped Aliases Preserving Links After Chapter Migration
│   ├── chapter-reading-progress-history.md   # Reading Progress Across a Same-Root Chapter Upgrade
│   ├── direct-entity-authoring.md            # Direct Entity Authoring Replacing Bundle Creation
│   ├── idea-bundle-v3.md                     # Idea Bundle V3 Contract and Bilingual Revisions
│   ├── native-archive-v5-canary.md           # Disabled Native Archive Reasoning Canary (Staging Design)
│   ├── native-archive-v5-receipt-admission.md # Synthetic Native Archive V5 Receipt Admission Rehearsal
│   ├── product-bundle-translations.md        # Bilingual Product Authoring and Revisions
│   ├── product-bundle-v3.md                  # Product Bundle V3 Compatibility Contract
│   ├── product-bundle-v4.md                  # Product V4, Shared Learning UI, Browser-Free Logic, and Canonical PDFs
│   ├── product-bundle-v5.md                  # Product Bundle V5 Contract (Artikel V5 and Standalone Solution Collections)
│   ├── synthetic-pdf-runner-qa.md            # Synthetic Article V5 and Diktat PDF QA on GitHub-Hosted Runners
│   └── v4-v5-reading-eligibility.md          # Exact V4-to-V5 Reading Candidate Eligibility Proof
│
├── operations/                               # Active Operational Runbooks and Checklists
│   ├── zyra-ops-runbooks.md                  # Zyra AI, AI Gateway, Vector Recovery, and Admin Ops Runbooks
│   ├── production-readiness-checklist.md     # Pre-Deployment Validation Gates and Invariants
│   ├── cloud-run-production.md               # Cloud Run Production Targets, Rollback, and Migration Gates
│   ├── cloud-run-staging.md                  # Cloud Run Bangkok Staging & Edge Worker Runbook
│   ├── vercel-staging.md                     # Manual Vercel Staging Release & Recovery Runbook
│   ├── offline-data-sync.md                  # Offline cache and native recovery
│   ├── admin-mcp.md                          # Admin MCP Operations, Scopes, Tool Catalog, and UI-Only Boundaries
│   ├── agent-first-content.md                # Agent-First Content Operations (Blog, Forms, Media, Recovery)
│   ├── authoring-mcp-skills.md               # Authoring MCP Skills, Purpose Contracts, Build, Pinning, and Distribution
│   ├── mcp-host-compatibility.md             # MCP OAuth Consent, Tool Schemas, and Host Compatibility
│   └── public-demo-seeding.md                # Public Demo Snapshot Policy and Guarded Seeding
│
└── audit/                                    # Open Source-Based Audits
    ├── admin-operations-coverage-2026-11-29.md # Admin, MCP, and Ops AI Coverage Audit
    └── bilingual-localization-2026-12-02.md  # Bilingual Localization Source Audit
```

## 2. Document Status Definitions

| Status | Definition |
| --- | --- |
| `ACTIVE` | Canonical source of truth reflecting current production or active staging behavior. |
| `TRANSITIONAL / LEGACY` | Preserved for compatibility or rollback support. Not for new feature development. |
| `OPEN / IN PROGRESS` | Active implementation plan or partially rolled-out capability. |
| `COMPLETED / RESOLVED` | Completed historical plan retained for reference. |

## 3. Master Document Inventory

### Core Architecture, Product, and Infrastructure

| Document | Category | Status | Purpose and Scope |
| --- | --- | --- | --- |
| [README.md](README.md) | Index | `ACTIVE` | Master documentation taxonomy and lifecycle status registry. |
| [assessment-ui-scene-3d.md](assessment-ui-scene-3d.md) | Feature Contract | `ACTIVE` | Shared scene schema, generated visuals in released assessment discussion, WebGL resource and module-load recovery, and accessible viewer controls. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Architecture | `ACTIVE` | Full-stack topology, Google OAuth and database credentials, platform and account boundaries, shared web UI SDK rendering, additive AI response/history contracts, canonical authoring with separate V4 logic/PDF plans, Zyra quota/retrieval, and bilingual routing. The revised anchored inline Zyra flow is marked pending staging rollout. |
| [features.md](features.md) | Product | `ACTIVE` | Student, Tutor, Admin, Public, Native and MCP workflows, web document ordering, password sign-in setup, docked Zyra launcher, shared AI and learning UI, canonical Diktat PDFs, bilingual study products, structured quiz prompts, Live Classroom language selection, custom session token creation, entity-first course review without bundles, and pipeline-based admin course navigation. The revised web Article/Playground Zyra and token flows are marked pending staging rollout. |
| [DATABASE.md](DATABASE.md) | Database | `ACTIVE` | Neon PostgreSQL staging/production targets, private Neon Object Storage, Drizzle migration workflow (`drizzle-postgres/`), and schema domain overview. |
| [DB_SCHEMA.md](DB_SCHEMA.md) | Database | `ACTIVE` | PostgreSQL schema reference for `db/schema.ts`, including username credentials and study product and Idea translations. |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Development | `ACTIVE` | Local setup, Bun commands, affected-only local checks, dependency-scoped CI planner, documentation index guard, environment variables, the single cataloged feature flag (`FEATURE_LIVE`), AI Gateway catalog/probes, bilingual catalogs, Google Calendar token rotation, and local V4 verification. |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Infrastructure | `ACTIVE` | Production Vercel (`sin1`), manual staging (Vercel & Cloud Run Bangkok), Neon Functions worker, `QUEUE_PROVIDER` (Inngest / Cloud Tasks), Cloudflare Workers, AI Gateway, Calendar sync, the production Fly browser cutover, and Nightly/Stable mobile & desktop releases. |
| [Cloud Run production](operations/cloud-run-production.md) | Operations | `ACTIVE` | Production targets, rollback controls, Fly candidates, scoped deploy credentials and feature settings, and migration gates through 0057. |
| [FILE_NAMING_CONVENTIONS.md](FILE_NAMING_CONVENTIONS.md) | Standards | `ACTIVE` | Standard file naming formula, taxonomy, and directory hierarchy for academic assets. |
| [public-showcase.md](public-showcase.md) | Showcase | `ACTIVE` | Sanitized public-facing engineering case study. |

### Feature and Domain Contracts

| Document | Category | Status | Purpose and Scope |
| --- | --- | --- | --- |
| [data-fetching.md](data-fetching.md) | Architecture | `ACTIVE` | TanStack Query 5 standard: account-scoped keys, validated API functions, freshness/retry/invalidation policies, student return navigation, and RSC boundaries. |
| [mobile-native.md](mobile-native.md) | Plan | `OPEN / IN PROGRESS` | Staged Expo and Next.js mobile migration, component inventory, shared transport, public form respondent checks and upload limits, offline reading verification and storage recovery, pixel parity gates, and native capability boundaries. |
| [native-readiness.md](native-readiness.md) | Audit | `OPEN / IN PROGRESS` | Independent baseline and evidence for native component, page and backend readiness. |
| [coding-foundation.md](coding-foundation.md) | Feature Contract | `ACTIVE` | Article Python, Playground execution and grading, deterministic contextual help, isolated AI snippets, code proposals with explicit Apply, owned replay and typed retry recovery. The revised inline web interaction section is `OPEN / IN PROGRESS` until staging rollout and live verification. |
| [discussions.md](discussions.md) | Feature Contract | `ACTIVE` | Bilingual scoped Q&A discussions, compact composer, immutable retries, mention handles, full-text search, single-dispatch `@Zyra` AI cooldowns, and course launcher visibility. |
| [gamification.md](gamification.md) | Feature Contract | `ACTIVE` | Student-only ranks, XP/LP ledgers, achievements, animated frames, 6 Zyra chat skins, Pet Studio (4 GLB pets + 15 fitted suits), leaderboards, and public profile privacy boundaries. |
| [notifications.md](notifications.md) | Feature Contract | `ACTIVE` | Notification policy, preference controls, scheduled email delivery limits, and the native Admin broadcast workflow. |
| [notifications-quiet-hours.md](notifications-quiet-hours.md) | Feature Contract | `ACTIVE` | Per-account quiet-hour push digests, native push isolation, and signed-in device session management. |

### Canonical Authoring Bundle Contracts

| Document | Category | Status | Purpose and Scope |
| --- | --- | --- | --- |
| [bundle/authoring-agent-workflow.md](bundle/authoring-agent-workflow.md) | Bundle Contract | `ACTIVE` | Typed V4/V5 creation, Source Pack scope for typed Idea drafts, compact discovery, browser-free V4 logic, explicit final PDFs and purpose-aware recovery. |
| [bundle/authoring-context-pack-v1.md](bundle/authoring-context-pack-v1.md) | Bundle Contract | `ACTIVE` | Export format, determinism, and security boundaries for Authoring Context Packs. |
| [bundle/authoring-job-pack-v1.md](bundle/authoring-job-pack-v1.md) | Bundle Contract | `ACTIVE` | Authoring Job Pack V1 structure, Source Pack provenance, and skill integration. |
| [bundle/authoring-revisions.md](bundle/authoring-revisions.md) | Bundle Contract | `ACTIVE` | Stable-ID edits, Idea V2 English revisions, Product derived-content review and print refresh, immutable lineage, and atomic releases with separate logic/PDF plans. |
| [bundle/direct-entity-authoring.md](bundle/direct-entity-authoring.md) | Bundle Contract | `ACTIVE` | Entity-first MCP creation and editing for Ideas and learning Products. Bundle submission tools are disabled and return `BUNDLE_AUTHORING_DISABLED`. |
| [bundle/chapter-migration-preflight.md](bundle/chapter-migration-preflight.md) | Bundle Contract | `ACTIVE` | Read-only staging checks before proposing a chapter reading migration. Pilot drafts remain quarantined; the check authorizes nothing. |
| [bundle/chapter-reading-edition-display.md](bundle/chapter-reading-edition-display.md) | Bundle Contract | `ACTIVE` | How the student catalogue selects the current published chapter edition when separate Product imports published two editions. |
| [bundle/chapter-reading-migration-alias.md](bundle/chapter-reading-migration-alias.md) | Bundle Contract | `ACTIVE` | Scoped Article/Diktat aliases installed by the exact chapter migration release transaction to preserve original links. |
| [bundle/chapter-reading-progress-history.md](bundle/chapter-reading-progress-history.md) | Bundle Contract | `ACTIVE` | Narrow section-evidence rules for carrying reading progress across an exact same-root chapter upgrade. |
| [bundle/v4-v5-reading-eligibility.md](bundle/v4-v5-reading-eligibility.md) | Bundle Contract | `ACTIVE` | Staging archive eligibility proof for exact V4-to-V5 chapter reading candidates. It always reports `releaseAuthorized: false`. |
| [bundle/synthetic-pdf-runner-qa.md](bundle/synthetic-pdf-runner-qa.md) | Bundle Contract | `ACTIVE` | GitHub-hosted synthetic Article V5 and Diktat PDF QA workflow, artifact checksums, and local reproduction commands. |
| [bundle/native-archive-v5-canary.md](bundle/native-archive-v5-canary.md) | Bundle Contract | `OPEN / IN PROGRESS` | Disabled staging design experiment for native archive reasoning presentation. Nothing in the application calls it yet. |
| [bundle/native-archive-v5-receipt-admission.md](bundle/native-archive-v5-receipt-admission.md) | Bundle Contract | `OPEN / IN PROGRESS` | Synthetic-only rehearsal of server receipt admission for native archive V5. No live adapter, endpoint, or learner route exists yet. |
| [bundle/idea-bundle-v3.md](bundle/idea-bundle-v3.md) | Bundle Contract | `ACTIVE` | Atomic Idea extraction, learning sections, provenance, bilingual authoring and stable-ID English revisions for V2 and V3. |
| [bundle/product-bundle-translations.md](bundle/product-bundle-translations.md) | Bundle Contract | `ACTIVE` | English presentation overlays, Indonesian fallback, archive validation, stable-ID revisions, and standalone V2 blueprint title editing. |
| [bundle/product-bundle-v3.md](bundle/product-bundle-v3.md) | Bundle Contract | `TRANSITIONAL / LEGACY` | Read compatibility and legacy revision lifecycle for Product Bundle V3. |
| [bundle/product-bundle-v4.md](bundle/product-bundle-v4.md) | Bundle Contract | `ACTIVE` | V4 Articles, Diktats and flashcards, bounded `learning_ui` visuals, historical scene pins, browser-free logic and semantic review, and canonical Diktat PDFs. |
| [bundle/product-bundle-v5.md](bundle/product-bundle-v5.md) | Bundle Contract | `ACTIVE` | Article V5 learning bundles, guided investigations, and standalone reviewed solution collections. |

### Operational Runbooks

| Document | Category | Status | Purpose and Scope |
| --- | --- | --- | --- |
| [operations/zyra-ops-runbooks.md](operations/zyra-ops-runbooks.md) | Operations | `ACTIVE` | Incident runbooks for all 14 Zyra alert codes, canonical Vectorize outbox recovery, Admin Ops Knowledge sync/rollback, AI Gateway failure mitigation, and proposal retention. |
| [operations/production-readiness-checklist.md](operations/production-readiness-checklist.md) | Operations | `ACTIVE` | Pre-deployment quality, contract, database, worker, AI Gateway, MCP, and native app release gates. |
| [operations/cloud-run-staging.md](operations/cloud-run-staging.md) | Operations | `ACTIVE` | Cloud Run Bangkok staging container build, Secret Manager import, retired candidate binding cleanup, Cloudflare Edge Worker routing, and rollback. |
| [operations/vercel-staging.md](operations/vercel-staging.md) | Operations | `ACTIVE` | Manual Vercel custom `staging` deployment, target guards, and recovery procedure. |
| [operations/offline-data-sync.md](operations/offline-data-sync.md) | Operations | `ACTIVE` | Admin mutation coverage, account-scoped caches, reconnect and revocation checks, and native recovery. |
| [operations/admin-mcp.md](operations/admin-mcp.md) | Operations | `ACTIVE` | Admin MCP endpoint, OAuth scopes, native outbox isolation, mutation boundaries, custom token quotas, bilingual academic metadata and Ops AI operation parity; internal Ops AI response rendering remains UI-only. |
| [operations/agent-first-content.md](operations/agent-first-content.md) | Operations | `ACTIVE` | Agent-first MCP workflows for blog, forms, media, and committed-mutation receipt recovery. |
| [operations/authoring-mcp-skills.md](operations/authoring-mcp-skills.md) | Operations | `ACTIVE` | Pinned skills catalog, source 0.5.10 custom token guidance, retained logic/PDF purposes, distribution and separate server, mirror and host verification. |
| [operations/mcp-host-compatibility.md](operations/mcp-host-compatibility.md) | Operations | `ACTIVE` | Streamable HTTP MCP OAuth consent (46 grouped permissions), tool schemas, and host compatibility boundaries. |
| [operations/public-demo-seeding.md](operations/public-demo-seeding.md) | Operations | `ACTIVE` | First-chapter Free content policy, V2 JSONB snapshot validation, and guarded seeding for `/demo`. |

## 4. Plans Cross-Reference

### Open operational audits

| Document | Category | Status | Purpose and Scope |
| --- | --- | --- | --- |
| [audit/admin-operations-coverage-2026-11-29.md](audit/admin-operations-coverage-2026-11-29.md) | Audit | `OPEN / IN PROGRESS` | Source-based Admin, MCP and Ops AI coverage, token corrections, remaining workflow gaps and a staged implementation order. Counts describe source files and registered tools, not a percentage of operational parity. |
| [audit/bilingual-localization-2026-12-02.md](audit/bilingual-localization-2026-12-02.md) | Audit | `OPEN / IN PROGRESS` | Indonesian and English source copy check, current route and state inventory, remaining presentation candidates and authored content boundaries. |

Implementation plans reside in `plans/`:

| Plan Track | Path | Status |
| --- | --- | --- |
| Admin documentation | [admin-documentation.md](../plans/admin-documentation.md) | `OPEN / IN PROGRESS` |
| Bilingual products and interface (`id` / `en`) | [bilingual-web-app.md](../plans/bilingual-web-app.md) | `OPEN / IN PROGRESS` |
| Article and Diktat authoring system design | [article-diktat-authoring-system-design.md](../plans/article-diktat-authoring-system-design.md) | `OPEN / IN PROGRESS` |
| Engineering 3D visualization rollout and advanced lab results | [engineering-3d-visualization.md](../plans/engineering-3d-visualization.md) | `OPEN / IN PROGRESS` |
| Engineering 3D SVG baseline | [engineering-3d-visualization-baseline.md](../plans/engineering-3d-visualization-baseline.md) | `COMPLETED / RESOLVED` |
| Authoring MCP distribution and playbooks | [authoring-mcp-distribution-and-playbooks.md](../plans/authoring-mcp-distribution-and-playbooks.md) | `OPEN / IN PROGRESS` |
| Marketing conversion and portfolio | [marketing-conversion-and-portfolio.md](../plans/marketing-conversion-and-portfolio.md) | `OPEN / IN PROGRESS` |
| Web navigation and performance | [navigation-performance-plan.md](../plans/navigation-performance-plan.md) | `OPEN / IN PROGRESS` |
| Product Bundle self-study | [product-bundle-sumber-belajar-mandiri.md](../plans/product-bundle-sumber-belajar-mandiri.md) | `COMPLETED / RESOLVED` |
| Native migration parallel track | [native-parallel/README.md](../plans/native-parallel/README.md) | `OPEN / IN PROGRESS` |
| Native parallel: student | [student.md](../plans/native-parallel/student.md) | `OPEN / IN PROGRESS` |
| Native parallel: academic | [academic.md](../plans/native-parallel/academic.md) | `OPEN / IN PROGRESS` |
| Native parallel: operations | [operations.md](../plans/native-parallel/operations.md) | `OPEN / IN PROGRESS` |
| Native parallel: shared UI | [shared-ui.md](../plans/native-parallel/shared-ui.md) | `OPEN / IN PROGRESS` |
| Native parallel: auth entry | [auth-entry.md](../plans/native-parallel/auth-entry.md) | `OPEN / IN PROGRESS` |
| Native parallel: integration routes | [integration-routes.md](../plans/native-parallel/integration-routes.md) | `OPEN / IN PROGRESS` |
