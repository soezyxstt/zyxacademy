# Engineering 3D visualization rollout

Status: `OPEN / IN PROGRESS`. Phase 1 is recorded. Phase 2 has software evidence and a pending hardware run.

The learner goal is to see spatial relationships clearly while retaining the linked 2D view, math labels and worked values. The author goal is to change one existing figure through the current revision tools and see exactly what needs review. Measure these outcomes independently. Run one phase at a time and record its result before starting the next. A failed check stays in its phase.

## 1. Establish the baseline

The seven SVG fixtures reproduce the old scene, disk, thermal and animated displays, both engineering lessons and the known depth failure. At (187, 154) and (285, 180) the SVG paints the farther of two opaque boxes in front. Use the wire's linked XY view for the right-hand-rule orientation. The 3D SVG retains the current camera convention. [Baseline results and initial identities](engineering-3d-visualization-baseline.md)

Use local fixtures for an older scene, a disk or washer lesson, a thermal field, and an animated scene with labels. Add a pair of intersecting opaque solids as a depth test. Record which solid should be visible at two known points from a fixed camera. Capture the current SVG behavior, including any known occlusion error. Record the initial readouts, projection, static print output and snapshot identity for the existing scenes.

Run the current suites separately from the repository root:

```sh
bun test tests/contracts/scene-3d-engine.test.ts
bun test tests/contracts/zyra-3d-ui.test.ts
bun test tests/contracts/diktat-static-visual.test.ts
bun run test:visual tests/visual/scene-3d-controls.spec.ts --workers=1
```

Run the engineering assertions and regenerate initial projections, print HTML, snapshots and local editing timings from the repository root. Use Bun 1.4.5, the frozen repository dependencies and a Chromium browser. The recorded runs used Chrome 155. For system Chrome set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable. Playwright can start Next locally using the project's development environment. For an already running local Next development server, set `PLAYWRIGHT_BASE_URL` to its loopback URL.

```sh
bun install --frozen-lockfile
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome
bun run test:visual tests/visual/engineering-3d-baseline.spec.ts --workers=1
bun scripts/engineering-3d-baseline.ts
SKIP_ENV_VALIDATION=1 DATABASE_URL=postgresql://fixture:fixture@127.0.0.1:1/fixture \
  bun scripts/engineering-3d-baseline.ts --authoring
```

The authoring command uses an in-memory question store and a loopback placeholder for adapter initialization. It records results and the linked local PDF in `artifacts/visual-quality/engineering-3d-baseline/`. The Playwright run captures the SVG and readout states under `artifacts/visual-quality/results/`. The four existing suites passed 27, 6, 12 and 4 checks respectively. The engineering Playwright suite passed all four checks.

For the editing baseline, time a repeat edit to an existing scene in a local article draft and a question explanation fixture. Record time to a valid preview, patch count, retries and the units requiring review. Track review and PDF time separately. Record the browser, device and scene used for activation and orbit measurements, and agree on acceptable performance for those conditions before comparing renderers.

**Pass when** the fixtures reproduce the current behavior, discrepancies have an expected result, and another contributor can repeat the rendering and editing measurements.

## 2. Prove Three.js depth rendering in one fixture

Run the isolated fixture with the same Bun and browser from the repository root. It starts its own loopback server and writes `report.json` and screenshots to `artifacts/visual-quality/engineering-3d-prototype/`.

```sh
bun tests/visual/engineering-3d-prototype/run.ts
```

The default runner selects SwiftShader. For a candidate hardware run, use `PROTOTYPE_GL=default bun tests/visual/engineering-3d-prototype/run.ts` on a hardware-backed browser and check the reported WebGL renderer. The recorded tangerine VM runs used SwiftShader. They verified both corrected foreground probes, label tracking and recovery after forced initialization failure and context loss. The hardware requirement remains pending.

The lab budgets agreed for this comparison are a 100 ms p95 for orbit and a 250 ms p95 for warm WebGL activation on the fixed two-box fixture at 1536 × 864. The p95 uses 20 samples per measured interaction. SVG starts visible and had a warm first input of 36.2 ms and orbit p95 of 39.4 ms. SwiftShader WebGL had orbit p95 of 33.5 ms and warm activation p95 of 142.2 ms. One cold activation took 99.1 ms. These measurements describe this VM and browser.

