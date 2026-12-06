# Plan 018: Pause ornament canvas offscreen + cache Bun installs in workflows (FE-09 + FE-10)

> Primary maintains advisor README; do not edit it. Never em/en dashes, no secrets.

## Part A FE-09: `components/animated-ornament-canvas.tsx`
Verified: rAF loop draws particles with O(n2) pair scan (`for j=i+1...`, hypot <90) at 60fps; reducedMotion already stops loop (single draw). Missing: pause when canvas offscreen or document hidden.
Fix: IntersectionObserver on canvas element pauses rAF when not intersecting; `visibilitychange` pauses when hidden; resume correctly on return (no double rAF), cleanup observers/listeners on unmount. Keep pair-scan math and visuals identical. Optional micro-opt: squared-distance compare instead of hypot inside loop only if trivially identical.
STOP if component API (props/ref) makes observer wiring invasive beyond this file.

## Part B FE-10: Bun install cache (DX-07 partial)
Audit: 18 workflows install Bun uncached, 39 install steps, only 6 cached. Established pattern at `.github/workflows/ci.yml:92` (read it first).
Fix: for each workflow with `bun install`, add cache step matching ci.yml pattern (cache key includes bun.lock hash, path ~/.bun/install/cache) before install. Do NOT extract composite actions (DX-07 remainder), do not change pinning styles, do not touch deploy semantics. If a workflow lacks bun.lock in checkout context or pattern cannot apply, list and skip it in report.
Verify: YAML parses (python3 yaml safe_load or bun), git diff only adds cache steps. Record per-workflow applied/skipped.
MCP: none (CI only), state it.
