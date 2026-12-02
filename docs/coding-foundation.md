# Python learning

Status: `ACTIVE`, local implementation contract. Updated: 2026-11-29.

## Student surfaces

Python is always available without a new feature flag. Existing Live Quiz still
uses its established FEATURE_LIVE gate. Each course has `/courses/[id]/playground`
with CodeMirror 6 autocomplete, interactive stdin, Run/Stop, stdout, Python errors and Zyra.
Runnable Article examples use the same terminal. In the student Article reader,
fenced Markdown blocks labelled `python` or `py` also open as editable, runnable
examples. Drafts are scoped by learner, course, article version and example, subject
to the storage and course-access conditions below. Admin review and Diktat output
keep these blocks static. On public staging and production origins, the application
issues a short-lived course-authorized WebSocket ticket for the isolated WASI Python
worker; its compute fuel limit does not count time waiting for input. Interactive
editors can prepare one shared idle terminal per page before Run. The worker limits
idle warm sessions, expires them after 60 seconds, and falls back to a fresh session
when preparation is unavailable. Code is sent to the runtime when Run is pressed;
draft synchronization can send edits to the application before Run. Other environments
retain the pinned, self-hosted Pyodide 314.0.7 runtime and its existing hard deadline.
The initial implementation supports standard-library Python programs and
stdin/stdout tests, not notebooks, external packages or graphical output.

V4 Article parts additionally support:

```json
{"id":"example-1","kind":"code_example","language":"python","code":"print(1)","runnable":true}
```

```json
{"id":"exercise-1","kind":"coding_exercise","problem":{"problemId":"problem-id","version":1}}
```

A non-runnable example is display-only. Runnable examples preserve edits and open
in Playground with code, stdin and an article return link. Exercises load only a
published public problem snapshot, permit repeated Submit, retain attempt history,
and mark results or feedback as stale when code changes. Publishing an Article
rejects unavailable, wrong-course or unpublished coding problem references.
Other Markdown code blocks and existing V4 part kinds retain their behavior.
Authoring contract schema delivery derives the new kinds from the same V4 Zod contract.
An optional `captionMarkdown` explains what to try in a typed example. Add
`translations.en.captionMarkdown` in the same part through the existing Product
revision. The web and Expo readers show the selected caption above the code.
The standalone Python playgrounds explain how to supply input to the terminal.

Course access remains enforced. The Playground follows the existing course gate;
examples in a free chapter run in the browser and keep drafts on the device. Full Playground access,
server-synced drafts, published problems and graded exercises require enrolled or
staff access. Drafts are user/course scoped, save locally, sync with optimistic
revisions and preserve local changes if another device wins a write. A stored
local draft is compared with its original server revision; replacing a newer
remote draft requires the explicit Ganti draft tersimpan action. A session
switch resets the draft owner. Browser storage may be disabled; execution still
works. No course content is seeded by this implementation.

## Execution and grading

Browser Run creates an iframe with `sandbox="allow-scripts"`, no same-origin
permission, a dedicated CSP and a disposable module Worker. The frame preloads
only fixed public Python runtime assets without credentials, then transfers their
bytes to the Worker. Loader modules use data URLs under the existing CSP. It
cannot read application cookies or storage. The parent terminates the Worker on timeout or Stop. The
opaque-origin Worker uses a data URL because Chromium rejects module Workers
created from blob URLs in this sandbox. Source is fetched from a fixed public
application asset; learner code is passed as data after runtime initialization. Where Document Isolation Policy is supported, interactive stdin uses shared memory and a private control channel, and child Worker constructors are disabled before learner code runs. Other browsers retain the existing JavaScript Promise Integration path and the same hard deadline.

Submit executes the canonical public and private tests on the server using
Playwright and a new browser context plus disposable Worker per case. No Python
executes inside Node. The page preloads fixed local Pyodide assets through request
interception, then transfers their bytes and blob module URLs into the Worker.
Both Run and Submit resolve runtime fetches from these pinned bytes and reject
other origins, filenames and methods. External requests and WebSockets remain
denied by the existing CSP and interception policy. This avoids relying on
remote CDP to intercept Worker imports. WASM and stdlib remain real Pyodide assets.
Contexts have no app sessions, browser permissions, downloads or service workers. Output is bounded;
learner Python errors show user-code frames rather than interpreter internals.
An outage or cancellation is ungradable, not an incorrect answer.

