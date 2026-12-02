# Indonesian and English localization source audit

**Status** Open. Source checks cover added literal copy and the existing catalog contracts. Role, state, device, edited-content and staging verification remain open.

The October [bilingual plan](../../plans/bilingual-web-app.md) recorded 307 route and state entries, with 8 passed, 2 partial and 297 untested for that release candidate. Those results belong to their recorded runtime and data. The current [source inventory](../../plans/bilingual-inventory.json) includes the December content expansion and identifies the comparison with October.

## Reproduce the audit

```sh
bun run i18n:check
bun test tests/i18n
bun scripts/check-i18n-coverage.ts --report
bun scripts/check-i18n-coverage.ts --json
bun scripts/check-i18n-coverage.ts --json 16d3019f006c9c86c82dca9f0d164572a6518421
```

`i18n:check` validates paired catalogs and static key references, then fails when a presentation sink gains a literal beyond the checked-in [baseline](../../plans/bilingual-copy-baseline.json). Each allowance is scoped to the file, sink, normalized text and occurrence count. Line shifts preserve its identity. A repeated literal, a new literal and a copy moved into a new file are independently detectable. A baseline candidate can be generated with `bun scripts/check-i18n-coverage.ts --baseline-candidate [git-ref]`. Shrink allowances as findings are fixed. Review any baseline additions with the corresponding source.

The scanner examines application JSX text and display props, including buttons, select children and local fixed options, placeholders, tooltips, ARIA and native accessible names. It follows local constants at those sinks and records client validation, directly displayed state, alerts, toasts, metadata, system delivery payloads and the desktop/Capacitor shell's DOM labels. API and server-action prose, general library validation messages and pre-script HTML markup appear in the review queue. Prove that those outputs render to a user before changing them. Some native fallback markup is immediately replaced when the shell resolves its language.

The scan targets presentation sites. Runtime authored fields, option IDs, routes, roles, test fixtures, generated bundles and logging stay outside that boundary. Dynamic or cross-file data flow, editorial quality, date and number formatting, external-provider prompts, and OS-native copy need separate verification. A zero count in an area records the result for recognized source sinks.

## Source snapshots

The base is the shared branch starting commit `16d3019f0`. The worktree sample was captured at 12:32 UTC while implementation was in progress. Re-run the report for the current checkout.

| Source area | Files in sample | Base copy candidates | Sample copy candidates | Sample review-only |
| --- | ---: | ---: | ---: | ---: |
| Public web | 27 | 36 | 3 | 0 |
| Auth web | 10 | 0 | 0 | 0 |
| Student web | 244 | 568 | 194 | 87 |
| Tutor web | 62 | 6 | 6 | 82 |
| Admin web | 254 | 494 | 127 | 130 |
| Shared web | 465 | 241 | 120 | 23 |
| Expo | 732 | 2,490 | 276 | 0 |
| Desktop | 3 | 1 | 0 | 15 |
| Capacitor | 3 | 1 | 0 | 13 |
| Native shared | 94 | 0 | 0 | 0 |
| API handlers | 225 | 0 | 0 | 717 |
| Server and logic | 1,308 | 0 | 0 | 169 |
| Total | 3,427 | 3,837 | 726 | 1,236 |

The sample identified 44 accessibility candidates, 127 button candidates, 37 selector candidates, and 39 alert, toast or displayed state candidates.

The checked-in baseline retained 722 matches from the starting source that still existed in the sample. The other four sample findings were introduced in the worktree and fail the gate. The focused locale and scanner suite passed 15 tests. A separate CLI mutation test added a select option, accessible name and button label to a temporary fixture. The scanner reported those three literals and exited 1.

The current route tree contains 476 source modules. The inventory includes 146 pages, 226 handlers, 22 layouts, 78 loading modules and 4 other state modules.

Route counts measure filesystem modules, including page, layout, loading and handler files for a single URL. They also include internal or alias routes and say nothing about which data makes a branch reachable. The old and new route inventories share 276 exact source paths. The 31 historical paths absent from the current list include moved routes such as Admin course-scoped Products. The 200 current paths absent from the historical list include 77 additional loading modules, native/server handlers, and routes outside the original selection.

## Reviewed source findings

