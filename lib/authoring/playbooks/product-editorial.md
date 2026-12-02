# Zyx editorial guide for Artikel V5 and Diktat V4

## 1. Structured Article Architecture (`productType: "article"`)

New Articles use `article.v5` inside `product-bundle.v5`, with structured `sections`, empty top-level `blocks`, and ordered `parts` in every section block. Include `diktat.v4` and flashcards when requested. A Diktat V4 or flashcard bundle without an Article uses `product-bundle.v4`. The standalone solution-collection profile has its own V5 bundle and review.

This guide describes the canonical artifact. For the advertised typed initial draft, use `productDraftInput`: set `schemaVersion: "article.v5"` explicitly on the Article and omit the server-managed envelope, scope, revision versions, hashes, order indexes and Markdown projections. Optional mechanical IDs can be omitted unless another authored element references them. The server builds and validates the canonical fields below; this does not waive their content or reference rules.

### 1.1 Section Hierarchy (`sections`)

- Each primary subtopic section uses `kind: "topic"` and binds `learningSectionId` to a published `bagian_pembelajaran` ID in the locked chapter.
- Optional intro/outro/synthesis sections use the allowed section `kind` values in the validator contract.
- `orderIndex` must be contiguous (`0, 1, 2, ...`).
- Every section must include `id`, `kind`, `title`, `slug`, `orderIndex`, `learningObjective`, `ideaIds` (non-empty), `sourceRefs` (non-empty), `pedagogy`, and `blocks`.

### 1.2 Section `pedagogy` Object

Every section with instructional content requires a complete `pedagogy` object:
1. **`objectives`:** Array of `{ id, description, explanationBlockIds, formativeCheckBlockIds }`.
   - Every objective must reference at least one explanation block in `explanationBlockIds` and at least one formative check block (`retrieval_prompt` or `retrieval_close`) in `formativeCheckBlockIds` within that section.
2. **`prerequisites`:** Array of `{ id, type: "section" | "idea" | "external", label, supportBlockIds }`.
   - `label` must be human-readable Indonesian prose (never a raw database ID).
3. **`symbols`:** Array of `{ symbol, meaning, condition, introductionBlockId }`.
   - Every mathematical or domain symbol introduced in the section must be listed with its meaning, validity condition, and the `introductionBlockId` where it is first defined.
4. **`timeEstimate`:** `{ readingMinutes, examplesMinutes, practiceMinutes }` with realistic positive integers.
5. **`visualRequirement`:**
   - Either `{ status: "required", visualIds: ["vis-..."] }` referencing valid entries in `article.visuals`, or `{ status: "not_required", reason: "..." }` with a substantive pedagogical justification.

### 1.3 Ordered Article parts

Read the complete `articleParts` schema from `productBundle.schemaDocuments`. Every part has a stable id. Use:

- `markdown` with markdown for narrative, motivation and transitions.
- `math_unit` with meaningMarkdown and exactly one of latex or relations. Define symbols in symbolDefinitions and resolve symbolRefs within the unit. Explain domain, units and conditions near the relation. For derivations/comparisons use separate relations with their own meanings and conditions; cases require conditionLatex on every relation.
- `visual_ref` with visualId pointing to the Article registry. Place it beside the concept it explains; focusRefs must resolve to Article elements.
- `worked_example` with title, problemMarkdown, ordered steps and verificationMarkdown. Each step has id, operationMarkdown, reasonMarkdown, sourceElementRefs and leaf parts. Reference previously available elements, not future steps.

Keep formativeCheckPayload on learning-check blocks. It contains the answer and self-study explanation, with a matching typed evaluator where applicable. Structured Articles use worked_example parts rather than the legacy workedExamplePayload representation.

### 1.4 Guided investigation and voice

Include at least one `guided_investigation` with exactly four ordered parts. Use a `markdown` prediction naming the control or phenomenon, a `visual_ref`, a distinct `markdown` interpretation that also works without the image, and a `worked_example` with source-linked reasoning and an independent verification.