Use the existing `three` dependency and the scene model's evaluated coordinates. Draw the intersecting solids in an isolated fixture. Use the same camera convention as the SVG projection and project a math label onto a known point. Exercise lazy activation and SVG recovery when WebGL2 initialization fails or its context is lost.

**Pass when** a GPU-backed run shows the correct foreground solid at both probe points, orbit keeps the label attached, and a forced-failure run keeps the figure and controls usable. Capture which runs used hardware or software rendering. This phase can be discarded independently of the learner viewer.

### Advanced lab results

The isolated Phase 2 lab at commit `2aa658618` packages five investigations in one offline HTML file. Chrome 155 with SwiftShader completed all five tasks at 380 px and 1536 px, with zero HTTP requests or page errors. A single canvas served all labs. Forced WebGL initialization failure and context loss preserved the SVG diagrams and controls. A thermal check confirmed that the opaque slice hid a probe at one height and exposed it at another. The numerical suite passed 24 checks.

| Investigation | Verified result |
| --- | --- |
| Oblique electromagnetic waves | At port A the detector's normal flux was −0.396 W/m² at the trigger and +0.474 W/m² over a full cycle. Both components were positive at port B. |
| Unsteady fluid trajectories | The 1.5 s release from P hit the collector after 4.56 s. The frozen field line missed it. |
| Transient anisotropic heat | At 30 s probe B was warmer with the original conductivities. Swapping the x and z conductivities made probe A warmer. |
| Coupled heave and roll | Pad P excited the 2.81 Hz upper mode less. The sensors moved in opposite directions in that free mode. |
| Periodic Taylor-Green flow | Stretching was positive at B at t = 0 and at both probes at t = 1 on the 16³ grid at Re = 20. |

The current SVG comparison reproduced selected readouts from four cases in printable snapshots using authored expressions or prerecorded geometry. The lab models supply continuous trajectories, coherent vector fields, thermal slices, modal response and the low-resolution vortex solve. Three.js supplies per-pixel depth for their geometry. The production comparison records projection CPU timings separately from browser inputs. Hardware-backed rendering and learner outcomes require separate evidence. Learner integration and MCP compatibility review are covered by the following phases.

From the repository root, use the frozen dependencies with Bun 1.4.5. The browser commands default to `/usr/bin/google-chrome`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use a different executable.

```sh
bun tests/visual/engineering-advanced/build.ts
bun test tests/visual/engineering-advanced/em.test.ts \
  tests/contracts/engineering-advanced-fluids.test.ts \
  tests/unit/engineering-advanced-heat.test.ts \
  tests/visual/engineering-advanced/vibration.test.ts \
  tests/visual/engineering-advanced/vortex.test.ts
bun tests/visual/engineering-advanced/run.ts
bun tests/visual/engineering-advanced/production-svg-baseline.ts --capture
```

Open `artifacts/visual-quality/engineering-advanced/engineering-advanced.html` directly in a browser. The standalone browser report and captures are in the same directory. The production comparison writes `baseline.json`, `comparison.html`, `matched-challenges.html` and captures under `artifacts/visual-quality/engineering-advanced-production-svg/`.

## 3. Integrate the shared viewer with existing content

Before wiring the learner viewer, decide whether interaction-triggered activation ships as the default or needs a temporary rollout flag. Reuse the existing viewer state for camera, parameters, time and selected slice. Start with one active WebGL canvas across article and sheet. Other scenes retain their SVG view and state when the learner moves between them. Retain SVG for 2D and the deterministic Diktat print path. Use the existing renderer for any scene whose WebGL representation has yet to pass parity checks.