| Surface | Source disposition |
| --- | --- |
| Admin | ZIP intake, review and saved-artifact controls in the legacy Idea Bundle V2 panel now use paired messages. The standalone product catalog and pedagogic review form also use paired copy. These three components are reached by visual fixtures in the current route tree. Admin sidebar feedback and Ops AI trigger actions use the current locale on the application surface. [Idea Bundle panel](../../components/admin/idea-bundle-v2-panel.tsx), [catalog](../../components/admin/product-catalog-panel.tsx), [review form](../../components/admin/product-v4-review-form.tsx), [sidebar](../../components/admin-sidebar.tsx) and [Ops AI trigger](../../components/admin/ops-ai/ops-ai-trigger.tsx). |
| Student and Tutor | The unused legacy Student groups component was removed after checking its tracked callers. Follow actions, the Tutor course switcher and the Article reader's missing-visual status are localized in source. Invalid kinematics, statics and thermodynamics specifications use the visual catalog. The historical exam facsimile keeps its Indonesian sample text. [Follow controls](../../components/gamification/social-controls.tsx), [Tutor switcher](../../components/tutor/tutor-course-switcher.tsx), [reader renderer](../../components/course/article-parts.tsx) and [material viewer](../../components/course/material-viewer.tsx). |
| Forms | Form layout, published-form search and recovery, and question editing controls have paired application copy. Starter option, grid and Other labels remain canonical draft values. The English overlay supplies respondent-facing labels while retaining identifiers and submission values. [Forms builder](../../components/forms/admin-forms-builder.tsx), [question card](../../components/forms/question-card.tsx) and [form translations](../../lib/forms/translations.ts). |
| Expo | Internal session, audio, files, photo and reminder diagnostics use the native UI locale for controls and feedback. Discussion mentions, reporting and spreadsheet export already use locale-specific branches in current source. The Idea Bundle review title and flashcard set edit actions also use the native UI locale. [Session](../../apps/mobile-native/app/internal/session.tsx), [audio](../../apps/mobile-native/app/internal/audio.tsx), [files](../../apps/mobile-native/app/internal/files.tsx), [photo](../../apps/mobile-native/app/internal/photo.tsx), [reminders](../../apps/mobile-native/app/internal/reminders.tsx), [mentions](../../apps/mobile-native/features/academic/tutor/discussion-mentions.tsx), [reporting](../../apps/mobile-native/features/academic/tutor/discussion-message-actions.tsx) and [spreadsheet export](../../apps/mobile-native/features/academic/spreadsheet-export.tsx). |
| Public and shared web | Marketing flashcard examples, the practice prompt and the example course notes title have English copy. The remaining flaggable literals include brands, common terms such as Beta, unit symbols, formulas and fixed examples. Existing bilingual branches can produce hits for each language. [Marketing flashcards](../../components/landing/landing-demo-flashcards.tsx), [practice prompt](../../components/landing/landing-learning-loop.tsx) and [shared badge](../../components/ui/badge.tsx). |

## Remaining verification boundaries

- Exercise Admin validation for invalid slugs, categories and price windows. Check field-specific recovery, the language switch with an open review or form draft, and the focus and selected-course name in course switchers. [Course dashboard](../../components/admin/courses-dashboard.tsx) and [forms builder](../../components/forms/admin-forms-builder.tsx).
- Exercise missing and malformed reader visuals in each locale. Verify native selector, retry, account-switch, offline and system permission states on devices, including audio interruption, photo recovery and notification permissions. [Reader renderer](../../components/course/article-parts.tsx) and [native reminders](../../apps/mobile-native/app/internal/reminders.tsx).
- Desktop and Capacitor shell source selects a library fallback by locale. Initial HTML, preference precedence, pre-authentication recovery, platform alerts and permissions still need evidence from the packaged apps. [Desktop shell](../../apps/desktop/dist/index.html) and [Capacitor shell](../../apps/mobile/www/index.html).
- Some API and server-action responses still contain Indonesian error prose. Check consumer behavior before counting each response as visible UI. Verify recipient-specific delivery, retries and authored message wrappers with controlled transports.
- Verify consent, sign-in redirects, published public locale URLs and metadata, form errors, and interactions with account and cookie locale preferences. [Locale routing](../../lib/public-locale-routes.ts).

The residual presentation changes use the existing Admin review, forms, Ops AI and native session entry points. The operation catalog, request values, scopes, consent, discovery, playbooks, packaged skills, host prompts and environment bindings keep their existing contracts. This record describes repository source.

Published Article checks localize API errors and built-in grading feedback. Web resolves its application locale and Expo uses the active language sent by the Student transport. Expo displays localized API errors and renders the authored choices from the published reader projection. Evaluate and reveal stay within the signed learner and course access boundary recorded in the operation catalog. Admin question list headings and historical question numbers already use paired messages, so their obsolete scan allowances were removed. Device and staging verification remain open. [Evaluate](../../app/api/materials/formative-check/evaluate/route.ts), [reveal](../../app/api/materials/formative-check/reveal/route.ts), [Expo reader](../../apps/mobile-native/features/student/courses/ReadingStudy.tsx) and [Admin historical questions](../../app/(admin)/admin/(eval)/questions/historical-questions-client.tsx).

## Authored translations

The December data model supports optional English presentation on existing identities. Product Bundle and study overlays use `translations.en` for the editable prose on the relevant record or node. Assessment records use `titleEn` and a question `english` overlay for prompt, ordered option text and explanation. Public publishing adds translations to blog articles, forms and important links. Idea, learning section and relation records also have translations. Omitted fields fall back to the source text. Preserve assessment scoring, supervision, archive provenance, option IDs and form submission identity when exercising the reader and authoring paths. [Bundle contract](../bundle/product-bundle-translations.md), [study presentation](../../lib/study/presentation.ts), [assessment projection](../../lib/asesmen/english.ts), [form translations](../../lib/forms/translations.ts) and [blog presentation](../../lib/blog/translations.ts).

Uploaded and historical source evidence, user submissions, stored conversations, past deliveries and external media retain their recorded content. The audit does not measure editorial completion, translated PDF artifacts, populated live records, mixed-language offline behavior or runtime localization parity.

The scanner, its CI selection and the inventory operate on local source. Product authoring routes and schemas require separate MCP compatibility evidence for tools, scopes, consent, discovery, bundled skills and older clients.