`CODING_BROWSER_PROVIDER` selects the Submit provider independently of V4 authoring
verification. Production defaults to Cloudflare Browser Run using existing
`CF_ACCOUNT_ID` and `CF_API_TOKEN`; development defaults to Chromium with its
kernel sandbox enabled. The staging Cloud Run candidate selects `fly` with
`FLY_BROWSER_URL` and `FLY_BROWSER_SECRET`. Fly and Steel share the V4 session
adapters. Explicit `steel` requires the server-only `STEEL_API_KEY`.
`local` is rejected in production. Remote providers acquire a session through
REST and explicitly release it before accepting a grade.
A release failure makes the submission ungradable. Real Steel Python grading has
passed against the local application with synthetic SQLite accounts. Browser Run
also passes through the actual authenticated local Playground in Steel, plus a
public opaque-iframe runtime harness. This does not attest a deployed provider
connection or production data. The service fails closed if its environment is
unavailable. Synthetic runtime
tests can inject a local Playwright browser without changing the service launch
policy. Browser platform memory/process limits remain external; this code does
not claim a per-program hard memory quota.

Problems are limited to 20 test cases and 25 seconds of configured execution
budget. Requests have a 45-second grading deadline. Heavy package workflows are
outside this implementation. AI and browser-supplied results never determine
scores. Public feedback excludes private inputs, expected outputs and executions.

## Problems, drafts and submissions

Staff authoring API: POST `/api/coding/problems` with `{problem, status}`. The
problem uses `codingProblemPrivateSchema`: stable problem ID/version/course ID,
language, title, prompt, objectives, starter code, public tests, runtime limits,
reference solution/explanation, private tests and optional misconception entries.
Publishing runs the reference solution through all tests first. Canonical
corrections use a new version. The optional `translations.en` object supports
`title`, `prompt`, and `learningObjectives`. When supplied, the objective list
has the same length and order as the original. Use `null` for each objective
that should fall back to Indonesian. Omitting a field also uses its Indonesian
text. Keep code, math and link destinations intact.

Staff can add or replace English on an existing draft or published version
through `PATCH /api/coding/problems` with
`{courseId, problem: {problemId, version}, translations}`. Send
`translations: null` to clear the overlay. The route verifies the staff
session, course assignment and exact problem version, then saves the overlay
and audit entry in one transaction. Article references, existing submissions,
examples and grades retain their identities. This staff endpoint has no MCP tool.

- GET `/api/coding/problems?courseId=...` returns published public snapshots.
- GET `/api/coding/problems/[id]?courseId=...&version=...` returns the exact public snapshot. Both problem reads accept optional `locale=en` and keep the public response shape.
- GET/PUT `/api/coding/drafts`: owner-scoped draft with optimistic revision.
- GET `/api/coding/submissions`: owner-only history for a problem/version.
- POST `/api/coding/submissions`: course ID, surface locator and submission DTO.

Article surface locators contain article ID/version and part ID. The server
resolves the published Article block, checks the exact problem reference and
course, then reserves an attempt. Live locators contain session ID/question
index; a signed service request checks room membership and current question.
Identity, ordinal, policies, deadline and evaluation authority never come from
the learner DTO.

`coding_problems`, `coding_drafts` and `coding_attempts` use the existing Drizzle
and PostgreSQL stack. Atomic reservation enforces unique request identity,
payload equality on replay, server deadlines, attempt limits and one in-flight
job per surface. Leases recover abandoned work. Completion compares the lease,
problem/version and status; an expired worker cannot overwrite recovered work.
Infrastructure failures can be retried without spending an attempt limit.
Cancellation races in-flight CDP setup explicitly; a context close alone may leave
a remote setup command pending. Each context is closed once and provider release
still precedes grade acceptance.

