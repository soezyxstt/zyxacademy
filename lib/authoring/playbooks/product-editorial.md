# Zyx editorial guide for Artikel V5 and Diktat V4

## Complete chapter draft

1. Resolve the chapter in the catalog. If it lacks a valid Source Pack, follow `source/workflow` to validate and register one. If its Ideas and learning sections are missing, follow `idea/workflow` to draft, review and publish them first. Use the current admitted source/excerpt IDs, published Idea IDs and published topic learning section IDs from the same chapter.
2. Bootstrap the Product stage with `workflow.get_playbook` for protocol compatibility. Use `workflow.get_contract` to check the server's `productBundle` capabilities and checksum-pinned schemas before authoring. Submit this shape as the `draft` in `authoring.create_product_draft` when `productBundle.initialDraft` advertises it. Replace the sample IDs with scoped IDs. Keep the authored IDs used by cross-references. Write in both languages for fields that expose an overlay, and refer to the control as displayed when the visual schema uses one label.

```json
{
  "products": [
    {
      "productType": "article", "schemaVersion": "article.v5", "id": "article-gradien",
      "title": "Perubahan pada garis lurus", "translations": {"en": {"title": "How a straight line changes"}}, "ideaIds": ["idea-gradien"],
      "sourceRefs": [{"sourceId": "sumber-garis", "excerptIds": ["kutipan-gradien"]}],
      "visuals": [{
        "id": "visual_gradien", "kind": "interactive_scene", "label": "Perubahan keluaran",
        "description": "Ruas mendatar dan ruas tegak menunjukkan perubahan pada kedua sumbu.",
        "translations": {"en": {"label": "Vertical change", "description": "The horizontal and vertical segments show the change along each axis."}},
        "viewBox": {"x": 0, "y": 0, "width": 120, "height": 100},
        "parameters": [{"id": "dx", "label": "Langkah mendatar", "min": 1, "max": 3, "step": 1, "initial": 1, "control": "range", "translations": {"en": {"label": "Horizontal step"}}}],
        "shapes": [
          {"type": "line", "x1": 20, "y1": 80, "x2": 50, "y2": 20},
          {"type": "line", "x1": 20, "y1": 80, "x2": "20+10*dx", "y2": 80, "color": "muted"},
          {"type": "line", "x1": "20+10*dx", "y1": 80, "x2": "20+10*dx", "y2": "80-20*dx", "color": "primary"},
          {"type": "circle", "cx": "20+10*dx", "cy": "80-20*dx", "r": 3, "fill": true}
        ],
        "outputs": [{"label": "Kenaikan keluaran", "value": "2*dx", "translations": {"en": {"label": "Rise"}}}],
        "staticFallback": {"type": "text", "summary": "Kenaikan keluaran dua kali langkah mendatar.", "content": "Satu langkah mendatar memberi kenaikan 2. Dua langkah memberi kenaikan 4.", "translations": {"en": {"summary": "The rise is twice the horizontal step.", "content": "A horizontal step of 1 gives a rise of 2. A step of 2 gives a rise of 4."}}}
      }],
      "sections": [
        {
          "id": "pembuka", "kind": "overview", "title": "Dua langkah pada garis",
          "learningObjective": "Mengenali perubahan mendatar dan tegak.", "translations": {"en": {"title": "Two steps along a line", "learningObjective": "Recognize horizontal and vertical change."}}, "ideaIds": ["idea-gradien"],
          "blocks": [{"blockType": "problem_introduction", "parts": [{"kind": "markdown", "markdown": "Bayangkan kamu berjalan mengikuti garis menanjak. Seberapa tinggi kamu naik saat maju dua langkah mendatar?", "translations": {"en": {"markdown": "Imagine following a line uphill. How high do you climb after moving two steps horizontally?"}}}]}]
        },
        {
          "id": "topik-gradien", "kind": "topic", "learningSectionId": "ls-gradien",
          "title": "Gradien", "learningObjective": "Menentukan kenaikan keluaran dari gradien.", "translations": {"en": {"title": "Slope", "learningObjective": "Find the rise from the slope."}},
          "ideaIds": ["idea-gradien"],
          "pedagogy": {
            "objectives": [{"id": "tujuan-gradien", "description": "Hitung kenaikan keluaran.", "translations": {"en": {"description": "Calculate the rise."}}, "explanationBlockIds": ["jelas-gradien"], "formativeCheckBlockIds": ["cek-gradien"]}],
            "timeEstimate": {"readingMinutes": 1, "examplesMinutes": 1, "practiceMinutes": 1},
            "visualRequirement": {"status": "required", "visualIds": ["visual_gradien"]}
          },
          "blocks": [
            {"id": "jelas-gradien", "blockType": "explanation", "parts": [
              {"kind": "markdown", "markdown": "Untuk garis ini, satu langkah ke kanan membuat kita naik dua satuan. Perbandingan kenaikan dan langkah mendatar ini disebut gradien.", "translations": {"en": {"markdown": "On this line, one step to the right takes us up two units. The ratio of rise to horizontal change is the slope."}}},
              {"id": "rumus-gradien", "kind": "math_unit", "latex": "\\Delta y=m\\Delta x", "meaningMarkdown": "$m$ adalah gradien, $\\Delta x$ langkah mendatar, dan $\\Delta y$ perubahan keluaran.", "conditionsMarkdown": "Pakai saat kedua titik ada pada garis lurus yang sama dengan gradien tetap. Menentukan $m$ dari pembagian memerlukan $\\Delta x\\ne0$.", "translations": {"en": {"meaningMarkdown": "$m$ is the slope, $\\Delta x$ is the horizontal change, and $\\Delta y$ is the vertical change.", "conditionsMarkdown": "Use this when both points lie on the same straight line. To find $m$ by dividing, we need $\\Delta x\\ne0$."}}}
            ]},
            {"id": "selidik-gradien", "blockType": "guided_investigation", "parts": [
              {"id": "prediksi-gradien", "kind": "markdown", "markdown": "Kalau **Langkah mendatar** naik dari 1 ke 2, berapa kenaikan keluarannya? Coba tebak sebelum menggeser.", "translations": {"en": {"markdown": "If **Horizontal step** goes from 1 to 2, what rise do you expect? Predict it before you move the slider."}}},
              {"id": "lihat-gradien", "kind": "visual_ref", "visualId": "visual_gradien"},
              {"id": "makna-gradien", "kind": "markdown", "markdown": "Kenaikan berubah dari 2 ke 4. Kita bisa menjumlahkan kenaikan dua langkah: masing-masing memberi 2 satuan.", "translations": {"en": {"markdown": "The rise changes from 2 to 4. Add the rise from each step: two units per step."}}},
              {"id": "contoh-gradien", "kind": "worked_example", "title": "Periksa tiga langkah", "problemMarkdown": "Berapa kenaikan keluaran untuk tiga langkah mendatar saat gradiennya 2?",
                "steps": [{"id": "hitung-gradien", "operationMarkdown": "Kalikan 2 dengan 3.", "reasonMarkdown": "Tiap langkah mendatar menambah keluaran 2 satuan.", "translations": {"en": {"operationMarkdown": "Multiply 2 by 3.", "reasonMarkdown": "Every horizontal step adds 2 units of rise."}}, "sourceElementRefs": ["rumus-gradien"], "parts": [
                  {"kind": "math_unit", "latex": "\\Delta y=2\\times3=6", "meaningMarkdown": "Keluaran naik 6 satuan.", "conditionsMarkdown": "Gradiennya 2 sepanjang ketiga langkah.", "translations": {"en": {"meaningMarkdown": "The line rises by 6 units.", "conditionsMarkdown": "The slope is 2 across all three steps."}}}
                ]}], "verificationMarkdown": "Tambahkan kenaikan tiap langkah. $2+2+2$ juga menghasilkan 6.", "translations": {"en": {"title": "Check three steps", "problemMarkdown": "How much does the line rise over three horizontal steps if the slope is 2?", "verificationMarkdown": "Add the rise from each step. $2+2+2$ also gives 6."}}
              }
            ]},
            {"id": "cek-gradien", "blockType": "retrieval_prompt",
              "parts": [{"kind": "markdown", "markdown": "Garis bergradien 2. Berapa kenaikannya jika kamu maju empat satuan?", "translations": {"en": {"markdown": "A line has a slope of 2. How much does it rise when you move four units to the right?"}}}],
              "formativeCheckPayload": {"checkKind": "numeric_answer", "answer": "8", "explanation": "Empat langkah masing-masing menambah 2, jadi kenaikannya 8.", "translations": {"en": {"explanation": "Four steps add 2 units each, for a rise of 8."}}, "evaluation": {"mode": "numeric", "target": 8, "absoluteTolerance": 0}}
            }
          ]
        },
        {
          "id": "penutup", "kind": "summary", "title": "Ingat gradien tetap",
          "learningObjective": "Mengingat kapan aturan perkalian berlaku.", "translations": {"en": {"title": "Remember the constant slope", "learningObjective": "Recall when the multiplication rule applies."}}, "ideaIds": ["idea-gradien"],
          "blocks": [
            {"blockType": "summary", "parts": [{"kind": "markdown", "markdown": "Kalikan gradien dengan langkah mendatar selama gradien tetap dari titik awal sampai akhir.", "translations": {"en": {"markdown": "Multiply the slope by the horizontal change when the slope stays constant between the start and end points."}}}]},
            {"blockType": "retrieval_close", "parts": [{"kind": "markdown", "markdown": "Kalau gradiennya 3 dan langkah mendatarnya 2, berapa kenaikan keluarannya?", "translations": {"en": {"markdown": "If the slope is 3 and the horizontal change is 2, what is the rise?"}}}],
              "formativeCheckPayload": {"checkKind": "numeric_answer", "answer": "6", "explanation": "Dua langkah memberi 3 satuan per langkah.", "translations": {"en": {"explanation": "The line rises 3 units per step, and there are 2 steps."}}, "evaluation": {"mode": "numeric", "target": 6, "absoluteTolerance": 0}}
            }
          ]
        }
      ]
    },
    {
      "productType": "diktat", "id": "diktat-gradien", "title": "Review gradien", "translations": {"en": {"title": "Slope review"}},
      "ideaIds": ["idea-gradien"], "sourceRefs": [{"sourceId": "sumber-garis", "excerptIds": ["kutipan-gradien"]}],
      "sourceArticleId": "article-gradien",
      "units": [{"id": "unit-gradien", "ideaIds": ["idea-gradien"], "sourceElementRefs": ["rumus-gradien", "lihat-gradien", "contoh-gradien"],
        "parts": [
          {"kind": "math_unit", "latex": "\\Delta y=m\\Delta x", "meaningMarkdown": "Kalikan gradien $m$ dengan langkah mendatar $\\Delta x$ untuk mendapat perubahan keluaran $\\Delta y$.", "conditionsMarkdown": "Gradien tetap. Saat menghitung gradien dari pembagian, $\\Delta x\\ne0$.", "translations": {"en": {"meaningMarkdown": "Multiply the slope $m$ by the horizontal change $\\Delta x$ to find the vertical change $\\Delta y$.", "conditionsMarkdown": "The slope is constant. To find the slope by dividing, we need $\\Delta x\\ne0$."}}},
          {"kind": "visual_ref", "visualId": "visual_gradien", "staticMarkdown": "Ikuti ruas mendatar, lalu ruas tegak, dari titik awal.", "translations": {"en": {"staticMarkdown": "From the starting point, follow the horizontal segment and then the vertical segment."}}},
          {"kind": "math_unit", "latex": "\\Delta y=2\\times3=6", "meaningMarkdown": "Tiga langkah memberi kenaikan 6.", "conditionsMarkdown": "Gradiennya 2 sepanjang ketiga langkah.", "translations": {"en": {"meaningMarkdown": "Three steps give a rise of 6.", "conditionsMarkdown": "The slope is 2 across all three steps."}}}
        ]
      }]
    }
  ]
}
```