Write in a natural Indonesian peer-tutor voice with `kamu` and `kita`. Start from concrete intuition and introduce the formal term or formula after the student has something to connect it to. Develop one idea in 2 to 4 sentences, about 25 to 65 words. Split at a new reasoning step. Name the slider, direction or value, and precise result to watch. Example: “Coba tambah jumlah irisan dari 4 ke 16. Bandingkan dua angka volume, lalu buka 2D untuk melihat irisan yang makin tipis.” Remove stiff textbook transitions, filler, and every em dash and en dash.

### 1.5 Stored Article revisions

Preserve the stored schema for routine edits. V3 uses its legacy payload and V4 uses its ordered parts. To upgrade an eligible chapter, use `upgrade_article_v5` and add the complete investigation in one revision patch, with paired Diktat changes when needed. Follow the exact-revision, lineage and atomic release steps in `product/workflow`.

## 2. Typed Visuals (`article.visuals`)

Never embed executable JavaScript, raw HTML, raw `<svg>`, `<iframe>`, or remote URLs in Article metadata or Markdown. Use supported visual specs in `article.visuals`; the reviewed `interactive_document` source is a separate asset described below:

Prefer `kind: "learning_ui"` when the shared quiz/solution UI can explain the concept. Required fields are `id`, `label`, `description`, `learningObjective`, `ui` and `staticFallback`. The `ui` value uses version 1 blocks: progressive `steps`, `collapsible`, `formula_card`, `callout`, `markdown`, `graph`, `scene_3d` and supported `interactive_visual` models. The renderer uses UI SDK controls and the same mathematical and simulation views as quizzes and explanations. Read `typedVisuals.visualAuthoring.learningUi` and the pinned visual schema for exact model fields; arbitrary records, code and copied HTML are invalid. A graph must carry the complete bounded CanvasSpec.

Use as many focused visuals as needed to teach each nontrivial concept, mechanism, spatial relation and parameter effect. Map each to the objective, reasoning step, learner action, expected observation, formative check and source anchor. Place each `visual_ref` beside the explanation it supports.

Default to `scene_3d` and author a meaningful built-in 3D/2D toggle on every scene when the pinned schema supports it. Wrap `{ type: "scene_3d", id, title, spec }` in `learning_ui.ui.blocks`. Require `spec.summary`, `defaultView: "3d"`, and an explicit `view2d` with title, caption and `plane: "profile"` for revolution or heat transfer, or `xy`, `xz`, `yz` for the meaningful projection. Keep the two views linked to the same state. Bind sliders and live readouts to volume, momentum, kinetic energy, heat rate, geometric dimensions or another measured learning quantity. Start animation paused. Check field support and exact bounds from the connected schema. Use `visual-teknik` for ready-to-adapt STEM examples.

Use a directly planar visual when depth adds no insight. Use a `graph` for a number line or changing scalar relationship, `geometry_2d` for planar constructions, `interactive_scene` for parameterized planar motion or state, and supported flowcharts and tables for abstract structure or comparison. Record why a nonvisual representation suffices where applicable.

Diktat uses the same registry, with `staticMarkdown` and the derived default-state snapshot. Print expands all reasoning steps, draws supported geometry and includes model data; chart data and flowchart links become tables. Supply a useful text or table `staticFallback`. Keep each visual focused enough to fit the final A4 budget. This adds no browser verification requirement: use logic checks for edits and generate the canonical PDF only when final content is ready. Review assumptions, units, motion and initial-state correspondence in the model itself.

1. **`kind: "epsilon_delta_graph"`:**
   - Fields: `id`, `kind`, `label`, `description`, `bounds: { xMin, xMax, yMin, yMax }` (`xMin < xMax`, `yMin < yMax`), `limitPoint` (strictly inside `xMin..xMax`), `limitValue` (strictly inside `yMin..yMax`), `defaultEpsilon` (`> 0`, band inside `yMin..yMax`), `defaultDelta` (`> 0`, neighborhood inside `xMin..xMax`), `functionModel` (`constant`, `linear`, or `quadratic`), and `staticFallback` (`table` with `summary`, `headers`, `rows`, or `text` with `summary`, `content`).
2. **`kind: "learning_canvas"`:**
   - Use the current `CanvasSpec` schema for supported function/data plots, derivations, tables, flowcharts, concept maps, vector/free-body diagrams or chemistry reactions. Supply the exact type's bounds, labels and data; a required `staticFallback` accompanies `interactive: true`. Do not infer a vector-field capability from vector diagrams.