## Zyra coaching

The existing `/api/zyra/chat` accepts a validated coding context descriptor.
`askTutorRagAction` resolves private canonical context and learner-owned history
server-side, then uses the existing provider, allowance, pedagogy, sanitization
and assessment policy pipeline. Source context bypasses shared caches. Reference
answers do not enter the learner's question text or public source DTOs.

Playground context contains code, supplied stdin and a browser-reported execution,
explicitly unverified. Before Run, execution is null. Exercise consultation also
receives a current Run result before Submit, labelled as browser practice. Changing
code or stdin marks that result stale and excludes it from the current AI context. Exercise context contains the problem, objectives, current code,
matching server evaluation and up to three previous attempts from that surface.
Full assistance includes the reference solution/explanation; hints mode withholds
them and invokes the existing active-assessment Socratic policy and protected
answer redaction. Disabled assistance is rejected server-side. Private test
execution data is excluded in every mode.

Owner-scoped recent conversation is included in coding turns. Hints withhold
prior AI answers as well as the canonical solution. Short helper requests retain
the current server-resolved coding evidence rather than falling back to general
course retrieval. The coding response format is supplied through the existing
provider schema contract; full application validation still checks the output.
Coding explanations use the shared UI SDK response renderer for prose and
validated structured UI, including flowcharts. Syntax and indentation inside
code blocks survive answer cleanup. Current questions and code take priority
over older conversation topics.

### Inline web interaction

Status: `OPEN / IN PROGRESS`, awaiting staging rollout and live verification.

Article, exercise and Playground help use one compact inline conversation built
with the shared UI SDK. `Tanya Zyra` opens and focuses the local composer without
sending a question or spending quota. Selection presets send their stated request
directly. Article threads sit after their source blocks; Playground help stays
with the active editor. Replies grow in the page's reading flow. Closing a thread
stops the current request and retains its messages for reopening under the same
anchor. Selecting another block opens that block's own thread.

There is no Tutor/Python selector. The client chooses an existing help intent
with deterministic rules using the explicit request and active host context.
Only an explicit request to write or change code can request generation through
an active Playground bridge. Presets keep their stated help intent. Article and
exercise helpers retain the server's assistance and answer-release policy.

A generation request captures the Playground context, editor and revision before
sending. One complete final Python block becomes a code proposal. The learner
must choose `Terapkan kode` before it can replace editor content. The bridge still
checks the active editor against the original snapshot. If code has changed,
that click leaves it intact, shows a warning, captures the current revision and
offers `Ganti kode terbaru`. The next explicit click checks that fresh snapshot
again; another edit requires another review instead of a forced overwrite.
Prose and explanatory snippets remain readable without changing code. All AI
Markdown, including structured UI Markdown and streamed Python fences, renders
under a static code boundary. It cannot load or save the surrounding Article's
example draft. Authored Article examples retain their own editable drafts.
Retry retains the original intent, context and apply snapshot. History never
claims a pending proposal was applied.

Each inline Article, exercise or Playground conversation supplies a stable UUID.
The server derives a separate owned session from the account, course and UUID,
then saves the accepted turn with a history receipt. Interrupted or pending
requests reuse their request identity to recover the saved response after
checking the request and current context. A confirmed failure offers an explicit
fresh-request retry. Unavailable results and uncertain outcomes show their own
status without an automatic resend or an endless same-request retry. Each path
keeps the conversation in its owned session. Changed course or
assessment context requires a new question. Changing the account, Article
revision, exercise or Playground draft clears the local conversation and aborts
its active request.

The inline host uses a text composer and the shared rich response renderer.
Enter sends, Shift+Enter inserts a line, and composition does not send. Main Zyra
elsewhere retains image upload/paste, the math palette and live math editing:
explicitly delimited math renders inline and exposes its source on selection,
while prose, currency, code spans and incomplete formulas stay text. Its session
counts use persisted messages for the same user and course, retaining empty
sessions and refreshing after saves. Native clients keep their existing composer
and excerpt handoff; this inline change applies to web.