3. Each Idea belongs to exactly one topic. Bind `learningSectionId` on every `topic`. Omit it on `overview` and `summary` under the current validator. Close the final summary with `retrieval_close` and keep a separate retrieval check in each topic. Keep at least one genuine `explanation` block per topic. When converting an older explanation into `guided_investigation`, point `explanationBlockIds` to a surviving or newly authored `explanation` in the same section.
4. Cover each Article `math_unit`, including those inside worked examples. Diktat `sourceElementRefs` point to the exact learner-readable Article part IDs, with supporting visual pins from the Article registry. A reference to the worked example covers its nested formulas. Use typed `math_unit` in print with explicit `conditionsMarkdown`. Keep the caption complementary to the fallback.
5. Verify the staged revision with `purpose: "logic"`. Request `purpose: "pdf"` for the final Diktat and inspect the canonical A4 output. Allow 1 to 4 pages at 10.5 pt with auto-shrink disabled. Remove repeated visual titles, section headings and explanation before cutting substantive coverage. Keep formulas and their conditions. Review the exact revision and publish only when authorized.

## 1. Structured Article Architecture (`productType: "article"`)

New Articles use `article.v5` inside `product-bundle.v5`, with structured `sections`, empty top-level `blocks`, and ordered `parts` in every section block. Include `diktat.v4` and flashcards when requested. A Diktat V4 or flashcard bundle without an Article uses `product-bundle.v4`. The standalone solution-collection profile has its own V5 bundle and review.

