# Current chapter editions in the student catalogue

An online student may find two published editions of one chapter Article or
Diktat when they were published from separate Product imports. The catalogue
shows the highest compatible, attested edition; it does not remove an edition.

- Both rows must be chapter-scoped, currently published, in the same canonical
  course and chapter, and backed by published inventory items for the same
  logical Product ID, type and exact version. Each owner must be a currently
  published Product import with a published receipt in the canonical or
  explicitly mapped legacy course.
- The inventory projects the versioned canonical ID. The catalogue never infers
  equivalence from a title, slug, or an apparent suffix. Exam and non-chapter
  products, unsupported legacy rows, drafts, and unrelated editions stay out
  of the selection. A newer Diktat without a PDF cannot hide an older one that
  has a PDF; a new unstructured Article cannot hide a structured one.
- The online course list (web, Capacitor and Tauri web views, and the native API
  consumer), dashboard/outline, and catalogue counts share this filter. Reading
  progress is still looked up for the actual displayed version, not for the
  logical ID. The application does not copy learner completion or update saved
  positions. Direct historic reading URLs and exact PDF requests keep their
  existing access checks and original IDs.
- Offline is intentionally separate. The server manifest is used for both
  authorizing exact downloads and reconciling older saved readings. Dropping a
  historic row from it can be interpreted as revocation and delete a learner's
  saved copy. This change leaves that manifest, cached editions and their
  authorization untouched. The saved/offline library can still show both.
- No publication, MCP contract, notification, schema, card, or storage change.
  The correlated query narrows by existing course/chapter indexes and compares
  published inventory; it introduces no data migration. Check a populated
  staging catalogue before wider rollout.
