# Zyx Academy Product Features and Workflows

This catalog documents the active user-facing and operational capabilities of Zyx Academy across Student, Tutor, Admin, Public, Native App, and MCP surfaces.

## 1. Authentication, Profiles, and Account Switching

### Sign-in methods

- Register with Google. After signing in, open **Preferences → General** and select **Set up password sign-in** to create a username and password on the existing account. Setup requires a verified email and sign-in within the past 10 minutes.
- The public Sign in link opens the web sign-in page with both methods. Usernames are case-insensitive. Preferences lets users change a password with the current password. Google remains available if the password is forgotten.

### Account Switching
- **Saved sessions**: The sidebar account menu keeps up to 5 signed-in Zyx accounts so users can switch sessions without re-authenticating with Google.
- **Native Google account chooser**: On Android builds with `ZyxGoogleAuth`, adding an account opens the Credential Manager chooser; older APKs, iOS, Desktop, and Web use the native system browser flow with session `login_hint`.
- **Session cleanup**: Switching or signing out clears account-scoped TanStack Query caches, private offline reader storage, guarded coding drafts, and active Zyra language overrides.
- **Role redirect**: Signed-in users visiting marketing entry pages redirect directly to their role dashboard on the canonical public origin.

### Profiles and Bilingual Preferences
- **Staff and Student profiles**: Authenticated staff have basic profile access; gamification and Pet Studio are student-only.
- **Editor tabs**: Academic, Privacy, and Appearance tabs save independently; academic drafts survive tab switches and failed saves.
- **Profile completeness**: Inline completeness indicator and mobile-friendly inline dialog actions.
- **Bilingual UI (`id` / `en`)**: Full Indonesian and English interface across student, tutor, admin, and public routes, including bilingual Admin (`/admin/docs`) and Tutor (`/tutor/docs`) documentation hubs.
- **Notification preferences and quiet hours**: Granular activity and email notification categories with atomic saves, confirmation links, signed 30-day one-click unsubscribe tokens, per-account quiet-hour push digests, native push isolation, and signed-in device session revocation. See [notifications.md](notifications.md) and [notifications-quiet-hours.md](notifications-quiet-hours.md).
- **Bilingual first-use tours**: Interactive Indonesian and English onboarding tours for students and tutors.

## 2. Student Learning Experience

### Separated Mobile and Desktop Navigation
- Dedicated desktop and mobile LMS shells (`features/`) with responsive sticky horizontal tabs (horizontally scrollable strip with edge fades and scroll arrows on mobile, `More` / `Lebih` overflow popover on desktop), history-backed overlay dismissal, and global `cmdk` search.
- Mobile surfaces include pull-to-refresh, navbar refresh actions, tab icons, meaningful haptics, and OS share/file integration in the Capacitor app. Pull-to-refresh works in Capacitor at tablet widths as well as phone widths, with a page indicator when the mobile navbar is hidden.
- Supported Capacitor Android launchers and Tauri Windows can add a shortcut from the course overview. Each icon contains a compact course code over the Zyx watermark. Shortcuts open the app’s own channel and use its normal sign-in and course access rules.
- On Windows Tauri, share links using Windows Share or fall back to the browser or clipboard. The Zyra and discussion composers can capture an image from a supported webcam, without recording audio, and fall back to picking an image when the camera is unavailable.
- Windows background notifications are off by default. In the desktop app control, enable the setting to hide Zyx in the Windows notification area when closing its window. The running app can still check its notification inbox; choosing Quit actually stops it. This does not add automatic startup, closed-process push, or persistent local reminders.

