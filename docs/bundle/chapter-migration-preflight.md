# Check a chapter reading migration on staging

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