3. **`kind: "interactive_scene"`:**
   - Read `typedVisuals.visualAuthoring` and the checksum-pinned visual schema from `workflow.get_contract`. Use typed line, circle, rectangle, polygon and text primitives, bounded parameter expressions, actions and optional time playback. Place the spec in `article.visuals` and reference its id with an ordered `visual_ref`. Diktat renders initial-state geometry and requires `staticMarkdown` and a current derived or pinned snapshot.
   - Translate legacy HTML into supported data and state. Raw HTML, JavaScript and SVG markup are not imported. Use `visual-teknik` to guide scientific model and FBD decisions; the author must verify equations, assumptions, state, units and the final representation. No renderer validates physical meaning automatically.
4. **`kind: "interactive_document"`:** Use `typedVisuals.visualAuthoring.interactiveDocument`. Put only metadata in the Article and self-contained offline HTML plus its declared initial-state PNG in the archive. Async admission checks the pinned assets. Review the authored science, logic, rights and declared static correspondence. Logic verification does not execute arbitrary HTML or establish observed browser behavior. Optional runtime inspection must be reported separately and is not a V4 publication gate. Format limits do not establish provider transport capacity.
   - For a runnable local pair preparation command and output fields, see `scripts/authoring/package-interactive-document.ts`. Obtain the live contract and supply your own reviewed metadata and Article; validate the complete Product separately.

## 3. Diktat Editorial Standard (`productType: "diktat"`)

### Required authoring decisions and evidence

- Article is the student's only primary reading for the chapter. It must teach every objective without requiring the Source Pack, Ideas, Diktat, or flashcards. Source Pack and Ideas remain the provenance evidence, not alternative learner explanations.
- Author standalone Diktat and flashcards directly from verified source excerpts and published Ideas. When explicitly deriving a Diktat from an Article, trace each fact, condition and formula to learner-readable Article content.
- Keep objective and provenance mappings outside the ZIP, including Diktat-to-Article derivation when declared. Record block decisions as `REQUIRED`, `OPTIONAL`, or `NOT_APPLICABLE`, with a reason and source evidence. Do not add unsupported planning fields to the bundle schema.
- Worked examples are conditional: use one when a procedure, strategy choice, application, or verification needs a concrete case. Misconceptions and limits are conditional: include them when a predictable error, domain restriction, ambiguity, or source conflict changes understanding or correctness. Do not manufacture examples, traps, applications, or visuals to fill a template, page count, or word target.
- When an optional block is omitted, update all explanation, formative-check, support, and visual references to avoid dangling IDs. Keep Diktat examples and misconceptions relevant to the selected Ideas.

### Formula and explanation sequence

- Put each core relation in display math on its own delimiter lines. Introduce its symbols and explain its meaning, domain, assumptions, and validity conditions immediately before or after it. Use math_unit meaningMarkdown and conditionsMarkdown for local explanation; keep adjacent narrative parts only when the reading sequence stays clear.
- Explain one relation before introducing the next independent relation. Keep derivation steps together with their reasons. Use short formula lists only for intentional comparisons whose labels and conditions are locally clear.
- Reviewers must flag formulas hidden only in prose, raw unrendered LaTeX, undefined symbols, missing conditions, and paragraphs mixing several mathematical decisions. Use only fields and semantic tokens supported by the active contract, never raw HTML, CSS, executable expressions, SVG, or remote embeds.
- Typeset mathematical symbols and expressions in prose, control labels, diagram nodes, legends and table cells with supported math delimiters. Formula-only fields contain bare LaTeX. Do not substitute Unicode or ASCII approximations for mathematical typesetting. Keep ordinary prose outside math delimiters.
- Write scientific quantities with a coefficient and power of ten, such as `$1.7\times10^{-5}$`, instead of learner-visible `1.7e-5`. Use supported `\pu{}` for units and `\ce{}` for chemical formulas or reactions. Preserve significant figures from the source and check authored subscripts, superscripts, signs and unit dimensions. Verify rendered notation during reader QA.
- Report prose words per topic, formula block count, mixed formula block count, and typed visual count. Mixed formula/prose is descriptive, not a failure; inspect whether each relation has a readable local explanation. Metrics never justify filler.