### Courses, Articles, Diktats, and Videos
- **Web course documents**: Admin and Student tabs show numbered chapters in course order, followed by UTS, UAS, remedial exams and unassigned documents. Documents linked to multiple chapters appear under the earliest linked chapter.
- **Structured Articles (V4 default)**: Ordered scientific sections, catalogue-based headings, chapter numbering, decoded canonical product URLs, compact formula rows with KaTeX macros, and subsection navigation.
- **Embedded Learning Visuals**: Always-on typed `zyx-visual` Markdown embeds (interactive function plots, 2D geometry, reading-first graphs with optional parameter controls and explicit interaction activation) plus sandboxed `interactive_document` widgets that preserve state while scrolling and pause offscreen playback.
- **Shared learning UI**: Article and Diktat `learning_ui` visuals use the quiz and solution UI SDK renderer for steps, disclosures, formula cards, callouts, graphs, bounded 3D and supported simulations. Authors keep the existing `visual_ref` placement and provide a meaningful text or table fallback.
- **Inline Article Zyra (web)**: `Tanya Zyra` opens and focuses a compact composer after the selected source block without sending a request. Selection presets send directly. Replies stay in the reading flow, and each source block retains its own thread when closed. The shared UI SDK renders controls and structured answers. See the [inline web contract](coding-foundation.md#inline-web-interaction), pending staging rollout. The Expo reader keeps its existing excerpt-to-composer flow.
- **3D scenes**: The shared scene viewer opens in 3D by default. Switch to an orthographic plane or a dedicated revolution or temperature profile while keeping parameter, slice, playback and camera state. Diktat PDFs use the same scene model and print its initial view and calculated values. See the [scene authoring reference](assessment-ui-scene-3d.md).
- **Diktat**: Authored 1 to 4 page printable scientific PDFs with inline viewer and authorized download. Canonical export expands all learning UI steps and disclosures and prints supported model states plus the authored fallback; the A4 page budget remains enforced.
- **Standalone Solution Collections (V5)**: Reviewed problem-and-solution collections under `/courses/[id]/solutions/[collectionId]`.
- **Videos**: Course video playlists powered by Vidstack player, streaming via short-lived presigned storage URLs for optimized playback and proxy efficiency.
- **Offline reader**: Android and desktop open the normal app automatically after the startup probe succeeds. Offline recovery opens to saved Article/Diktat readings, with course lists, video links, achievement definitions and storage under library management. Sync checks versions and access in the background. Readers stay open when connectivity returns. The library and reader show a single muted Offline label when disconnected. Online Article and Diktat readings can be saved automatically from the second distinct visit. The offline library manages explicit downloads and pins. Saved packages include required images and local math assets, with per-account limits and pinned downloads. Admins control schedules, access limits and targeted refresh at `/admin/ops/offline`. The [offline data contract](operations/offline-data-sync.md) defines version checks, missed-event recovery and the physical limit of revoking access on an offline device. These changes ship in the native installer; a web merge alone does not update an installed app.

English mode uses authored translations of course and chapter metadata and published Articles, web Diktats, solution collections and flashcards. Omitted text falls back to Indonesian. Admins can add English to existing records in the document and flashcard workspaces and course settings or chapter editor. Structured product revisions follow the [bundle translation workflow](bundle/product-bundle-translations.md). Previous reading links resolve to the current released edition when the revision chain and course access both match.

English mode uses the separately verified English PDF for structured Diktats when available. Legacy and uploaded PDFs retain their published bytes.

### Flashcards, Mastery, and Study Paths
- **SM-2 Flashcards**: Idea-linked spaced-repetition flashcards with flip, grade (1 to 4), due queues, and mastery-based suppression.
- **Chapter Mastery & Study Path**: Per-Idea mastery tracking, concept explorer (`/courses/[id]/concept/[slug]`), chapter-level mastery browsing, topic feedback, and adaptive study paths.
- **Weekly Reflections**: Student reflection journal (`/profile/reflections`) with optional reminder emails (`FEATURE_REFLECTION_EMAIL`).

### Python Learning and Playground
- Editable Python blocks in Student Articles and a Playground (`/courses/[id]/playground`). The Expo reader can attach a selected Article or Diktat excerpt to the existing Zyra composer. The Expo Playground saves multiline program input with the learner draft, sends it when the protected terminal starts, and accepts more lines while the program runs.
- Web Playground code selection and coaching use the same compact inline UI SDK conversation as Articles. One composer chooses the existing help intent from the explicit request and active coding context, without a Tutor/Python selector. Each request captures the code, input and matching execution result. Generated code remains a proposal until `Terapkan kode`; exercise help retains the server's assistance and answer-release rules. This revised web flow is pending staging rollout and does not replace the native Zyra composer.
- Browser Pyodide execution, staging WASI terminal support, explicit Submit grading, guarded code insertion from Zyra, and beginner-friendly Python coaching. See [coding-foundation.md](coding-foundation.md).

## 3. Assessments, Quizzes, Tryouts, and Live Classroom

### Quizzes and Tryouts
- **English assessment text**: Authors can add an English title to a quiz or tryout and translate question prompts, option labels, and explanations on the existing records. Admins can translate historical references without modifying the source text or answer key. Learner web and mobile assessment views display English when available and use Indonesian for missing fields. New attempts retain the language fields in their question snapshots. Existing snapshots remain usable with their stored text.
- **Automatic Zyra review (web)**: After submission the owner opens the exact attempt. A visual breakdown uses already-released item results, links to relevant questions, and presents a local next step immediately. Written responses and attachments remain under tutor assessment; before quiz discussion release only the receipt appears. The optional generated teaching strategy uses a reusable language-only prompt. No student, question, answer, score, or attachment data is sent for this card. The existing full quiz diagnosis remains separately release-gated.

- **Reservation and timing**: Quiz attempts reserve canonical items at start. Untimed quizzes (`timeLimitSeconds: null`) omit countdown timers and expiry effects.
- **Timeout and late submission invariant**: POST `/api/quiz/attempts/[id]` accepts timeout and late submissions and caps the recorded duration at `timeLimitSeconds` when configured, preventing zombie attempts. Drafts are preserved on failed submission and cleared only after server acknowledgement.
- **Answer safety**: Active attempts withhold answer keys and explanations. Completed quiz attempts release them according to the template's discussion policy.
- **Structured quiz prompts**: New quiz attempts save block and JSON render visuals in the question snapshot. Snapshot creation and active reads remove nested answer and grading fields from visual data. The web player shows the saved question stem unless the visible structured Markdown already contains it. English prompt translations replace the canonical prompt UI, and older attempts with no saved prompt UI render their saved Markdown.
- **Provenance and grading**: Canonical Idea-linked questions record per-Idea mastery evidence; legacy unprovenanced snapshots remain gradeable without attributing Idea evidence. Essays support manual tutor grading.
- **Tryouts**: Multi-chapter timed exams with recovery for interrupted submissions and detailed post-submission summaries.
- **Taking an assessment**: An active quiz or tryout keeps the question controls and timer available without showing the student sidebar, bottom navigation, or helper overlays. Navigating to a result or leaving the attempt restores the normal layout. This does not lock operating-system or browser tabs.
- **Reading a worked solution**: Question and step navigation stays above the changing content. Only the content transitions; the navigation retains its position and respects reduced-motion settings.
- **Tryout essay attachments**: An essay can opt in to PDF, PNG, JPEG, or WebP answers through the modular assessment MCP question configuration, using `acceptsFile: true`. Omission preserves the current value. The checkbox is for tryout essays, not quiz items.

### Live Classroom (`FEATURE_LIVE`)
- Real-time quiz sessions powered by `workers/realtime` with durable live answers. Students join at `/courses/[id]/live`. Tutors host at `/tutor/[courseId]/live` on the web and `/courses/[id]/live/host` in Expo.
- The signed Live Classroom connection carries the participant's interface language. Each participant receives the corresponding question text with Indonesian fallback, using the same option positions, deadline and grading. Existing connections and stored questions without language data use Indonesian.

### Tutorial PKA (`FEATURE_PKA`)
- Free multi-stage PKA simulation campaign (`/courses/tutorial-pka`), registration, schedules, announcements, and progress reports.
- Completed stages show the score and pass status. The quiz template's discussion policy determines when solutions appear.

## 4. Zyra AI Tutor and Operations

### Student Tutoring Experience
- **Docked Zyra launcher (web)**: Open Zyra from the desktop course sidebar, mobile course bar, or mobile reader header in Student and Demo. The launcher is hidden during active assessments and in course discussions.
- **Conversational tutoring**: Live SSE streaming with response progress indicators, article-style KaTeX math rendering, proactive grounded visual exploration, and safe retry handling when generation fails.
- **Shared response UI (web)**: Zyra and Ops AI use UI SDK controls and the shared assessment renderer for prose and validated structured responses. Optional UI specs supplement existing text and canvas messages; unsupported UI falls back to the readable answer. Legacy history remains readable.
- **Contextual follow-ups**: Policy-validated subtle follow-up quick actions and automatic Zyra AI session titles.
- **Multimodal input (`FEATURE_ZYRA_IMAGE_INPUT_V1`)**: Private authenticated learner image uploads with sanitizer validation and persistent thumbnails.
- **Language override**: Temporary per-conversation language switching (in-memory, up to 32 sessions) without mutating account locale.

### Zyra Operations
- **Model configuration (`/admin/ops/models`)**: Dynamic Cloudflare AI Gateway model discovery, 12-hour KV catalog cache, release/creation date sorting, 3-sample median latency probes (12-hour scheduled + manual refresh), global and per-feature model selection, and 5-minute alias cooldown after 3 consecutive failures.
- **AI analytics (`/admin/ops/analytics`)**: Deduplicated usage, latency, error bucket, and allowance telemetry with Asia/Jakarta day boundaries and zero prompt/PII retention.
- **Admin Ops AI Copilot**: Grounded in `admin_ops_knowledge` Vectorize namespace and curated docs; generates 30-minute expiring action proposals requiring explicit admin confirmation before any mutation. Its internal `render_response_ui` tool supplies validated response layouts to the web client without granting an operation or bypassing proposal approval.

## 5. Discussions, Schedules, Groups, and Gamification

### Bilingual Scoped Discussions
- Course and general discussion channels (`/discussions`, `/courses/[id]/discussions`, `/tutor/discussions`, `/admin/discussions`) with full-text search (GIN indexes), mention handles, emoji status, compact composer with square image thumbnail strips, and `@Zyra` AI dispatch with hardened cooldowns. See [discussions.md](discussions.md).

### Schedules, Bookings, and Google Calendar Sync
- **Role calendars**: Route-owned Student (`/calendar`, `/dashboard/schedule`), Course, Tutor (`/tutor/schedule`), and Admin (`/admin/schedules`) calendars with on-demand week loading, tutor availability configuration, configurable tutorial email reminders, and filtered slot booking.
- **Google Calendar sync**: Personal offline OAuth calendar sync and shared Zyx host primary calendar sync via daily queue dispatch and manual toolbar sync controls.
- **Study Groups & Tokens**: Transactional enrollment token redemption (`Zyx-XXXXXXXX-{capacity}-{courseIds.length}`) forming study groups (`/dashboard/groups`) with shared rosters and booking quotas.

### Student Leaderboard and Social Identity
- **Combined Leaderboard (`/leaderboard`)**: URL-addressable `Rank` (participation XP: week/month/all-time/following) and `Academic` (course-scoped academic ranking) tabs. `/leaderboard/academic` redirects to `?tab=academic`.
- **Achievements & Rewards (`/achievements`)**: Overview, Badges (6 families x 5 tiers), Missions, and Rewards (animated frames, chat skins, Pet Studio items).
- **Pet Studio (`/pet`)**: 4 3D GLB companions (cat free; tiger, rhino, crocodile purchasable with LP) with unique actions and 15 fitted LP suits.
- **Social Identity**: `StudentProfileDialog` and people search (250 ms debounce, 2 to 80 chars, max 10 results) with member visibility, follow/unfollow, block, and report controls. See [gamification.md](gamification.md).

## 6. Tutor and Admin Workflows

### Tutor Surface (`/tutor`)
- Course overview, read-only material list (with Admin authoring override), video management, quiz authoring and attempt review, tryout management, essay grading (`/tutor/[courseId]/grading`), participant roster, live classroom hosting, schedule/slot management, discussions, and bilingual Tutor Docs (`/tutor/docs`).

### Admin Surface (`/admin`)
- **Hybrid domain-grouped sidebar**: Home, Academic & Content (Courses, Materials, Bundles, Schedules, Tutorial PKA, Discussions), Evaluation (Question Bank, Quizzes, Quiz Insights, Distractors, Generation Jobs, Leaderboard), Tools & Communications (Form Studio, Meet, Media Library, Blog, Short Links, Important Links, Pricing & Discounts, Notifications), Users & Access (Users, Groups, Tokens), and System & Ops (Ops Monitor, Models, Analytics, API Keys, Feature Flags, Feature Usage, Web Analytics, Tutor Activity, Admin Docs).
- **Form Studio (`/admin/forms`)**: Revamped Google Forms style builder with less-cards layout, per-question or per-section publication, upload size labels, submission confirmation, and Google Sheets export with attachment URLs.
- **Authored translations**: Admins can add English to an existing blog article, Form Studio form, curated public link, or PKA announcement on web and Expo. Missing English fields use the original text. Localized form labels keep the stored response keys and values. PKA board text follows the learner locale. New push, inbox, and email deliveries use the recipient locale.
- **Pricing & Discounts (`/admin/pricing`)**: Admin-managed platform and tutorial discount schedules backed by singleton `pricing_settings`.
- **Course Access Categories**: Admin-managed free/paid course access categories and scheduled free access windows.
- **Expo course intake**: Admin Documents accepts one or several PDFs for an active course with a compatible PDF catalog. Admins choose how to handle checksum matches and link each PDF to course chapters.
- **Admin course navigation**: Direct course destinations are grouped in the sidebar under Prepare (chapters, documents, videos), Write (material review, flashcards), Assess (quizzes, tryouts, questions, quiz insights), and Monitor (results, leaderboard), below the course overview item. Settings and global shortcuts stay in the sidebar footer, and a student preview link sits beside the course switcher. Mobile course navigation is a single horizontally scrollable tab strip with edge fades and scroll arrows (desktop keeps the `More` popover for overflow), and course pages render only a sr-only title with no in-page section strip. Documents uses one toolbar row with the category tabs, an admin only All, Sources, or Products view select, and the upload button. Course review uses one toolbar row with a kind select showing needs review counts, plus search, chapter, and status controls. The course home (Ringkasan) shows stats, the needs review queue, and chapter completeness. Course review (`/admin/courses/[slug]/review`) is bundle-free: it lists direct Ideas, Articles, Diktats, Flashcard sets, and Solution Collections for the course by chapter, defaults to content needing review, and opens each entity in a reading view with publish, draft, and withdraw actions. Unpublished legacy bundle drafts for the course can be migrated into editable drafts from the same page. Old bundle detail URLs redirect to the migrated entity when it resolves, otherwise to the review list.

### Authoring and Admin MCP (`/api/mcp/authoring`)
- Streamable HTTP MCP endpoint supporting OAuth PKCE with 4 default scopes plus explicit publication and admin consent grants.
- Full canonical workflow: Source Pack ingestion -> direct entity authoring (Idea, Article, Diktat, Flashcard, Solution) -> admin course review -> publication. Legacy bundle V3/V4/V5 drafts migrate into direct entities instead of publishing as bundles.
- V4 verification defaults to browser-free logic checks and independent semantic review. Explicit final Diktat PDF generation uses a separate plan and reuses unchanged artifacts. Article-only V4 needs no PDF; screenshots, page captures and visual inspection are optional and cannot block publication. V2/V3 and V5 retain their own contracts.
- Live visual contracts, playbooks and authoring skill source 0.5.9 guide `learning_ui` creation, source fidelity and print fallbacks. Quizzes keep `promptUi`/`explanationUi`; flashcards and V5 keep their product schemas. The server loads an immutable skill pin; publishing the mirror package and updating installed hosts are separate release steps.
- Admin MCP tools for blog, forms, media, schedules, groups, tokens, notifications, and operation receipt recovery. See [operations/admin-mcp.md](operations/admin-mcp.md) and [operations/agent-first-content.md](operations/agent-first-content.md).
- MCP and Ops AI token creation preserve custom tutorial session counts, including 0, 5 and 10, and token capacities from 1 to 1000. Custom totals require an explicit number; an omitted weekly quota follows that total. Zero sessions still allow the configured course access. This server change is pending staging rollout; other operational gaps are tracked in the [coverage audit](audit/admin-operations-coverage-2026-11-29.md).

## 7. Public Marketing and Interactive Demo

- Marketing routes (`/`, `/about`, `/plans`, `/blog`, `/testimonial`, `/tautan`, `/privacy`, `/terms`, `/f/[slug]`, `/meet/[slug]`).
- Plan subject labels and the prepared WhatsApp message use the selected language. Both languages use the same subject selections, price calculation, and eligibility.
- **Interactive Public Demo (`/demo`)**: Reuses the exact student shell, course catalog, dashboard, articles, read-only diktats, flashcards, quizzes, tryout, calendar, groups, achievements, leaderboard, and scripted Zyra with first-chapter Free policy and browser-persistent fictional state. See [operations/public-demo-seeding.md](operations/public-demo-seeding.md).

### Opening the installed Android app from the browser
- On production, Chrome on Android can replace the marketing download action with **Open app** and show an icon in the signed-in shells when it verifies the stable Zyx Capacitor package. Staging keeps the download action and does not display a browser control for opening the nightly app. This does not change OS-level App Links.
- Browsers without a verified signal, including browsers visiting from Windows with the current unpackaged Tauri installer, retain the existing download or web flow. No scheme probing or automatic app launch takes place.
