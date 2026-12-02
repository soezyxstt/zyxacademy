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

To add English to an existing release, open a revision from its current release and use `set` on a field such as `translations.en.title`. Use the existing section, block, Diktat unit, and solution item targets and stable-ID selectors for nested prose, such as `parts[definition].translations.en.markdown`. Remove `translations` to return an entire node to Indonesian fallback. Preview, validate and approve the revision through the normal workflow. English text is part of the authored revision and archived export. The existing grading rules and visual evidence definitions use canonical content. A revised Diktat still follows the established Indonesian PDF workflow. A translated flashcard advances the same Product lineage and carries its study schedule when the outgoing card retires and its Indonesian card content is unchanged.

For an existing V2 release, use the course document translation editor for flat Articles and Diktats, the course flashcard editor for sets and cards, and the question English editor for question and explanation text. These write to existing records. The original V2 archive remains immutable. A historical standalone assessment blueprint has no linked quiz template or tryout editor and no guarded V2 archive revision route for changing its English title after release. The archive validator recognizes `title` overlays for blueprints where existing V2 admission rules allow intake.
