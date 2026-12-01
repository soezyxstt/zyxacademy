# Synthetic PDF QA on a GitHub-hosted runner

The **Synthetic Article V5 and Diktat PDF QA** workflow builds a genuine synthetic `product-bundle.v5` archive. It validates the IDs and generated hashes connecting Article V5 and Diktat V4, renders the reader in light/dark at 380/1536 px, then compiles the admitted archive's Diktat using the production print compiler and readiness checks. The local PDF inspector checks this second PDF. The preview directory also includes printable page images. Download the workflow's QA artifact; `qa-manifest.json` identifies the exact admitted archive and its canonical synthetic PDF by SHA-256, page count and byte length.

Run the same locally after installing locked dependencies and Chromium:

```sh
bunx --no-install playwright install chromium
bun scripts/authoring/ci-article-v5-pdf-qa.ts
```

The artifact is intentionally unsigned and accepts no credentials or user input. It never calls a database, hosted renderer, or publication API. This verifies the renderer without Steel or Cloudflare Browser Rendering. Browser PDF bytes can differ across environments or creation times; compare source/checksums, text assertions, geometry and font appearance, not byte equality between separate browser runs.

## What the new diagnostics cover

- Local preview checks source TeX fields and math spans for accidentally decoded JSON control characters (for example TAB from `\theta`) and literal Unicode escapes. It identifies the source field without rewriting the draft.
- Reader QA flags math outside hard-clipped containers or before/after the reachable range of a horizontal scroll area. An intentional scroll that reveals both sides is allowed. For the existing `MathRegion` mask, the preview visits the real end of scroll, allows the passive scroll update to settle, and flags a right-edge fade that persists. It restores scroll before screenshots. An equation may still be too wide to read comfortably in its initial mobile view even if scrolling reveals the entire tail. Check the original view manually and prefer splitting or reflowing important equations where appropriate. This does not try to infer unrelated CSS masks.
- Print QA checks the geometry of the **rendered KaTeX interior**, including left clipping that does not increase page scroll width, and inspects the actual PDF text for literal Unicode escapes and raw render tokens. It uses the existing print profile page limits. The local draft-only preview cannot infer a trusted exam scope and retains the chapter limit.
- CI intentionally clips a real formula and injects a raw Unicode escape and extra page breaks into a second synthetic PDF; the probes must detect all three regressions. Neither mutated output replaces the clean artifact. The manifest records probe outcomes, and local preview adds a per-PDF print diagnostics JSON alongside its page PNGs.

These checks do not assess whether a graph teaches the right idea, colors and labels are readable, math is correct, or whitespace and page breaks look deliberate. The author and an independent reviewer should open the actual page captures and interact with the reader before signoff. A green run has not performed manual visual review.

## Why this is not release evidence

Official PDF evidence requires a server-owned attempt for the exact staging audit, import and bundle checksum, live dependency pins, renderer/fonts/browser/profile and one receipt bound to the selected Diktat lineage and stored PDF object. A GitHub upload or CI hash does not meet that contract. Do not bypass that gate, copy a signing secret into CI, or add a “trusted zip” upload.

A future official GitHub producer would need a separate security review: a protected workflow/environment with keyless job identity (verified OIDC audience, repository, workflow path/ref and SHA, event, run ID/attempt), a single-use job scoped to exact server-owned plan/import/attempt and one upload destination, and server-side verification against current dependencies, trusted execution identity and the exact uploaded bytes. The service, not the runner, would sign the existing receipt and atomically record what it independently verified. Until that exists and is tested against replay, expiry, restaging, and unrelated overwrite attempts, keep runner artifacts separate from release evidence.
