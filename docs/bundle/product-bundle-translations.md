# English presentation in Product Bundles

The Product Bundle keeps Indonesian as its canonical content and uses the existing schema versions and identity rules. English text is supplied through an optional `translations.en` object on the node that owns the corresponding Indonesian field. An omitted field falls back to Indonesian. Authors should supply both languages for new work. Existing Indonesian-only drafts and archives remain valid, and the revision workflow can add English to their existing release.

```json
{
  "id": "card-1",
  "front": "Apa arti gaya total nol?",
  "back": "Percepatan benda nol.",
  "translations": {
    "en": {
      "front": "What does zero net force mean?",
      "back": "The object's acceleration is zero."
    }
  }
}
```

Use `translations.en.title` on an Article, Diktat, flashcard set, or solution collection. Put section titles and learning objectives on the section, block titles and legacy body text on the block, and structured prose on the original part, worked step, math relation, or symbol definition. Diktat parts use the same shape and allow `staticMarkdown` on printable visual references. Standalone solution collections use local overlays on items, prompt and solution parts, steps, and misconceptions. Flashcards allow `front`, `back`, and `explanation`. Legacy V2 assessment products use `prompt` on the question, `text` on each option, `content` on the solution, and `title` on the blueprint. The Product revision workflow continues to apply to V3, V4, and V5.

The fields inside `en` mirror the names of the original prose fields. The overlay cannot set IDs, ordering, membership, option correctness, answer IDs, equations stored as LaTeX fields, visual configuration, code, dependencies, or provenance. An English Markdown field may contain the same inline math and formatting as its Indonesian counterpart. Keep semantic claims, formulas, option meaning, and provenance equivalent across languages. The typed draft response reports an advisory `englishCoverage` count and up to 12 missing field paths.

Authored visuals allow English `label` and `description` on the visual. The schema also allows captions on source figures and interactive documents, the learning objective on `learning_ui`, and prose on text fallbacks. For typed interactive scenes, translate parameter, option, output, shape text and action labels at their own nodes. The supported Canvas nodes allow an English title, purpose, alt text, fallback summary and individual labels. The live schema lists the exact fields. Keep math and code tokens identical in visual and printable Diktat overlays. Geometry labels stored as LaTeX, table values, units, source images, executable interactive documents, and default-state PNGs retain their source content and identity.

For a typed Python example, set `parts[example-id].translations.en.captionMarkdown` through the same Product revision workflow. For a linked `coding_exercise`, English title, prompt and objectives belong to the exact referenced [coding problem](../coding-foundation.md#problems-drafts-and-submissions). The existing Article part keeps its original problem ID and version.

To add English to an existing release, open a revision from its current release and use `set` on a field such as `translations.en.title`. Use the existing section, block, Diktat unit, and solution item targets and stable-ID selectors for nested prose, such as `parts[definition].translations.en.markdown` or `visuals[limit-graph].translations.en.label`. Remove `translations` to return an entire node to Indonesian fallback. Preview, validate and approve the revision through the normal workflow. English text is part of the authored revision and archived export. The existing grading rules and visual snapshot definitions use canonical content.

The Admin course document editor can update the English title on a structured Article's current published record. The title stays with that exact version when a release reuses the Article. To include the title in the authored archive or a new Article version, set it in the Product revision.

A translated flashcard carries its study schedule and review history when its outgoing version loses its last published owner and the release supplies one successor with the same course, chapter, and Indonesian card content. An existing schedule on the successor keeps priority for that learner.

For a structured Diktat V4 with authored English text that appears in print, the existing `purpose: "pdf"` plan renders an additional English PDF. The Diktat title, printable units and text from referenced visuals can qualify. Visual learning objectives, control labels and text hidden in the printed default state do not qualify. Both editions use the exact admitted Product, declared visual lineage, print profile page budget, renderer runtime and signed verification attempt. Omitted text uses canonical Indonesian in the English edition. The canonical Indonesian file remains the default file attached to the published Diktat. In English mode, the learner reader and Expo offer the separate verified edition when present. An explicit `language=en` download requires the published English artifact and its matching signed evidence. Uploaded and legacy PDF files retain their original bytes.

Dashboard PDF links resolve the learner's locale at request time. The download uses Indonesian when a verified English edition is unavailable.

For an existing V2 release, use the course document translation editor for flat Articles and Diktats, the course flashcard editor for sets and cards, and the question English editor for question and explanation text. In Admin course review, open the V2 Product Bundle and select the standalone assessment blueprint to edit its English title. Clearing the field restores Indonesian fallback. The editor checks the exact admitted product version, its course and current revision, and whether an assessment links to the blueprint. It updates the blueprint record and logs the edit. A second V2 bundle can reuse the edited title while the blueprint is unlinked and its canonical record and published inventory match the exact Product in the same course. The original V2 archive remains immutable. The archive validator recognizes `title` overlays for blueprints where existing V2 admission rules allow intake.
