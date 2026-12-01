# Synthetic PDF QA on a GitHub-hosted runner

The **Synthetic Article V5 and Diktat PDF QA** workflow builds a genuine synthetic `product-bundle.v5` archive. It validates the IDs and generated hashes connecting Article V5 and Diktat V4, renders the reader in light/dark at 380/1536 px, then compiles the admitted archive's Diktat using the production print compiler and readiness checks. The local PDF inspector checks this second PDF. The preview directory also includes printable page images. Download the workflow's QA artifact; `qa-manifest.json` identifies the exact admitted archive and its canonical synthetic PDF by SHA-256, page count and byte length.

Run the same locally after installing locked dependencies and Chromium:

```sh
bunx --no-install playwright install chromium
bun scripts/authoring/ci-article-v5-pdf-qa.ts
```

The artifact is intentionally unsigned and accepts no credentials or user input. It never calls a database, hosted renderer, or publication API. This verifies the renderer without Steel or Cloudflare Browser Rendering. Browser PDF bytes can differ across environments or creation times; compare source/checksums, text assertions, geometry and font appearance, not byte equality between separate browser runs.

## Why this is not release evidence

Official PDF evidence requires a server-owned attempt for the exact staging audit, import and bundle checksum, live dependency pins, renderer/fonts/browser/profile and one receipt bound to the selected Diktat lineage and stored PDF object. A GitHub upload or CI hash does not meet that contract. Do not bypass that gate, copy a signing secret into CI, or add a “trusted zip” upload.

A future official GitHub producer would need a separate security review: a protected workflow/environment with keyless job identity (verified OIDC audience, repository, workflow path/ref and SHA, event, run ID/attempt), a single-use job scoped to exact server-owned plan/import/attempt and one upload destination, and server-side verification against current dependencies, trusted execution identity and the exact uploaded bytes. The service, not the runner, would sign the existing receipt and atomically record what it independently verified. Until that exists and is tested against replay, expiry, restaging, and unrelated overwrite attempts, keep runner artifacts separate from release evidence.