### Representation decisions and verification

- Before drafting, record outside the ZIP: objective, relationship to understand, prerequisite, chosen representation, reason, learner action, expected observation, formative check, and source anchors. Choose prose, annotated mathematics, a static visual, or an interaction according to what the learner must understand.
- Use a purposeful interaction for each supported relationship that benefits from exploration. State what becomes clearer when the learner changes a parameter and test the expected observation independently.
- For epsilon-delta, distinguish the input neighborhood around $c$ from output tolerance around $L$. Explain the bands $c \pm \delta$ and $L \pm \varepsilon$, show successful and failing choices, and keep $L$ consistent with the function and approach point unless deliberately teaching a false limit claim.
- Verify the supported function model analytically over the declared domain and parameter range. Test nonlinear cases, domain boundaries, and strict inequalities; sampling illustrates behavior but does not prove the epsilon-delta implication. Scale delta with epsilon only when justified by a valid model-specific bound.
- Review the exact final content, model ranges, default and boundary states, references and calculations. Ask an independent reviewer to exercise the actual learner reader at 380 px and 1536 px on the final checksum. Record visual ID, revision, viewport, state, expected and observed result, and evidence location outside the bundle. Unperformed runtime checks remain `NOT_TESTED`. Repeat impacted checks after a revision. Keep this editorial evidence separate from the API logic receipt, semantic review, and PDF receipt.

### Review sheet and PDF evidence

- Diktat is a selective exam-review sheet, not an Article copy. Keep the complete Idea coverage and truth conditions, formulas/definitions, necessary symbols, method decisions, risky traps, and recall cues. Remove repeated introductions, long analogies, full derivations, and long examples already taught in the Article.
- Keep body font fixed at 10.5 pt and disable auto-shrink. A chapter Diktat permits 1 to 4 pages with no minimum-filling target. For UTS/UAS, aim for 10 to 12 pages with a maximum of 15. Do not shrink text, drop formulas, or remove important conditions to meet the page budget; revise content selection or report a scope/layout conflict.
- Generate final V4 Diktat artifacts through explicit `purpose: "pdf"`; ordinary `purpose: "logic"` performs no rendering. Canonical PDF readiness requires exact bytes, current lineage and the applicable A4 page profile. On staging after the Fly cutover, the live PDF execution contract reports the Fly provider when configured; verify the active environment, plan and job result. Reuse unchanged authenticated artifacts; regenerate changed targets when the final PDF is needed. Reader QA and any captures are editorial evidence outside the MCP publication gates. Do not label an unrendered or stale PDF as current.
- Use `PASS`, `FAIL`, `NOT_APPLICABLE`, and `NOT_TESTED` for author checks, with item, evidence location, and reason. Human, student, browser, platform, and tagged-PDF checks remain `NOT_TESTED` until actually performed. Do not equate MCP validation, author preflight, admin review, PDF verification, or publication readiness.

### Visual and semantic presentation checks

- Record a reason for any `NOT_APPLICABLE` item. For each 3D visual, inspect both views, shared slider/time state, orientation, reset, and labels. Check supported controls with keyboard and touch, light and dark themes, reduced motion, math, and what the reader can learn from the static fallback.
- Use academic icons and only supported semantic tokens such as remember, avoid, caution, definition, or formula. Never use Sparkles, AI-glow icons, emoji, or color alone to carry meaning. Verify labels, contrast, light/dark/print presentation, and keyboard behavior where actually tested.
- Graphs need accessible descriptions, meaningful bounds, axes/units where relevant, labels, and static text/table fallback. Before/after curves use dashed original and solid result. Interactive controls need ID, label, min/max/step/default and a supported binding; use static visuals when interaction adds no learning insight.
- Admin preview and learner rendering use the same section/block visual references. Check both surfaces before claiming runtime parity.

Author Diktat V4 units with Idea IDs and ordered printable parts. For every retained visual, pair `staticFallback` and `staticMarkdown` with the modeled default parameter values, initial time if animated, readouts with units, and the same lesson in a compact text or table. Include a comparison state if the relationship depends on change. Preserve `sourceElementRefs` for explicit Article lineage. Inspect the canonical PDF for clipping, legibility and the applicable page budget. Derive `contentMarkdown` from units.