This interaction revision reuses `/api/zyra/chat`, existing coding intents and
owned conversation receipts. It adds no MCP tool, scope, consent, capability,
authoring schema or environment binding. The operations coverage catalog keeps
learner interaction outside administrative MCP. Authoring playbooks and packaged
skills still use the existing learning UI contract; no package version change is
needed for this web interaction revision.

Helper actions cover hints, decomposition, error explanation, review and
flowcharts. Zyra is instructed to separate observations from hypotheses, support
suspected misconceptions with evidence, ask diagnostic questions and propose
small next steps. Error coaching asks the learner to predict a result, make one
small change and try Run again, with brief encouragement tied to that attempt.
Learner explanations should refine the diagnosis; a suspected misconception is
not a claim about the learner's ability or motivation. Current code and execution
take precedence over older conversation, including an earlier successful Run.
The coaching instructions are shared by the structured pedagogy path and coding
legacy fallback. It must identify a flowchart as a solution plan or student-code
logic. Existing typed visual generation and flowchart rendering are reused.
Flowchart nodes carry an optional `kind`: `start`, `end`, `input`, `output`,
`process`, or `decision`. Zyra must provide it for new diagrams. The renderer
uses ellipses for start/end, parallelograms for input/output, rectangles for
processes, and diamonds for decisions. Labeled branches and loop-back paths
attach to the symbol boundaries using the existing ELK layout engine. Older
saved diagrams without kinds use conservative label inference, then process as
the fallback. The concept-map renderer retains its existing boxes. Legacy
Markdown serialization preserves explicit kinds and branch labels.
Vertical default layout, fit/zoom controls and removal of layout diagnostics make
those diagrams readable inside narrow Article surfaces. AI failure does not
block Python execution or deterministic grading. Model compliance is not a
substitute for access checks or deterministic evaluation.

## Live Quiz

Choice questions can display fenced code through the shared Markdown renderer.
Tutor setup can select a published Python problem in place of template questions;
the UI default is five minutes, unlimited retries, hints-only Zyra and best score.
The create API also accepts explicit per-question duration, attempt, assistance
and best/latest score policies through `codingQuestions`.

The existing room protocol carries optional public `coding` metadata. The Worker
adds authenticated coding-state, coding-reserve and coding-result operations.
Clients cannot submit leaderboard scores or answer a Python question through the
choice-message path. Accepted grading reservations prevent early reveal/end;
completion/replay updates one learner result. Reveal awards 1000 times the passed
case fraction, without a speed bonus. Callbacks retain numeric coding correctness
in learning events and coding score in the saved result snapshot. Legacy choice
sessions retain their scoring and callbacks.

Expo Student uses the same room connection, coding problem, attempt history,
and grade endpoints. It waits for the current room state, verifies the active
participant and problem through Next, and keeps unconfirmed attempts in the
existing account and session-scoped SQLite store. An explicit retry resends the
same request ID and frozen code/input. Hints and full review use the same Zyra
exercise policy. The general Zyra launcher is unavailable in the live route.
Practice uses the existing interactive terminal and only displays public examples.
Programs that wait for stdin EOF can be graded through Submit, which supplies a
finite test input to the trusted evaluator.

Deploy the Next app and realtime Worker together after applying the local-tested
migration to the explicitly selected environment. A preexisting deployed Worker
will reject the new service operations until updated. No deployment or remote
migration was performed as part of local implementation.

## Verification boundaries

Local checks cover contract tests, PostgreSQL/PGlite attempt persistence, Python runtime fixtures, room state transitions, and Article/Diktat schema regressions. Synthetic fixture responses are not proof of live AI, production grading, or remote database success.

Playground editors measure their available viewport height, allowing long code to grow beyond 400 px while reserving 64 px for quick actions and bottom spacing. Embedded Article editors retain their existing cap. Web Python help, presets and code selection stay in the inline conversation. Presets preserve their coding intent and do not generate or apply replacement code; error explanation requires a current failed execution. Main Zyra's image paste handler consumes a paste once before CodeMirror handles it. That image path belongs to the main composer. Terminal input uses a native caret without a focus ring.