This guide describes the canonical artifact. For the advertised typed initial draft, use `productDraftInput`: set `schemaVersion: "article.v5"` explicitly on the Article and omit the server-managed envelope, scope, revision versions, hashes, order indexes and Markdown projections. Optional mechanical IDs can be omitted unless another authored element references them. The server builds and validates the canonical fields below; this does not waive their content or reference rules.

### 1.1 Section Hierarchy (`sections`)

- Each primary subtopic section uses `kind: "topic"` and binds `learningSectionId` to a published `bagian_pembelajaran` ID in the locked chapter.
- Use `overview` for the opening and `summary` for the recap and final `retrieval_close`. The current validator only binds learning section IDs to topics.
- `orderIndex` must be contiguous (`0, 1, 2, ...`).
- Every canonical section includes `id`, `kind`, `title`, `slug`, `orderIndex`, `learningObjective`, nonempty `ideaIds` and `sourceRefs`, and `blocks`. Use `pedagogy` for sections with mapped instructional objectives.

### 1.2 Section `pedagogy` Object

For each section with mapped instructional objectives, use a complete `pedagogy` object:
1. **`objectives`:** Array of `{ id, description, explanationBlockIds, formativeCheckBlockIds }`.
   - Every objective points to one or more blocks of type `explanation` via `explanationBlockIds`, and to `retrieval_prompt` or `retrieval_close` via `formativeCheckBlockIds`, all in the same section. A `guided_investigation` cannot satisfy an explanation reference.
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

