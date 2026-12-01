# Native archive reasoning canary (staging design, disabled)

This is a **presentation experiment**, not a released Product V5 import or an account feature. Nothing in the application calls the canary yet. There are no migrations or production flags. Existing UAS archives remain full-course-only and their original renderer is unchanged.

## Why no live switch

The archive page checks full course access and an authenticated user before reading the questions. In contrast, a published solution collection checks the article/chapter capability, which may grant free-chapter access. A live tryout can also allow a direct-review route without being an archive. Neither a URL, an exam title, a previous native publication, nor a question-bank answer authorizes a solution collection. A single arbitrary chapter is not the scope of a multichapter examination.

## What the canary exercises

The synthetic contract fixture uses the very same checked V5 steps, reasoning, math/visual parts, and references as the official collection item. The candidate does not declare a false standalone product or a learner release. A receipt (trusted server data, not writable question JSON) binds the exact native source snapshot, ordering, item identity, and the exact parsed item digest. The five reviews must all be affirmative for this **native full-course-only** presentation. The output contains only additional strategy, steps, verification, misconceptions and typed visuals. It must not replace the original prompt, figures, source references, attachments, scoring, or answer key. No write or completion action is defined.

## Activation blockers and staging smoke

1. Provision one owned staging-only archive fixture with reviewed rights, never an active exam or production dump. Record its native course, exam, question, order, native digest and candidate digest. Supply staging test accounts for a full-course student and a signed-in non-entitled or free-chapter-only student; check signed-out as well.
2. Store authorization in a separately controlled server-side receipt store; do not accept a receipt from an exam/tool payload, URL, request header or learner session. Bind access to one exact verified course and archive. Until this exists the only valid behavior is the original renderer. Add a server-only wrapper and derive runtime identity from trusted deployment configuration when wiring; never accept the environment or full-access boolean from a client.
3. In the **already entitled archive-only branch**, show optional typed reasoning adjacent to (not instead of) the current question. Hide the toggle when there is no validated receipt. Pass only the projected learning fields to the authorized server response. Do not add a shared query or route which active exam-taking/anonymous renderers may call. Never reuse the independently released collection URL for private assessments.
4. Inspect the actual native review at mobile and desktop widths, keyboard and screen-reader navigation; inspect prompt/figures, rendered math, and controls/fallbacks. Confirm named native figures stay behind existing delivery. Reject remote/inline figure copies and separately author subject-specific typed figures only with documented rights. Review part and fallback correctness, not just schema validation.
5. Test no disclosure for unauthenticated, free-chapter-only, wrong-course, revoked entitlement, active attempt and review-disabled cases, including HTML/flight/native API responses. For edited content, question order, marks, receipt revocation or any digest mismatch fall back to the original discussion, with no effect on attempts, links, scores, schedules or analytics. Run an exam-grade regression before enabling even this one fixture.

Run: `bun test tests/contracts/archive-v5-presentation.test.ts tests/contracts/solution-collection.test.ts`. This PR does not clear the rights of an existing question or publish any content.
