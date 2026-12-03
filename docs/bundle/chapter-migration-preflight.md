# Check a chapter reading migration on staging

This operator workflow describes the quarantined staging pilot. The [V3 release cutover](authoring-revisions.md#replace-a-published-v3-chapter-from-a-separate-lineage) uses a separate Product V5 revision and the scoped release tools. Pilot drafts remain quarantined.

Run this read-only check before proposing a chapter migration. It does not
create a draft, restore or withdraw an edition, update progress, repoint
URLs, render PDFs, or authorize publication.

From an operator environment already bound to the staging deployment, run:

```sh
bun --conditions=react-server scripts/authoring/inspect-chapter-migration-source.ts IMPORT_ID EXACT_SOURCE_SHA256 [CANDIDATE.zip]
```

The command verifies the configured staging origins, database, and storage
bucket before loading a client. It reads the immutable import archive and
uses one repeatable-read, read-only database snapshot. The source must still
be the published, student-selected Article and Diktat in the same chapter,
with the original publication receipt, canonical inventory, and exact pins.
A foreign published product pinned to either edition or a dependent card/set
requires a separate migration strategy. Do not drop those pins to pass.
Open drafts are reported, not adopted or withdrawn. Proposed version numbers
include historical inventory and are **not reserved**.

With a candidate, the official archive validator must succeed before the
identity comparison. Only a chapter Product V5 containing Article V5 and
Diktat V4 is eligible. Every retained card, set, and pin is compared against
the source. An older deployment without Article V5 support will reject the
archive; do not relabel an older article or relax admission. The comparison
binds protected identities and source evidence, not pedagogical quality.

Neither the plan hash nor the comparison hash is a publication receipt or a
trusted printing result. A future writer must recheck the exact root, source,
candidate, latest version floors and dependencies under the published locking
protocol, handle any existing draft expressly, and verify current routes and
learner history. The new edition needs its own reviews, reader checks, and
canonical verified PDF. There is deliberately no new MCP action or scope in
this change: only a staging operator can inspect. It is not a workflow for
changing production.

## Stage an exact candidate, without publishing

On staging only, an authorized administrator may persist a V5/V4 candidate
after the preflight comparison. Pass the exact comparison hash from the check:

```sh
bun --conditions=react-server scripts/authoring/stage-chapter-migration.ts ACTOR_ID SOURCE_ID SOURCE_SHA256 COMPARISON_SHA256 CANDIDATE.zip
```

If one same-root draft already exists and you intend to supersede it, append
its exact ID and checksum. If there are multiple active drafts, stop and
resolve that ambiguity separately. This command does not reinterpret a draft
from another root. The archived predecessor and its history are retained.

The writer reads the uploaded bytes back and admits them, then checks the
source snapshot and candidate again after locking reader identities, including
other editions and roots. A failed comparison can leave an unreferenced
content-addressed archive; it creates no import or learner links and does not
withdraw the prior draft. Retrying the same successful draft request returns
the same import identity. An operation does not publish, notify learners,
copy progress, render an official PDF, or change a cached asset. The normal
publish and generic restage paths reject the quarantined migration draft.
There is no MCP, API or background batch writer for this staging-only pilot.


## Rehearse an exact cutover without publishing

The internal read-only helper `rehearseChapterMigrationCutover(importId, checksum)` is not a CLI, API, queue, or MCP tool. It requires the verified staging target and re-admits the archived source and the exact raw candidate ZIP. It checks the current source receipt, canonical edition, pinned dependencies, entire same-root predecessor chain, staged entity inventory and frozen plan. It returns an exact route binding and `publicationAuthorized: false`. An unavailable object, new draft, or disconnected predecessor chain fails closed. The helper does not get or write learner rows, render a PDF, or publish. No existing MCP capability, prompt or scope changes.

The PGlite contract suite runs the real migration writer, publisher, withdrawal and alias/history functions on an isolated database, then deliberately throws so the full transaction rolls back. Both Product archives are actually admitted; logic uses the real browser-free executor. Its PDF is a deliberately synthetic, valid one-page PDF. The suite verifies separate logic and PDF plans, a genuine signed fixture receipt, exact attempt-bound byte digest, and rejection of changed bytes. It does not attest to the hosted renderer or to any external publication.

The fixture checks old Article ID and slug and Diktat ID, explicit access denial, two offline removals and two exact replacements, 15 historic completions without new rows, and the existing 14 cards, schedules and pin bytes. One unchanged section retains display credit; a changed section is shown only as historic. A full rollback restores import state, canonical rows, jobs, offline events and audit rows, while all object bytes stay unchanged.

Do not remove quarantine based on this test. Before enabling a release caller: load the isolated hosted revision under a distinct DB and storage identity; generate and independently review an official exact-asset PDF and the hosted logic receipt; verify entitled and denied web/native routes and signed-in progress on the same candidate. The final cutover must recheck the locked plan and exact evidence under the joint publish/withdraw/alias transaction. Never withdraw outside that transaction.

## Read-only diagnosis for the nine-card Article pilot

A chapter like FI1 cannot use the ordinary migration writer: its nine unchanged
flashcards **and their single set** still pin the old Article edition. Keeping the old pin fails archive
admission; silently retargeting a pin violates the ordinary canonical publisher.
Do not create new card IDs or schedules to work around this.

On the bound **staging** operator only, request a read-only comparison:

```sh
bun --conditions=react-server scripts/authoring/inspect-chapter-card-rebind.ts IMPORT_ID EXACT_SOURCE_SHA256 CANDIDATE.zip
```

The output binds the two admitted archives and exact source publication receipt
to exactly ten proposed pin moves: Article→nine flashcards and Article→their one set.
The archived ordered membership must exactly match the nine retained cards, each
pointing back to the set; the canonical DB set and all member rows are checked. The card,
edition, content, set membership, downstream hash and all unrelated pins must stay
unchanged. Orphaned, co-owned, ambiguous, stale or occupied edges, affected
cards with further product fanout, and open same-root drafts are not eligible.
Unrelated historical editions are not rewritten. This is **not** a write
receipt: neither the existing staging writer nor publisher accepts this plan.

For each card, an independent reviewer must confirm that the new Article
still teaches its question and answer and identify the corresponding section.
The PGlite test rehearses exact canonical old-key removal + new-key insertion
inside an always-rolled-back fixture, with no live DB, PDF or student traffic.
It does not implement a release caller. Any future cutover needs a freshly
recomputed plan under the union of both publication lock sets, reviewed
official PDF/logic and content, one atomic publish/withdraw/alias transaction,
and explicit reviewed inverse CAS before restoring the old import.
