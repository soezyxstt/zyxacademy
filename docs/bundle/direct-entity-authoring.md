# Direct Entity Authoring (Non-Bundle)

Status: `ACTIVE`. Replaces bundle-based creation for Ideas and learning Products (Articles, Diktats, Flashcards, and Solution Collections).

## Summary

Bundle-based creation tools (`authoring.create_idea_draft`, `authoring.submit_idea_bundle`, `authoring.create_product_draft`, `authoring.submit_product_bundle`) are disabled and return `BUNDLE_AUTHORING_DISABLED`. All new creation and edits go directly to canonical PostgreSQL tables through entity-first MCP tools.

## Tool Catalog

All tool names satisfy the 40-character portable MCP naming rule and reuse existing OAuth scopes (`authoring:read`, `authoring:stage`, `authoring:publish`, `authoring:withdraw`).

| Domain | Tools |
|---|---|
| Idea | `idea.list`, `idea.get`, `idea.upsert`, `idea.upsert_section`, `idea.upsert_relation`, `idea.set_status` |
| Article | `article.list`, `article.get_outline`, `article.get_block`, `article.upsert`, `article.upsert_section`, `article.patch_block`, `article.set_status` |
| Diktat | `diktat.list`, `diktat.get`, `diktat.upsert`, `diktat.patch`, `diktat.set_status` |
| Flashcard | `flashcard.list_sets`, `flashcard.get_set`, `flashcard.upsert_set`, `flashcard.upsert_card`, `flashcard.set_status` |
| Solution Collection | `solution.list`, `solution.get`, `solution.upsert`, `solution.patch_item`, `solution.set_status` |
| Migration | `content.migration_status`, `content.migrate_bundle_draft` |

## Small Edits on Live Content

1. Read the target entity (for Articles, call `article.get_outline` then `article.get_block` for the specific block).
2. Call the targeted patch tool (`article.patch_block`, `diktat.patch`, `flashcard.upsert_card`, `solution.patch_item`, or `idea.upsert`) with `expectedRevision` and `replaceText: { find, replace }` (or field updates).
3. If the entity is already `published` and the caller holds `authoring:publish`, the server validates the payload, writes directly to the live row without breaking reading progress or URLs, and records before/after snapshots in `audit_mutasi`.
4. New entities default to `draft` unless `publish: true` is passed with `authoring:publish`.

## Admin Course Review

`/admin/courses/[slug]/review` is the admin reading surface for direct entities. It lists Ideas, Articles, Diktats, Flashcard sets, and Solution Collections for one course grouped by chapter, defaults to the review bucket (everything except published, withdrawn, superseded, or retired, i.e. `draft`, `in_review`, and `needs_review` per `courseReviewStatusBucket`), and opens the selected entity in place (`?kind=&item=`) with publish, move-to-draft, and withdraw actions backed by the same direct `set_status` services the MCP tools use. Editing stays in the existing Documents and Flashcards admin surfaces. Pending legacy bundle drafts for the course appear in a migration section on the same page; migrating materializes their entities as drafts. Legacy bundle detail URLs (`review/idea/[bundleId]`, `review/product/[bundleId]`) redirect to the migrated entity when it resolves for the course, otherwise to the section list. The native course section read returns the same entity items with kind, chapter, and status.

## Existing Data and Legacy Bundle Draft Migration

- **Published Ideas and Products**: Already live in relational tables (`ide`, `artikel`, `bagian_artikel`, `blok_artikel`, `diktat_materi`, `set_flashcard`, `flashcard`, `solution_collections`). They are immediately editable with the direct tools with zero data migration required.
- **Unpublished Legacy Bundle Drafts**: Run `content.migration_status` to list pending `impor_bundle` drafts, then call `content.migrate_bundle_draft` per `importId` to materialize their entities as non-bundle drafts and mark the legacy import as `withdrawn`.
- **Database Migration**: `drizzle-postgres/0059_direct_entity_authoring.sql` makes `solution_collections.import_id` and `solution_collections.published_at` nullable and adds `'draft'` to `solution_collections_status_check`.