**Isolated test.** Exercise an article, quiz review, tryout review, Zyra inline and Zyra sheet independently. Open a sheet over an article, switch repeatedly across ten figures, then navigate away. Check keyboard, touch, math labels, reduced motion, context loss and recovery. At 380 and 1536 px check both themes. Verify zero scene WebGL contexts before activation, at most one active during handoff, and resource cleanup on unmount. Compare activation and orbit with phase 1 on the same device. Assert controls through their visible behavior, including camera and slider state across 2D/3D switches.

**Pass when** existing payloads and restored Zyra history render without content edits, reference readouts match the baseline, and historical Diktat print snapshots still validate. Record the MCP compatibility review for this presentation change. Rollback at this stage returns the viewer to SVG.

## 4. Deliver one end-to-end primitive

Pilot a bounded parametric curve with optional tube radius. Use a helix as a spring and a coil. Define the sampling variable, domain, units, radius and total geometry budget. Reuse the allowed expression evaluator. Derive WebGL, SVG, linked 2D and print geometry from the same samples. Provide one editable preset with a pitch control, projected end labels and an axial-length readout. Keep the existing spring bond available to older content.

**Isolated test.** For a helix of three turns and pitch 2 cm, assert an axial span of 6 cm. Change the pitch to 3 cm and expect 9 cm in the interactive, 2D and print representations at that authored setting. Check invalid expressions, out-of-budget input, old payloads and invalid streamed patches. Verify the last valid Zyra scene survives an invalid update.

**Pass when** the same fixture passes the web, print and authoring validators. Update capability discovery, the scene schema, Zyra guide, authoring playbooks, packaged visual skill, host instructions and their focused checks together. Verify current scopes and staging/production bindings. Enable generation only after readers and validators for that environment support the new field. After new content has been saved, rollback must preserve a reader that understands it.

## 5. Test how fast a real content revision feels

Use isolated staging drafts after verifying the target and obtaining authorization for the staging edits. Select one existing structured article and one quiz or tryout question. Place the preset once, then ask the author to change the pitch and axial-span explanation. Use `visuals[visual-id]` for the article and `authoring.update_question_explanation` for the assessment block. Inspect the reviewed draft in the learner view. For a linked Diktat, check the affected units and canonical PDF through its existing verification flow.

**Pass when** the second edit reaches a correct preview using the existing revision tools, keeps the visual ID, preserves unrelated article blocks and the question's prompt, options and answer key, and identifies the expected review scope. Compare time, patch count and retries with phase 1. Record first-time setup separately. If the repeat edit is slower or requires hand-editing a full bundle, resolve that friction before expanding the schema. Staging evidence and a production release are separate decisions.

## 6. Expand one teaching need at a time

Choose the next capability from an actual lesson. The table gives each candidate an independent acceptance example. Apply the same authoring, fallback, print and compatibility checks as the curve pilot.

| Candidate | Isolated acceptance example |
| --- | --- |
| Parametric surface and scalar colors | A plate with a known linear temperature gradient shows the correct endpoint temperatures and colorbar units. |
| Vector field | A uniform field has equal arrows pointing in the expected direction. A zero vector still has a valid representation. |
| Structural members, supports and loads | A simply supported beam identifies its supports and load. Compare any displayed deflection against a known solution with stated units and scale. |
| Solids and clipping | A concentric pipe section exposes the bore and wall thickness at known radii in the interactive and printed cross-section. |
| Coordinate frames and angle arcs | A 90-degree frame rotation keeps the origin fixed and produces the expected axis direction and angle label. |

Use the existing `interactive_document` workflow for bespoke labs. Evaluate additional CAD, boolean or physics libraries separately when a specific lesson justifies them.

## Implementation references

- [Current scene authoring contract](../docs/assessment-ui-scene-3d.md)
- [Web viewer](../components/course/assessment-ui-sdk/scene-3d-viewer.tsx) and [shared geometry](../lib/assessment-ui-sdk/scene-3d-geometry.ts)
- [Static learning UI](../lib/materials/learning-ui-static.ts) and [Diktat snapshot compatibility](../lib/materials/diktat-visual-snapshot.ts)
- [Stable-ID content revisions](../docs/bundle/authoring-revisions.md) and [modular assessment edits](../lib/authoring/modular-assessment-mcp.ts)
