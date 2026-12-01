# Preserve links after an exact chapter migration

The migration release transaction, after both publication of its successor and withdrawal
of the source, installs exactly two scoped readings: the Article (its original physical ID
and slug), and the Diktat (its original physical ID). A conflicting entry fails the release.
This helper does not create candidates, approve them, admit schemas, render PDFs or release
a bundle. Until the migration writer invokes it there are no new aliases.

The ledger binds the V3 source, mixed V5 successor, course, chapter, stable product IDs and
versions. Each online read rechecks the receipt and inventory ownership, historical and
current canonical projections and source-to-target revision ancestry. An unrelated or
missing current head does not redirect. Aliases may follow a later exact descendant but
never silently infer an edition from a title, slug, or ID suffix.

Authorized web material links and plain course Diktat PDF links find a successor only
after exact routes miss. Web PDFs authorize download separately from viewing. The native
material-detail GET resolves the active ID; the reader opens and writes progress using that
new ID. Exact native assets, grants, POST actions and all offline paths remain unaliased.
Existing completions, bytes, signed URLs and saved copies are not rewritten or counted as
completion of the new edition. No new MCP route, permission, consent or public write surface.
