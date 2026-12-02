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

## Remaining examples and verification boundaries

| Surface | Source finding |
| --- | --- |
| Admin | The Idea Bundle V2 panel still uses Indonesian ZIP validation feedback. The course dashboard now chooses catalog toasts for create and update failures. Exercise invalid slugs, categories and price windows to assess whether field-specific recovery makes it to both locales. [Idea Bundle panel](../../components/admin/idea-bundle-v2-panel.tsx) and [course dashboard](../../components/admin/courses-dashboard.tsx). |
| Student | The Article reader's unavailable-visual status and the kinematics, statics and thermodynamics invalid-specification fallbacks still use Indonesian literals. Exercise absent and malformed visuals in both locales. [Reader renderer](../../components/course/article-parts.tsx), [kinematics](../../components/course/assessment-ui-sdk/kinematics-sim-viewer.tsx), [statics](../../components/course/assessment-ui-sdk/statics-sim-viewer.tsx) and [thermodynamics](../../components/course/assessment-ui-sdk/thermo-sim-viewer.tsx). |
| Tutor | The course switcher's trigger label and accessible name are Indonesian. Verify focus and the selected-course name when exercising the switcher. [Tutor course switcher](../../components/tutor/tutor-course-switcher.tsx). |
| Shared web | Review consent, sign-in, dialogs, dropdowns, forms and provider-free errors with actual interactions. For example, an invariant Beta badge still bypasses the catalog and should be assessed as display copy for the supported languages. [Shared badge](../../components/ui/badge.tsx). |
| Expo | Discussion mentions and reporting still have Indonesian search, placeholder and accessible labels. The sheet export action and its failure also contain Indonesian copy. Include those controls alongside selector, retry, account-switch, offline and system permission states. [Mentions](../../apps/mobile-native/features/academic/tutor/discussion-mentions.tsx), [reporting](../../apps/mobile-native/features/academic/tutor/discussion-message-actions.tsx) and [spreadsheet export](../../apps/mobile-native/features/academic/spreadsheet-export.tsx). |
| Desktop and Capacitor | Recovery shells initially exposed a one-language library-title fallback. Their revised assignment selects the fallback by language. Verify the initial HTML, preference precedence and pre-authentication/offline behavior in both packages. Review platform alerts, captions and OS permission copy separately. [Desktop shell](../../apps/desktop/dist/index.html) and [Capacitor shell](../../apps/mobile/www/index.html). |
| Server output | Formative-check routes return Indonesian failure prose and are reused by native reading. Inspect each surface's consumption before translating an output. Recipient-specific delivery, retries and authored message wrappers require integration checks with fake transports. [Evaluation route](../../app/api/materials/formative-check/evaluate/route.ts), [reveal route](../../app/api/materials/formative-check/reveal/route.ts) and [native adapter](../../app/api/native/student/reading/learning/route.ts). |
| Public and auth | This scan has few direct literals in public surfaces and none in auth source at the covered sinks. Verify public locale URLs against saved preference, localized metadata for published translated articles, form failures, and sign-in redirects with real route state. [Locale routing](../../lib/public-locale-routes.ts). |

## Authored translations

The December data model supports optional English presentation on existing identities. Product Bundle and study overlays use `translations.en` for the editable prose on the relevant record or node. Assessment records use `titleEn` and a question `english` overlay for prompt, ordered option text and explanation. Public publishing adds translations to blog articles, forms and important links. Idea, learning section and relation records also have translations. Omitted fields fall back to the source text. Preserve assessment scoring, supervision, archive provenance, option IDs and form submission identity when exercising the reader and authoring paths. [Bundle contract](../bundle/product-bundle-translations.md), [study presentation](../../lib/study/presentation.ts), [assessment projection](../../lib/asesmen/english.ts), [form translations](../../lib/forms/translations.ts) and [blog presentation](../../lib/blog/translations.ts).

Uploaded and historical source evidence, user submissions, stored conversations, past deliveries and external media retain their recorded content. The audit does not measure editorial completion, translated PDF artifacts, populated live records, mixed-language offline behavior or runtime localization parity.

The scanner, its CI selection and the inventory operate on local source. Product authoring routes and schemas require separate MCP compatibility evidence for tools, scopes, consent, discovery, bundled skills and older clients.