For `interactive_scene`, `geometry_2d` and plots in `scene_3d.view2d`, apply these label rules:

- Center short region labels such as **Di atas** and **Di bawah** at the interior centroid of the shaded polygon. For a triangle use `((x1+x2+x3)/3, (y1+y2+y3)/3)`. Recompute from the current vertices when they move. Keep the entire label box inside the shaded region, clear of axes, curves, diagonals and boundaries. Use a legend or caption when the centroid is outside a concave polygon, the text will not fit, or automatic placement cannot meet the rule.
- Keep the rendered boxes of the origin label `0` and tick labels such as `2` or `b` at least 12 `viewBox` units from the edge of the relevant axis stroke. Check both strokes near the origin. Set `textAnchor: "end"` on labels left of the y-axis where supported. If the schema has fixed alignment, account for the full text width in supported coordinates or use a caption for labels whose positions cannot be authored.
- Place parameter labels `b`, `a` and `x_0` next to their actual tick. Bind each moving label and tick to the same position along the axis and offset the label perpendicular to it. Keep labels concise and check min/default/max parameter states, combinations prone to collisions and the default print snapshot. Require zero overlap between labels and axes, curves or other labels in those checks.

Diktat uses the same registry, with `staticMarkdown` and the derived default-state snapshot. Print expands all reasoning steps, draws supported geometry and includes model data. Chart data and flowchart links become tables. Put default values and the teaching takeaway in the visual's `staticFallback`. Give the Diktat `staticMarkdown` a brief cue for reading the snapshot. Keep the two complementary and omit a repeated visual title or explanation. Use logic checks for edits and generate the canonical PDF when final content is ready. Review assumptions, units, motion and initial-state correspondence in the model itself.

1. **`kind: "epsilon_delta_graph"`:**
   - Fields: `id`, `kind`, `label`, `description`, `bounds: { xMin, xMax, yMin, yMax }` (`xMin < xMax`, `yMin < yMax`), `limitPoint` (strictly inside `xMin..xMax`), `limitValue` (strictly inside `yMin..yMax`), `defaultEpsilon` (`> 0`, band inside `yMin..yMax`), `defaultDelta` (`> 0`, neighborhood inside `xMin..xMax`), `functionModel` (`constant`, `linear`, or `quadratic`), and `staticFallback` (`table` with `summary`, `headers`, `rows`, or `text` with `summary`, `content`).
2. **`kind: "learning_canvas"`:**
   - Use the current `CanvasSpec` schema for supported function/data plots, derivations, tables, flowcharts, concept maps, vector/free-body diagrams or chemistry reactions. Supply the exact type's bounds, labels and data; a required `staticFallback` accompanies `interactive: true`. When a plot represents a time-dependent phenomenon or sweepable parameter (such as waves, kinematics, decay, or moving curves), declare a time/parameter variable with a matching control and `animation: { variableId, durationSeconds, loop }` so the visual card exposes time-based Play/Pause playback. Do not infer a vector-field capability from vector diagrams.
3. **`kind: "interactive_scene"`:**
   - Read `typedVisuals.visualAuthoring` and the checksum-pinned visual schema from `workflow.get_contract`. Use typed line, circle, rectangle, polygon and text primitives, bounded parameter expressions, actions and `time: { parameter, rate, loop }` for time-based Play/Pause playback whenever the model evolves over time or sweeps a continuous parameter. Place the spec in `article.visuals` and reference its id with an ordered `visual_ref`. Diktat renders initial-state geometry and requires `staticMarkdown` and a current derived or pinned snapshot.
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

- Write for the last few minutes before the exam. Use `markdown` parts for numbered topic headings (`## 01 ...`, `## 02 ...`) and short `###` subheadings. Use compact Markdown tables for comparisons, lookup rules, constants and method decisions. Put each key formula in a `math_unit` with `conditionsMarkdown` for its validity conditions, domain, units and sign conventions as applicable. Keep a one- or two-line **Pola soal.** / **Worked pattern.** and a concrete **Hati-hati** / **Watch out** check beside the formula or rule it guards.
- Give each `unit` one formula, rule, worked pattern or method decision with its local context. Aim for about 15% to 35% of A4 height per unit, commonly 2 to 4 units per page. Split a whole-chapter unit or a unit occupying 60% to 75% of a page so it can flow across pages in smaller units. Retain Idea coverage and source pins when splitting. Trim repeated introductions, long analogies and repeated derivations first.
- Open UTS/UAS Diktats with a topic map. Always end with a master method-selection table titled **Pilih metode dan cek hasil** / **Choose a method and check results** that maps each problem type to the main step and numbered topic. Follow it with a short checklist titled **Cek cepat jawaban** / **Quick answer check**.
- For UTS/UAS, aim for 30 to 45 units across 10 to 12 A4 pages, with about 83% to 90% of page height used and at most 20% bottom whitespace as editorial targets. Inspect every page for oversized units, gaps and clipping. Keep body font fixed at 10.5 pt with auto-shrink disabled. UTS/UAS has a hard cap of 15 pages. A chapter Diktat permits 1 to 4 pages with no minimum-filling target. Split or tighten units before cutting substantive coverage. Keep all essential formulas and their conditions.
- Generate final V4 Diktat artifacts through explicit `purpose: "pdf"`; ordinary `purpose: "logic"` performs no rendering. Canonical PDF readiness requires exact bytes, current lineage and the applicable A4 page profile. On staging after the Fly cutover, the live PDF execution contract reports the Fly provider when configured; verify the active environment, plan and job result. Reuse unchanged authenticated artifacts; regenerate changed targets when the final PDF is needed. Reader QA and any captures are editorial evidence outside the MCP publication gates. Do not label an unrendered or stale PDF as current.
- Use `PASS`, `FAIL`, `NOT_APPLICABLE`, and `NOT_TESTED` for author checks, with item, evidence location, and reason. Human, student, browser, platform, and tagged-PDF checks remain `NOT_TESTED` until actually performed. Do not equate MCP validation, author preflight, admin review, PDF verification, or publication readiness.

### Visual and semantic presentation checks

- Record a reason for any `NOT_APPLICABLE` item. For each 3D visual, inspect both views, shared slider/time state, orientation, reset, and labels. Check supported controls with keyboard and touch, light and dark themes, reduced motion, math, and what the reader can learn from the static fallback.
- Use academic icons and only supported semantic tokens such as remember, avoid, caution, definition, or formula. Never use Sparkles, AI-glow icons, emoji, or color alone to carry meaning. Verify labels, contrast, light/dark/print presentation, and keyboard behavior where actually tested.
- Graphs need accessible descriptions, meaningful bounds, axes/units where relevant, labels, and static text/table fallback. Before/after curves use dashed original and solid result. Interactive controls need ID, label, min/max/step/default and a supported binding; use static visuals when interaction adds no learning insight.
- Admin preview and learner rendering use the same section/block visual references. Check both surfaces before claiming runtime parity.

Author Diktat V4 units with Idea IDs and ordered printable parts. Preserve `sourceElementRefs` for explicit Article lineage. Derive `contentMarkdown` from units. Include `visual_ref` only when a compact diagram makes a spatial relationship, shape or direction clearer. Keep it beside the reasoning and avoid full-page graphics. Give the fallback the modeled default parameters, initial time if animated, readouts with units and a comparison state when needed. Use `staticMarkdown` for a complementary observation specific to the snapshot. Keep web controls, calls to action and instructions such as “Change the slider”, “Open 2D”, “Move the cross-section position”, “Move the exponential input” and “Click to compare” out of all printed text, including `staticMarkdown` and `staticFallback`.

Check each PDF edition page by page. Keep `id` and `en` prose isolated, including headings, formula conditions, table headers and cells, captions, visual labels and all fallback text. Supply `translations.en` on supported fields. Use `Besaran | Nilai awal | Satuan` only in Indonesian and `Quantity | Initial value | Unit` in English. Prefer a localizable print representation if the current schema cannot localize a visual. Check that each page remains legible and meets the applicable profile budget.
